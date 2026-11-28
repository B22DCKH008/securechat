//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/gateway"
	"github.com/securechat/backend/internal/httpapi"
	"github.com/securechat/backend/internal/platform/objectstore"
	"github.com/securechat/backend/internal/service/attachments"
	"github.com/securechat/backend/internal/service/keys"
)

const mediaOrigin = "http://localhost:5173"

func mediaStore(t *testing.T) *objectstore.S3 {
	t.Helper()
	endpoint := env("TEST_S3_ENDPOINT", "http://localhost:9000")
	s, err := objectstore.New(objectstore.Config{Endpoint: endpoint, PublicEndpoint: endpoint,
		AccessKey: env("TEST_S3_ACCESS_KEY", "securechat-test"), SecretKey: env("TEST_S3_SECRET_KEY", "securechat-test-secret"),
		Bucket: env("TEST_S3_BUCKET", "securechat-test"), Region: "us-east-1", CORSOrigins: []string{mediaOrigin}})
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(60 * time.Second)
	for {
		op, cancel := context.WithTimeout(ctx, 5*time.Second)
		err = s.EnsureBucket(op)
		cancel()
		if err == nil {
			return s
		}
		if time.Now().After(deadline) {
			t.Fatalf("S3-compatible store required (TEST_S3_ENDPOINT): %v", err)
		}
		time.Sleep(time.Second)
	}
}

func mediaLimits() attachments.Limits {
	return attachments.Limits{MaxBytes: 1024, UserQuotaBytes: 3000, URLTTL: time.Minute, PendingTTL: time.Hour, Retention: 24 * time.Hour}
}

// postForm performs the browser-style signed POST without following redirects.
func postForm(t *testing.T, url string, fields map[string]string, body []byte) *http.Response {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for k, v := range fields {
		if err := w.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	part, err := w.CreateFormFile("file", "blob")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = part.Write(body)
	_ = w.Close()
	req, err := http.NewRequest(http.MethodPost, url, &buf)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Origin", mediaOrigin)
	client := &http.Client{Timeout: 10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { res.Body.Close() })
	return res
}

func fetch(t *testing.T, url string) (int, []byte, http.Header) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	req.Header.Set("Origin", mediaOrigin)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, b, res.Header
}

func mediaServer(t *testing.T, f *fixture, media *attachments.Service) *httptest.Server {
	t.Helper()
	a, err := auth.NewService(f.pool, auth.NewIssuer(secret, 15*time.Minute), false)
	if err != nil {
		t.Fatal(err)
	}
	hub := gateway.NewHub(5)
	ws := gateway.NewHandler(hub, f.svc, noPresence{}, allowAll{}, a, gateway.Options{AllowedOrigins: []string{"*"}, PingInterval: time.Second, PongTimeout: time.Second, SendBuffer: 8, MaxFrameBytes: 131072}, quiet)
	s := httptest.NewServer(httpapi.NewRouter(httpapi.Deps{Messaging: f.svc, Attachments: media, Keys: keys.New(f.pool), Auth: a, Limiter: allowAll{}, WS: ws, Log: quiet, Ready: f.pool.Ping, InstanceID: "test"}))
	t.Cleanup(func() { hub.CloseAll("test done"); s.Close() })
	return s
}

