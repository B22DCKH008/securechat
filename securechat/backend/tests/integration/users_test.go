//go:build integration

package integration

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/httpapi"
	"github.com/securechat/backend/internal/service/users"
)

func decodeDirectoryJSON[T any](t *testing.T, data []byte) T {
	t.Helper()
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestAccountDirectoryAPI(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	tokens := decodeDirectoryJSON[auth.Tokens](t, request(t, s.URL, "POST", "/v1/auth/register", "",
		auth.Credentials{Username: "directory_self", Password: "correct-password-123", DeviceID: 7}, 201))
	for _, path := range []string{"/v1/me", "/v1/users/search?q=directory"} {
		request(t, s.URL, "GET", path, "", nil, 401)
		request(t, s.URL, "GET", path, "invalid-token", nil, 401)
	}
	// The subject always comes from the session, even with a different user ID
	// in the query. Only four explicitly public/current-session fields are returned.
	meData := request(t, s.URL, "GET", "/v1/me?userId="+f.b.String(), tokens.AccessToken, nil, 200)
	type currentProfile struct {
		UserID    uuid.UUID `json:"userId"`
		Username  string    `json:"username"`
		DeviceID  int       `json:"deviceId"`
		CreatedAt time.Time `json:"createdAt"`
	}
	me := decodeDirectoryJSON[currentProfile](t, meData)
	if me.UserID != tokens.UserID || me.Username != "directory_self" || me.DeviceID != 7 || me.CreatedAt.IsZero() {
		t.Fatalf("wrong current account: %+v", me)
	}
	if fields := decodeDirectoryJSON[map[string]json.RawMessage](t, meData); len(fields) != 4 {
		t.Fatalf("unexpected account fields: %s", meData)
	}
	for _, name := range []string{"DirectoryA", "directory_b", "directoryXa"} {
		if _, err := f.pool.Exec(ctx, `INSERT INTO users(username, password_hash) VALUES ($1, 'PRIVATE_HASH_SENTINEL')`, name); err != nil {
			t.Fatal(err)
		}
	}
	search := func(path string) users.SearchResult {
		data := request(t, s.URL, "GET", path, tokens.AccessToken, nil, 200)
		if strings.Contains(string(data), "PRIVATE_HASH_SENTINEL") || strings.Contains(string(data), "password") || strings.Contains(string(data), "createdAt") {
			t.Fatal("directory exposed non-public metadata")
		}
		raw := decodeDirectoryJSON[struct {
			Users []map[string]json.RawMessage `json:"users"`
		}](t, data)
		for _, u := range raw.Users {
			if len(u) != 2 || u["userId"] == nil || u["username"] == nil {
				t.Fatalf("unexpected directory fields: %s", data)
			}
		}
		return decodeDirectoryJSON[users.SearchResult](t, data)
	}
	page := search("/v1/users/search?q=DiReCtOrY&limit=1")
	if len(page.Users) != 1 || !page.HasMore || page.Users[0].Username != "directory_b" {
		t.Fatalf("wrong bounded/order result: %+v", page)
	}
	all := search("/v1/users/search?q=%40directory")
	if len(all.Users) != 3 || all.HasMore {
		t.Fatalf("self exclusion or @ prefix broken: %+v", all)
	}
	for _, u := range all.Users {
		if u.UserID == tokens.UserID {
			t.Fatal("search returned the caller")
		}
	}
	literal := search("/v1/users/search?q=directory_")
	if len(literal.Users) != 1 || literal.Users[0].Username != "directory_b" {
		t.Fatalf("underscore acted as a wildcard: %+v", literal)
	}
	// Keyword anywhere in the name, case-insensitive; names starting with it first.
	contains := search("/v1/users/search?q=TORY")
	if len(contains.Users) != 3 {
		t.Fatalf("substring search: %+v", contains)
	}
	short := search("/v1/users/search?q=xa")
	if len(short.Users) != 1 || short.Users[0].Username != "directoryXa" {
		t.Fatalf("short keyword: %+v", short)
	}
	empty := search("/v1/users/search?q=nobody_matches")
	if empty.Users == nil || len(empty.Users) != 0 || empty.HasMore {
		t.Fatal("empty result must be []")
	}
	for _, query := range []string{"", "q=%20", "q=dir%25", "q=ti%E1%BA%BFng", "q=" + strings.Repeat("a", 33),
		"q=directory&limit=0", "q=directory&limit=51", "q=directory&limit=no", "q=directory&limit=9223372036854775808"} {
		request(t, s.URL, "GET", "/v1/users/search?"+query, tokens.AccessToken, nil, 400)
	}
	for _, path := range []string{"/v1/me", "/v1/users/search?q=directory"} {
		req, _ := http.NewRequest("GET", s.URL+path, nil)
		req.Header.Set("Authorization", "Bearer "+tokens.AccessToken)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 200 || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatal("directory response can be cached")
		}
	}
	request(t, s.URL, "POST", "/v1/auth/logout", tokens.AccessToken, nil, 204)
	for _, path := range []string{"/v1/me", "/v1/users/search?q=directory"} {
		request(t, s.URL, "GET", path, tokens.AccessToken, nil, 401)
	}
}

