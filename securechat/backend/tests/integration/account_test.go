//go:build integration

package integration

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
)

func TestUsernamesInConversationsAndLookup(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	alice := register(t, s, "alice")
	bob := register(t, s, "bob_2")

	data := request(t, s.URL, "GET", "/v1/users/lookup?username=bob_2", alice.AccessToken, nil, 200)
	var found struct {
		UserID   string `json:"userId"`
		Username string `json:"username"`
	}
	if e := json.Unmarshal(data, &found); e != nil {
		t.Fatal(e)
	}
	if found.UserID != bob.UserID.String() || found.Username != "bob_2" {
		t.Fatalf("lookup returned %+v", found)
	}
	request(t, s.URL, "GET", "/v1/users/lookup?username=BOB_2", alice.AccessToken, nil, 404)
	request(t, s.URL, "GET", "/v1/users/lookup?username=nobody", alice.AccessToken, nil, 404)
	request(t, s.URL, "GET", "/v1/users/lookup?username="+url.QueryEscape("a b"), alice.AccessToken, nil, 400)
	request(t, s.URL, "GET", "/v1/users/lookup?username=bob_2", "", nil, 401)

	request(t, s.URL, "POST", "/v1/conversations", alice.AccessToken, map[string]string{"peerUserId": found.UserID}, 200)
	data = request(t, s.URL, "GET", "/v1/conversations", alice.AccessToken, nil, 200)
	var list struct {
		Conversations []domain.Conversation `json:"conversations"`
	}
	if e := json.Unmarshal(data, &list); e != nil {
		t.Fatal(e)
	}
	if len(list.Conversations) != 1 {
		t.Fatalf("want 1 conversation, got %d", len(list.Conversations))
	}
	names := list.Conversations[0].MemberUsernames
	if names[alice.UserID.String()] != "alice" || names[bob.UserID.String()] != "bob_2" || len(names) != 2 {
		t.Fatalf("memberUsernames = %v", names)
	}

	conv := list.Conversations[0].ID.String()
	data = request(t, s.URL, "GET", "/v1/conversations/"+conv+"/members", bob.AccessToken, nil, 200)
	var members struct {
		Members []domain.Member `json:"members"`
	}
	if e := json.Unmarshal(data, &members); e != nil {
		t.Fatal(e)
	}
	got := map[string]string{}
	for _, m := range members.Members {
		got[m.UserID.String()] = m.Username
	}
	if got[alice.UserID.String()] != "alice" || got[bob.UserID.String()] != "bob_2" {
		t.Fatalf("member usernames = %v", got)
	}
}

func login(t *testing.T, base, name, password string, want int) auth.Tokens {
	t.Helper()
	data := request(t, base, "POST", "/v1/auth/login", "", auth.Credentials{Username: name, Password: password}, want)
	var tokens auth.Tokens
	if want == 200 {
		if e := json.Unmarshal(data, &tokens); e != nil {
			t.Fatal(e)
		}
	}
	return tokens
}

func TestChangePasswordKeepsCurrentSessionOnly(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	first := register(t, s, "carol")
	other := login(t, s.URL, "carol", "correct-password-123", 200)

	change := func(token, current, next string, want int) []byte {
		return request(t, s.URL, "POST", "/v1/auth/password", token, auth.PasswordChange{CurrentPassword: current, NewPassword: next}, want)
	}
	// A wrong current password is 403, never 401 (401 means "session expired").
	if body := change(first.AccessToken, "incorrect-password-1", "brand-new-password-1", 403); !strings.Contains(string(body), "wrong_password") {
		t.Fatalf("body %s", body)
	}
	change(first.AccessToken, "correct-password-123", "short", 400)
	change("", "correct-password-123", "brand-new-password-1", 401)
	change(first.AccessToken, "correct-password-123", "brand-new-password-1", 204)

	request(t, s.URL, "GET", "/v1/conversations", first.AccessToken, nil, 200)
	request(t, s.URL, "GET", "/v1/conversations", other.AccessToken, nil, 401)
	request(t, s.URL, "POST", "/v1/auth/refresh", "", map[string]string{"refreshToken": other.RefreshToken}, 401)
	request(t, s.URL, "POST", "/v1/auth/refresh", "", map[string]string{"refreshToken": first.RefreshToken}, 200)
	login(t, s.URL, "carol", "correct-password-123", 401)
	login(t, s.URL, "carol", "brand-new-password-1", 200)
}

func otherCode(code string) string {
	b := []byte(code)
	b[0] = '0' + (b[0]-'0'+1)%10
	return string(b)
}