func TestAttachmentHTTPUploadDownloadAndAuthorization(t *testing.T) {
	f := newFixture(t)
	objects := mediaStore(t)
	s := mediaServer(t, f, attachments.New(f.pool, objects, mediaLimits()))
	alice, bob, eve := register(t, s, "mediaalice"), register(t, s, "mediabob"), register(t, s, "mediaeve")
	var conv domain.Conversation
	if err := json.Unmarshal(request(t, s.URL, "POST", "/v1/conversations", alice.AccessToken, map[string]any{"peerUserId": bob.UserID}, 200), &conv); err != nil {
		t.Fatal(err)
	}
	base := "/v1/conversations/" + conv.ID.String() + "/attachments"
	blob := bytes.Repeat([]byte{0xA7}, 900)

	request(t, s.URL, "POST", base, "", map[string]any{"sizeBytes": 900}, 401)
	request(t, s.URL, "POST", base, eve.AccessToken, map[string]any{"sizeBytes": 900}, 403)
	request(t, s.URL, "POST", base, alice.AccessToken, map[string]any{"sizeBytes": 0}, 400)
	request(t, s.URL, "POST", base, alice.AccessToken, map[string]any{"sizeBytes": 900, "fileName": "x.png"}, 400)
	if body := request(t, s.URL, "POST", base, alice.AccessToken, map[string]any{"sizeBytes": 1025}, 413); !bytes.Contains(body, []byte("attachment_too_large")) {
		t.Fatalf("too large: %s", body)
	}

	var up attachments.Upload
	if err := json.Unmarshal(request(t, s.URL, "POST", base, alice.AccessToken, map[string]any{"sizeBytes": 900}, 201), &up); err != nil {
		t.Fatal(err)
	}
	item := "/v1/attachments/" + up.AttachmentID.String()
	if body := request(t, s.URL, "POST", item+"/complete", alice.AccessToken, nil, 409); !bytes.Contains(body, []byte("upload_incomplete")) {
		t.Fatalf("complete before upload: %s", body)
	}
	request(t, s.URL, "GET", item, bob.AccessToken, nil, 404) // pending is not readable

	// The signed policy binds the exact size and the server-chosen key.
	for _, wrong := range [][]byte{blob[:899], append(bytes.Clone(blob), 1)} {
		if res := postForm(t, up.UploadURL, up.UploadFields, wrong); res.StatusCode < 300 {
			t.Fatalf("store accepted %d bytes for a 900 byte policy: %d", len(wrong), res.StatusCode)
		}
	}
	other := map[string]string{}
	for k, v := range up.UploadFields {
		other[k] = v
	}
	other["key"] = "attachments/" + uuid.NewString()
	if res := postForm(t, up.UploadURL, other, blob); res.StatusCode < 300 {
		t.Fatalf("store accepted a rewritten key: %d", res.StatusCode)
	}
	if _, err := objects.Size(ctx, other["key"]); !errors.Is(err, objectstore.ErrObjectNotFound) {
		t.Fatalf("rewritten key stored: %v", err)
	}

	res := postForm(t, up.UploadURL, up.UploadFields, blob)
	if res.StatusCode >= 300 {
		t.Fatalf("signed upload failed: %d", res.StatusCode)
	}
	// Without this header a browser reports the upload as failed.
	if res.Header.Get("Access-Control-Allow-Origin") != mediaOrigin {
		t.Fatalf("upload response lacks CORS header: %v", res.Header)
	}

	request(t, s.URL, "POST", item+"/complete", bob.AccessToken, nil, 404) // only the uploader
	first := request(t, s.URL, "POST", item+"/complete", alice.AccessToken, nil, 200)
	if again := request(t, s.URL, "POST", item+"/complete", alice.AccessToken, nil, 200); !bytes.Equal(first, again) {
		t.Fatalf("complete is not idempotent: %s / %s", first, again)
	}

	var down attachments.Download
	if err := json.Unmarshal(request(t, s.URL, "GET", item, bob.AccessToken, nil, 200), &down); err != nil {
		t.Fatal(err)
	}
	status, got, header := fetch(t, down.DownloadURL)
	if status != 200 || !bytes.Equal(got, blob) || header.Get("Access-Control-Allow-Origin") != mediaOrigin {
		t.Fatalf("signed download: %d len=%d cors=%q", status, len(got), header.Get("Access-Control-Allow-Origin"))
	}
	unsigned := down.DownloadURL[:bytes.IndexByte([]byte(down.DownloadURL), '?')]
	if status, _, _ := fetch(t, unsigned); status != 403 {
		t.Fatalf("anonymous download status %d", status)
	}
	if status, _, _ := fetch(t, down.DownloadURL+"0"); status != 403 {
		t.Fatalf("tampered download status %d", status)
	}
	request(t, s.URL, "GET", item, eve.AccessToken, nil, 404)
	request(t, s.URL, "GET", "/v1/attachments/"+uuid.NewString(), alice.AccessToken, nil, 404)
	request(t, s.URL, "GET", "/v1/attachments/not-a-uuid", alice.AccessToken, nil, 400)

	disabled := mediaServer(t, f, nil)
	carol := register(t, disabled, "mediacarol")
	if body := request(t, disabled.URL, "GET", item, carol.AccessToken, nil, 503); !bytes.Contains(body, []byte("attachments_disabled")) {
		t.Fatalf("disabled: %s", body)
	}
}

