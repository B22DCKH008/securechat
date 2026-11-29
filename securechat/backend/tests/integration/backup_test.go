//go:build integration

package integration

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"testing"

	"github.com/securechat/backend/internal/auth"
)

func backupCall(t *testing.T, base, method, token string, version int64, body []byte) (int, []byte, http.Header) {
	t.Helper()
	req, err := http.NewRequest(method, base+"/v1/backup", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if version != 0 {
		req.Header.Set("X-Backup-Version", strconv.FormatInt(version, 10))
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	return res.StatusCode, data, res.Header
}

// The key backup is opaque, per user, monotonic and private to its owner.
func TestKeyBackupAPI(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	var alice, bob auth.Tokens
	if err := json.Unmarshal(request(t, s.URL, "POST", "/v1/auth/register", "",
		auth.Credentials{Username: "backup_alice", Password: "correct-password-123"}, 201), &alice); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(request(t, s.URL, "POST", "/v1/auth/register", "",
		auth.Credentials{Username: "backup_bob", Password: "correct-password-123"}, 201), &bob); err != nil {
		t.Fatal(err)
	}

	if code, _, _ := backupCall(t, s.URL, "GET", "", 0, nil); code != 401 {
		t.Fatalf("anonymous GET = %d", code)
	}
	if code, _, _ := backupCall(t, s.URL, "GET", alice.AccessToken, 0, nil); code != 204 {
		t.Fatalf("missing backup = %d", code)
	}
	if code, _, _ := backupCall(t, s.URL, "PUT", alice.AccessToken, 0, []byte("x")); code != 400 {
		t.Fatalf("missing version = %d", code)
	}
	if code, _, _ := backupCall(t, s.URL, "PUT", alice.AccessToken, 5, nil); code != 400 {
		t.Fatalf("empty body = %d", code)
	}

	blob := []byte{0, 1, 2, 255, 'S', 'C', 'B'}
	if code, body, _ := backupCall(t, s.URL, "PUT", alice.AccessToken, 5, blob); code != 200 {
		t.Fatalf("put = %d %s", code, body)
	}
	code, got, hdr := backupCall(t, s.URL, "GET", alice.AccessToken, 0, nil)
	if code != 200 || !bytes.Equal(got, blob) || hdr.Get("X-Backup-Version") != "5" {
		t.Fatalf("get = %d %v %q", code, got, hdr.Get("X-Backup-Version"))
	}
	// A stale writer (same or older version) must not overwrite a newer backup.
	for _, v := range []int64{5, 4} {
		if code, body, _ := backupCall(t, s.URL, "PUT", alice.AccessToken, v, []byte("old")); code != 409 ||
			!bytes.Contains(body, []byte("backup_stale")) {
			t.Fatalf("stale put v%d = %d %s", v, code, body)
		}
	}
	if _, got, _ = backupCall(t, s.URL, "GET", alice.AccessToken, 0, nil); !bytes.Equal(got, blob) {
		t.Fatalf("stale write changed the backup: %v", got)
	}
	// Another user never sees Alice's backup.
	if code, _, _ := backupCall(t, s.URL, "GET", bob.AccessToken, 0, nil); code != 204 {
		t.Fatalf("bob sees alice backup: %d", code)
	}
	if code, _, _ := backupCall(t, s.URL, "DELETE", alice.AccessToken, 0, nil); code != 204 {
		t.Fatalf("delete = %d", code)
	}
	if code, _, _ := backupCall(t, s.URL, "GET", alice.AccessToken, 0, nil); code != 204 {
		t.Fatalf("after delete = %d", code)
	}
	// After deletion a fresh backup may start again at any version.
	if code, _, _ := backupCall(t, s.URL, "PUT", alice.AccessToken, 1, blob); code != 200 {
		t.Fatalf("put after delete = %d", code)
	}
}