func TestRecoveryCodeResetsPasswordWithLockout(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	tokens := register(t, s, "dave")
	if _, e := strconv.Atoi(tokens.RecoveryCode); e != nil || len(tokens.RecoveryCode) != 6 {
		t.Fatalf("register returned recovery code %q", tokens.RecoveryCode)
	}
	session := login(t, s.URL, "dave", "correct-password-123", 200)

	recover := func(name, code, next string, want int) map[string]any {
		t.Helper()
		data := request(t, s.URL, "POST", "/v1/auth/recover", "", auth.RecoveryRequest{Username: name, RecoveryCode: code, NewPassword: next}, want)
		out := map[string]any{}
		_ = json.Unmarshal(data, &out)
		return out
	}
	expect := func(body map[string]any, key string, want any) {
		t.Helper()
		if body[key] != want {
			t.Fatalf("%s = %v want %v (body %v)", key, body[key], want, body)
		}
	}
	wrong := otherCode(tokens.RecoveryCode)

	// Malformed input and short passwords are not counted as guesses.
	expect(recover("dave", "12345", "recovered-password-1", 401), "error", "wrong_recovery_code")
	recover("dave", tokens.RecoveryCode, "short", 400)

	// 4 wrong guesses count down, the 5th locks for 15 minutes.
	for left := 4; left >= 1; left-- {
		body := recover("dave", wrong, "recovered-password-1", 401)
		expect(body, "error", "wrong_recovery_code")
		expect(body, "attemptsBeforeLock", float64(left))
	}
	body := recover("dave", wrong, "recovered-password-1", 429)
	expect(body, "error", "recovery_locked")
	expect(body, "retryAfterSeconds", float64(900))
	// While locked even the right code is refused.
	expect(recover("dave", tokens.RecoveryCode, "recovered-password-1", 429), "error", "recovery_locked")

	if _, e := f.pool.Exec(ctx, `UPDATE users SET recovery_locked_until = now() - interval '1 second' WHERE username='dave'`); e != nil {
		t.Fatal(e)
	}
	// After the lock: typed with a space it works, and failures reset.
	typed := tokens.RecoveryCode[:3] + " " + tokens.RecoveryCode[3:]
	ok := recover("dave", typed, "recovered-password-1", 200)
	next, _ := ok["recoveryCode"].(string)
	if len(next) != 6 {
		t.Fatalf("new recovery code %v", ok)
	}
	if next != tokens.RecoveryCode {
		expect(recover("dave", tokens.RecoveryCode, "another-password-12", 401), "attemptsBeforeLock", float64(4))
	}

	request(t, s.URL, "GET", "/v1/conversations", tokens.AccessToken, nil, 401)
	request(t, s.URL, "GET", "/v1/conversations", session.AccessToken, nil, 401)
	login(t, s.URL, "dave", "correct-password-123", 401)
	fresh := login(t, s.URL, "dave", "recovered-password-1", 200)

	// Escalation: the 10th failure locks for 1 hour.
	if _, e := f.pool.Exec(ctx, `UPDATE users SET recovery_failures = 9 WHERE username='dave'`); e != nil {
		t.Fatal(e)
	}
	expect(recover("dave", otherCode(next), "third-password-1234", 429), "retryAfterSeconds", float64(3600))

	// A logged-in user can issue a new code; it clears failures and the lock.
	request(t, s.URL, "POST", "/v1/auth/recovery-code", fresh.AccessToken, map[string]string{"currentPassword": "wrong-password-123"}, 403)
	data := request(t, s.URL, "POST", "/v1/auth/recovery-code", fresh.AccessToken, map[string]string{"currentPassword": "recovered-password-1"}, 200)
	var issued auth.RecoveryCode
	if e := json.Unmarshal(data, &issued); e != nil {
		t.Fatal(e)
	}
	recover("dave", issued.RecoveryCode, "third-password-1234", 200)
	login(t, s.URL, "dave", "third-password-1234", 200)

	// The 20th failure disables the code, even for the right code afterwards.
	erin := register(t, s, "erin")
	if _, e := f.pool.Exec(ctx, `UPDATE users SET recovery_failures = 19 WHERE username='erin'`); e != nil {
		t.Fatal(e)
	}
	expect(recover("erin", otherCode(erin.RecoveryCode), "recovered-password-1", 401), "error", "recovery_disabled")
	expect(recover("erin", erin.RecoveryCode, "recovered-password-1", 401), "error", "recovery_disabled")
	login(t, s.URL, "erin", "correct-password-123", 200)

	// Unknown users look like a wrong code; accounts without a code are disabled.
	expect(recover("nobody", "123456", "recovered-password-1", 401), "error", "wrong_recovery_code")
	expect(recover("user0", "123456", "recovered-password-1", 401), "error", "recovery_disabled")
}

// Parallel guesses are counted one by one (the user row is locked per attempt),
// so they cannot slip past the lockout.
func TestRecoveryParallelGuessesAreAllCounted(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	frank := register(t, s, "frank")
	body, _ := json.Marshal(auth.RecoveryRequest{Username: "frank", RecoveryCode: otherCode(frank.RecoveryCode), NewPassword: "recovered-password-1"})
	const n = 12
	codes := make(chan string, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, e := http.Post(s.URL+"/v1/auth/recover", "application/json", bytes.NewReader(body))
			if e != nil {
				codes <- "transport"
				return
			}
			defer res.Body.Close()
			var out map[string]any
			_ = json.NewDecoder(res.Body).Decode(&out)
			reason, _ := out["error"].(string)
			codes <- reason
		}()
	}
	wg.Wait()
	close(codes)
	counted, locked := 0, 0
	for reason := range codes {
		switch reason {
		case "wrong_recovery_code":
			counted++
		case "recovery_locked":
			locked++
		case "rate_limited": // password-work slots full: refused before any guess
		default:
			t.Fatalf("unexpected reason %q", reason)
		}
	}
	failures := number(t, f.pool, `SELECT recovery_failures FROM users WHERE username='frank'`)
	if counted > 4 || failures > 5 || int(failures) < counted {
		t.Fatalf("counted %d locked %d failures %d", counted, locked, failures)
	}
	// Once locked, the right code is refused too.
	if failures == 5 {
		request(t, s.URL, "POST", "/v1/auth/recover", "", auth.RecoveryRequest{Username: "frank", RecoveryCode: frank.RecoveryCode, NewPassword: "recovered-password-1"}, 429)
	}
}