func TestAttachmentQuotaVisibilityAndCleanup(t *testing.T) {
	f := newFixture(t)
	objects := mediaStore(t)
	media := attachments.New(f.pool, objects, mediaLimits()) // quota 3000, max 1024

	// Concurrent reservations cannot overshoot the quota.
	var wg sync.WaitGroup
	results := make(chan error, 10)
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := media.Create(ctx, f.a, f.conv, 1000)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	created := 0
	for err := range results {
		if err == nil {
			created++
		} else if !errors.Is(err, domain.ErrQuotaExceeded) {
			t.Fatalf("unexpected create error: %v", err)
		}
	}
	if created != 3 || number(t, f.pool, `SELECT coalesce(sum(size_bytes),0)::bigint FROM attachments`) != 3000 {
		t.Fatalf("quota: %d reservations", created)
	}

	// Group visibility follows membership at upload time.
	d := uuid.New()
	if _, err := f.pool.Exec(ctx, `INSERT INTO users (id,username) VALUES ($1,'media-user3')`, d); err != nil {
		t.Fatal(err)
	}
	g, err := f.svc.CreateGroup(ctx, f.b, "media group", []uuid.UUID{f.c})
	if err != nil {
		t.Fatal(err)
	}
	upload := func(user, conv uuid.UUID) uuid.UUID {
		t.Helper()
		up, err := media.Create(ctx, user, conv, 10)
		if err != nil {
			t.Fatal(err)
		}
		if res := postForm(t, up.UploadURL, up.UploadFields, []byte("0123456789")); res.StatusCode >= 300 {
			t.Fatalf("upload: %d", res.StatusCode)
		}
		if _, err := media.Complete(ctx, user, up.AttachmentID); err != nil {
			t.Fatal(err)
		}
		return up.AttachmentID
	}
	early := upload(f.b, g.ID)
	if _, err := f.svc.Send(ctx, groupSend(f.b, g.ID, "media-msg", copiesFor(f.c))); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.AddMembers(ctx, f.b, g.ID, []uuid.UUID{d}); err != nil {
		t.Fatal(err)
	}
	late := upload(f.b, g.ID)
	if _, err := media.DownloadURL(ctx, f.c, early); err != nil {
		t.Fatalf("original member: %v", err)
	}
	if _, err := media.DownloadURL(ctx, d, early); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("late member read earlier media: %v", err)
	}
	if _, err := media.DownloadURL(ctx, d, late); err != nil {
		t.Fatalf("late member, later media: %v", err)
	}
	if err := f.svc.RemoveMember(ctx, f.b, g.ID, f.c); err != nil {
		t.Fatal(err)
	}
	if _, err := media.DownloadURL(ctx, f.c, early); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("removed member still has access: %v", err)
	}

	// Cleanup keeps rows while the store is unreachable, then removes both.
	if _, err := f.pool.Exec(ctx, `UPDATE attachments SET expires_at = now() - interval '1 second' WHERE id = $1`, early); err != nil {
		t.Fatal(err)
	}
	if _, err := media.DownloadURL(ctx, f.b, early); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("expired media readable: %v", err)
	}
	broken, err := objectstore.New(objectstore.Config{Endpoint: "http://127.0.0.1:1", PublicEndpoint: "http://127.0.0.1:1", AccessKey: "x", SecretKey: "y", Bucket: "securechat-test", Region: "us-east-1"})
	if err != nil {
		t.Fatal(err)
	}
	if n, err := attachments.New(f.pool, broken, mediaLimits()).CleanupExpired(ctx); n != 0 || !errors.Is(err, domain.ErrStorageUnavailable) {
		t.Fatalf("cleanup with store down: %d %v", n, err)
	}
	if number(t, f.pool, `SELECT count(*) FROM attachments WHERE id = $1`, early) != 1 {
		t.Fatal("row lost although its object was not deleted")
	}
	var key string
	if err := f.pool.QueryRow(ctx, `SELECT object_key FROM attachments WHERE id = $1`, early).Scan(&key); err != nil {
		t.Fatal(err)
	}
	if n, err := media.CleanupExpired(ctx); n != 1 || err != nil {
		t.Fatalf("cleanup: %d %v", n, err)
	}
	if _, err := objects.Size(ctx, key); !errors.Is(err, objectstore.ErrObjectNotFound) {
		t.Fatalf("object survived cleanup: %v", err)
	}
	if _, err := media.DownloadURL(ctx, f.b, late); err != nil {
		t.Fatalf("cleanup removed a live attachment: %v", err)
	}
}

func TestAttachmentMigrationDownAndUp(t *testing.T) {
	pool, _ := database(t, 0)
	for _, file := range []string{"../../migrations/000005_attachments.down.sql", "../../migrations/000005_attachments.up.sql"} {
		sql, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("%s: %v", file, err)
		}
	}
	if number(t, pool, `SELECT count(*) FROM attachments`) != 0 {
		t.Fatal("unexpected rows")
	}
}
