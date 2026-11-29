//go:build integration

package integration

import (
	"bytes"
	"io"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

func avatarCall(t *testing.T, method, url, token string, body []byte, hdr map[string]string) (*http.Response, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, url, bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	return res, data
}

func TestAvatarAPI(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	alice := register(t, s, "avatar_alice")
	bob := register(t, s, "avatar_bob")
	aliceURL := s.URL + "/v1/users/" + alice.UserID.String() + "/avatar"
	png := append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, make([]byte, 32)...)

	if res, _ := avatarCall(t, "GET", aliceURL, "", nil, nil); res.StatusCode != 401 {
		t.Fatalf("anonymous = %d", res.StatusCode)
	}
	if res, _ := avatarCall(t, "GET", aliceURL, bob.AccessToken, nil, nil); res.StatusCode != 204 {
		t.Fatalf("no avatar yet = %d", res.StatusCode)
	}
	// Only JPEG/PNG/WebP by magic bytes; SVG/HTML never stored, whatever Content-Type says.
	for _, bad := range [][]byte{[]byte("<svg onload=alert(1)>"), []byte("<html>"), {}} {
		if res, _ := avatarCall(t, "PUT", s.URL+"/v1/me/avatar", alice.AccessToken, bad,
			map[string]string{"Content-Type": "image/png"}); res.StatusCode != 400 {
			t.Fatalf("bad image %q = %d", bad, res.StatusCode)
		}
	}
	if res, _ := avatarCall(t, "PUT", s.URL+"/v1/me/avatar", alice.AccessToken,
		append(png, make([]byte, 256<<10)...), nil); res.StatusCode != 413 {
		t.Fatalf("too large = %d", res.StatusCode)
	}
	if res, body := avatarCall(t, "PUT", s.URL+"/v1/me/avatar", alice.AccessToken, png, nil); res.StatusCode != 200 {
		t.Fatalf("put = %d %s", res.StatusCode, body)
	}
	res, got := avatarCall(t, "GET", aliceURL, bob.AccessToken, nil, nil)
	if res.StatusCode != 200 || !bytes.Equal(got, png) || res.Header.Get("Content-Type") != "image/png" ||
		res.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("get = %d %q %q", res.StatusCode, res.Header.Get("Content-Type"), res.Header.Get("X-Content-Type-Options"))
	}
	etag := res.Header.Get("ETag")
	if res, _ := avatarCall(t, "GET", aliceURL, bob.AccessToken, nil, map[string]string{"If-None-Match": etag}); res.StatusCode != 304 {
		t.Fatalf("revalidate = %d", res.StatusCode)
	}
	if res, _ := avatarCall(t, "GET", s.URL+"/v1/users/"+uuid.NewString()+"/avatar", bob.AccessToken, nil, nil); res.StatusCode != 204 {
		t.Fatalf("unknown user = %d", res.StatusCode)
	}
	if res, _ := avatarCall(t, "DELETE", s.URL+"/v1/me/avatar", alice.AccessToken, nil, nil); res.StatusCode != 204 {
		t.Fatalf("delete = %d", res.StatusCode)
	}
	if res, _ := avatarCall(t, "GET", aliceURL, bob.AccessToken, nil, nil); res.StatusCode != 204 {
		t.Fatalf("after delete = %d", res.StatusCode)
	}
}