func TestConversationNamesAndMembershipAuthorization(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	owner := register(t, s, "names_owner")
	outsider := register(t, s, "names_outsider")
	assertParticipants := func(c domain.Conversation, names map[uuid.UUID]string) {
		t.Helper()
		if len(c.Members) != len(names) || len(c.Participants) != len(names) {
			t.Fatalf("incomplete participants: %+v", c)
		}
		for i, p := range c.Participants {
			if p.UserID != c.Members[i] || names[p.UserID] != p.Username {
				t.Fatalf("members/participants mismatch: %+v", c)
			}
		}
	}
	path := "/v1/conversations"
	direct := decodeDirectoryJSON[domain.Conversation](t, request(t, s.URL, "POST", path, owner.AccessToken, map[string]any{"peerUserId": f.b}, 200))
	directNames := map[uuid.UUID]string{owner.UserID: "names_owner", f.b: "user1"}
	assertParticipants(direct, directNames)
	retry := decodeDirectoryJSON[domain.Conversation](t, request(t, s.URL, "POST", path, owner.AccessToken, map[string]any{"peerUserId": f.b}, 200))
	if retry.ID != direct.ID {
		t.Fatal("metadata changed direct conversation identity")
	}
	assertParticipants(retry, directNames)
	group := decodeDirectoryJSON[domain.Conversation](t, request(t, s.URL, "POST", path+"/group", owner.AccessToken,
		map[string]any{"title": "Names group", "memberUserIds": []uuid.UUID{f.b, f.c}}, 201))
	groupNames := map[uuid.UUID]string{owner.UserID: "names_owner", f.b: "user1", f.c: "user2"}
	assertParticipants(group, groupNames)
	list := decodeDirectoryJSON[struct {
		Conversations []domain.Conversation `json:"conversations"`
	}](t, request(t, s.URL, "GET", path, owner.AccessToken, nil, 200))
	if len(list.Conversations) != 2 {
		t.Fatalf("foreign conversation exposed: %+v", list)
	}
	for _, c := range list.Conversations {
		if len(c.MemberUsernames) != len(c.Participants) {
			t.Fatalf("frontend username map missing: %+v", c)
		}
		for _, participant := range c.Participants {
			if c.MemberUsernames[participant.UserID.String()] != participant.Username {
				t.Fatal("frontend memberUsernames and participants disagree")
			}
		}
		if c.ID == direct.ID {
			assertParticipants(c, directNames)
		} else if c.ID == group.ID {
			assertParticipants(c, groupNames)
		} else {
			t.Fatal("foreign metadata exposed")
		}
	}
	membersPath := path + "/" + group.ID.String() + "/members"
	checkMembers := func(data []byte, names map[uuid.UUID]string) {
		t.Helper()
		page := decodeDirectoryJSON[struct {
			Members []domain.Member `json:"members"`
		}](t, data)
		if len(page.Members) != len(names) {
			t.Fatalf("wrong membership list: %+v", page)
		}
		for _, m := range page.Members {
			wantRole := domain.RoleMember
			if m.UserID == owner.UserID {
				wantRole = domain.RoleOwner
			}
			if m.Username != names[m.UserID] || m.Role != wantRole {
				t.Fatalf("wrong member name/role: %+v", m)
			}
		}
	}
	checkMembers(request(t, s.URL, "GET", membersPath, owner.AccessToken, nil, 200), groupNames)
	request(t, s.URL, "GET", membersPath, outsider.AccessToken, nil, 403)
	request(t, s.URL, "GET", membersPath, "", nil, 401)
	groupNames[outsider.UserID] = "names_outsider"
	checkMembers(request(t, s.URL, "POST", membersPath, owner.AccessToken, map[string]any{"userIds": []uuid.UUID{outsider.UserID}}, 200), groupNames)
	request(t, s.URL, "DELETE", membersPath+"/"+outsider.UserID.String(), owner.AccessToken, nil, 204)
	delete(groupNames, outsider.UserID)
	checkMembers(request(t, s.URL, "GET", membersPath, owner.AccessToken, nil, 200), groupNames)
	request(t, s.URL, "GET", membersPath, outsider.AccessToken, nil, 403)
	// Directory search does not grant membership or expose group metadata.
	request(t, s.URL, "GET", "/v1/users/search?q="+url.QueryEscape("names_owner"), outsider.AccessToken, nil, 200)
	request(t, s.URL, "GET", path+"/"+group.ID.String()+"/messages", outsider.AccessToken, nil, 403)
	if n := number(t, f.pool, `SELECT count(*) FROM outbox WHERE payload::text LIKE '%participants%' OR payload::text LIKE '%username%'`); n != 0 {
		t.Fatal("REST-only metadata leaked into Kafka event contract")
	}
}

type rejectDirectoryRequests struct{}

func (rejectDirectoryRequests) Allow(_ context.Context, scope, _ string) bool { return scope != "http" }

func TestDirectoryRoutesUseRateLimit(t *testing.T) {
	f := newFixture(t)
	s, a, _ := server(t, f)
	tokens := register(t, s, "limited_user")
	limited := httptest.NewServer(httpapi.NewRouter(httpapi.Deps{
		Users: users.New(f.pool), Auth: a, Limiter: rejectDirectoryRequests{}, WS: http.NotFoundHandler(), Log: quiet,
	}))
	defer limited.Close()
	for _, path := range []string{"/v1/me", "/v1/users/search?q=limited"} {
		request(t, limited.URL, "GET", path, tokens.AccessToken, nil, 429)
		request(t, limited.URL, "GET", path, "", nil, 401)
	}
}
