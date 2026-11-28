//go:build integration

package integration

import (
	"bytes"
	"encoding/json"
	"errors"
	"sync"
	"testing"

	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/keys"
)

func bundle(identity byte, ids ...int) keys.UploadRequest {
	r := keys.UploadRequest{DeviceID: 1, RegistrationID: 7, IdentityKey: bytes.Repeat([]byte{identity}, 33),
		SignedPreKeyID: 1, SignedPreKey: bytes.Repeat([]byte{identity}, 33), SignedPreKeySignature: bytes.Repeat([]byte{identity}, 64)}
	for _, id := range ids {
		r.OneTimePreKeys = append(r.OneTimePreKeys, domain.OneTimePreKey{KeyID: id, PublicKey: []byte{identity, byte(id)}})
	}
	return r
}

func TestPreKeyDirectoryIdentityChangeStatusAndClaims(t *testing.T) {
	f := newFixture(t)
	svc := keys.New(f.pool)
	if _, err := svc.Identity(ctx, f.b, 1); !errors.Is(err, domain.ErrNoPreKeyBundle) {
		t.Fatalf("identity without bundle: %v", err)
	}
	if st, err := svc.Status(ctx, f.b, 1); err != nil || st.IdentityKey != nil || st.OneTimePreKeys != 0 {
		t.Fatalf("empty status: %+v %v", st, err)
	}
	if err := svc.Upload(ctx, f.b, bundle(1, 1, 2, 3)); err != nil {
		t.Fatal(err)
	}
	// Same identity: replenishing appends.
	if err := svc.Upload(ctx, f.b, bundle(1, 4, 5)); err != nil {
		t.Fatal(err)
	}
	if st, _ := svc.Status(ctx, f.b, 1); st.OneTimePreKeys != 5 {
		t.Fatalf("replenish: %+v", st)
	}
	// Reading identity or status consumes nothing.
	if id, err := svc.Identity(ctx, f.b, 1); err != nil || id[0] != 1 {
		t.Fatal(err)
	}
	if st, _ := svc.Status(ctx, f.b, 1); st.OneTimePreKeys != 5 {
		t.Fatalf("status consumed a key: %+v", st)
	}
	// New installation reusing key IDs: no old pre-key may survive.
	if err := svc.Upload(ctx, f.b, bundle(2, 1, 2)); err != nil {
		t.Fatal(err)
	}
	for _, want := range []int{1, 2} {
		b, err := svc.Claim(ctx, f.b, 1)
		if err != nil || b.OneTimePreKeyID == nil || *b.OneTimePreKeyID != want || b.OneTimePreKey[0] != 2 || b.IdentityKey[0] != 2 {
			t.Fatalf("claim after identity change: %+v %v", b, err)
		}
	}
	if b, err := svc.Claim(ctx, f.b, 1); err != nil || b.OneTimePreKeyID != nil {
		t.Fatalf("exhausted claim: %+v %v", b, err)
	}

	// Concurrent claims never hand out a key twice and never mix identities
	// while the owner switches installation.
	if err := svc.Upload(ctx, f.b, bundle(3, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19)); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	claimed := make(chan domain.PreKeyBundle, 40)
	for i := range 40 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if i == 10 {
				if err := svc.Upload(ctx, f.b, bundle(4, 20, 21, 22, 23, 24, 25)); err != nil {
					t.Error(err)
				}
			}
			b, err := svc.Claim(ctx, f.b, 1)
			if err != nil {
				t.Error(err)
				return
			}
			claimed <- b
		}()
	}
	wg.Wait()
	close(claimed)
	seen := map[int]bool{}
	for b := range claimed {
		if b.OneTimePreKeyID == nil {
			continue
		}
		if b.OneTimePreKey[0] != b.IdentityKey[0] {
			t.Fatalf("pre-key of identity %d served with identity %d", b.OneTimePreKey[0], b.IdentityKey[0])
		}
		if seen[*b.OneTimePreKeyID] {
			t.Fatalf("pre-key %d served twice", *b.OneTimePreKeyID)
		}
		seen[*b.OneTimePreKeyID] = true
	}

	bad := []keys.UploadRequest{bundle(5, 1, 1), bundle(5, -1), bundle(5, make([]int, 101)...)}
	long := bundle(5)
	long.IdentityKey = make([]byte, 65)
	for _, r := range append(bad, long) {
		if err := svc.Upload(ctx, f.b, r); !errors.Is(err, domain.ErrInvalidInput) {
			t.Fatalf("invalid upload accepted: %v", err)
		}
	}
}

func TestKeyStatusAndIdentityHTTP(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	owner, peer := register(t, s, "keyowner"), register(t, s, "keypeer")
	identityPath := "/v1/users/" + owner.UserID.String() + "/devices/1/identity"
	request(t, s.URL, "GET", "/v1/keys/status", "", nil, 401)
	request(t, s.URL, "GET", identityPath, peer.AccessToken, nil, 404)
	request(t, s.URL, "PUT", "/v1/keys/bundle", owner.AccessToken, bundle(9, 1, 2), 204)
	var st keys.Status
	if err := json.Unmarshal(request(t, s.URL, "GET", "/v1/keys/status", owner.AccessToken, nil, 200), &st); err != nil || st.OneTimePreKeys != 2 || len(st.IdentityKey) != 33 {
		t.Fatalf("status: %+v %v", st, err)
	}
	// Status is scoped to the caller: the peer sees only its own (empty) state.
	if err := json.Unmarshal(request(t, s.URL, "GET", "/v1/keys/status", peer.AccessToken, nil, 200), &st); err != nil || st.OneTimePreKeys != 0 || st.IdentityKey != nil {
		t.Fatalf("peer status: %+v %v", st, err)
	}
	var id struct {
		IdentityKey []byte `json:"identityKey"`
	}
	if err := json.Unmarshal(request(t, s.URL, "GET", identityPath, peer.AccessToken, nil, 200), &id); err != nil || len(id.IdentityKey) != 33 {
		t.Fatal(err)
	}
	request(t, s.URL, "GET", "/v1/users/"+owner.UserID.String()+"/devices/0/identity", peer.AccessToken, nil, 400)
}
