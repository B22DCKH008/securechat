//go:build integration

package integration

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/service/users"
)

func TestFriendsAndNicknamesAPI(t *testing.T) {
	f := newFixture(t)
	s, _, _ := server(t, f)
	alice := register(t, s, "friend_alice")
	bob := register(t, s, "friend_bob")
	carol := register(t, s, "friend_carol")
	list := func(token string) users.Friends {
		t.Helper()
		var out users.Friends
		if err := json.Unmarshal(request(t, s.URL, "GET", "/v1/friends", token, nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	status := func(token string, id uuid.UUID) string {
		t.Helper()
		var out struct{ Status string }
		if err := json.Unmarshal(request(t, s.URL, "POST", "/v1/friends/"+id.String(), token, nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out.Status
	}

	request(t, s.URL, "GET", "/v1/friends", "", nil, 401)
	request(t, s.URL, "POST", "/v1/friends/"+alice.UserID.String(), alice.AccessToken, nil, 400) // self
	request(t, s.URL, "POST", "/v1/friends/"+uuid.NewString(), alice.AccessToken, nil, 404)

	if st := status(alice.AccessToken, bob.UserID); st != "pending" {
		t.Fatalf("request = %s", st)
	}
	if st := status(alice.AccessToken, bob.UserID); st != "pending" {
		t.Fatalf("repeat request = %s", st)
	}
	if l := list(alice.AccessToken); len(l.Outgoing) != 1 || l.Outgoing[0].Username != "friend_bob" || len(l.Friends) != 0 {
		t.Fatalf("alice view: %+v", l)
	}
	if l := list(bob.AccessToken); len(l.Incoming) != 1 || l.Incoming[0].UserID != alice.UserID {
		t.Fatalf("bob view: %+v", l)
	}
	// Only the receiver can accept.
	request(t, s.URL, "POST", "/v1/friends/"+bob.UserID.String()+"/accept", alice.AccessToken, nil, 404)
	request(t, s.URL, "POST", "/v1/friends/"+alice.UserID.String()+"/accept", bob.AccessToken, nil, 204)
	if l := list(alice.AccessToken); len(l.Friends) != 1 || len(l.Outgoing) != 0 {
		t.Fatalf("after accept: %+v", l)
	}
	// Mutual requests become friends without an explicit accept.
	status(carol.AccessToken, alice.UserID)
	if st := status(alice.AccessToken, carol.UserID); st != "accepted" {
		t.Fatalf("mutual request = %s", st)
	}
	request(t, s.URL, "DELETE", "/v1/friends/"+carol.UserID.String(), alice.AccessToken, nil, 204)
	if l := list(carol.AccessToken); len(l.Friends)+len(l.Incoming)+len(l.Outgoing) != 0 {
		t.Fatalf("after unfriend: %+v", l)
	}

	// Nicknames follow the account, are private to their owner and validated.
	put := func(token string, id uuid.UUID, name string, want int) {
		t.Helper()
		request(t, s.URL, "PUT", "/v1/nicknames/"+id.String(), token, map[string]string{"nickname": name}, want)
	}
	put(alice.AccessToken, bob.UserID, "  Bạn   Bob  ", 204)
	put(alice.AccessToken, alice.UserID, "me", 400)
	put(alice.AccessToken, uuid.New(), "x", 404)
	put(alice.AccessToken, bob.UserID, strings.Repeat("a", 41), 400)
	var got struct{ Nicknames map[string]string }
	if err := json.Unmarshal(request(t, s.URL, "GET", "/v1/nicknames", alice.AccessToken, nil, 200), &got); err != nil {
		t.Fatal(err)
	}
	if got.Nicknames[bob.UserID.String()] != "Bạn Bob" || len(got.Nicknames) != 1 {
		t.Fatalf("nicknames: %+v", got)
	}
	var other struct{ Nicknames map[string]string }
	_ = json.Unmarshal(request(t, s.URL, "GET", "/v1/nicknames", bob.AccessToken, nil, 200), &other)
	if len(other.Nicknames) != 0 {
		t.Fatal("bob sees alice's nicknames")
	}
	put(alice.AccessToken, bob.UserID, "", 204)
	got.Nicknames = nil
	_ = json.Unmarshal(request(t, s.URL, "GET", "/v1/nicknames", alice.AccessToken, nil, 200), &got)
	if len(got.Nicknames) != 0 {
		t.Fatalf("empty nickname did not delete: %+v", got)
	}
}

// An unnamed group is allowed; clients show it by member names.
func TestUnnamedGroup(t *testing.T) {
	f := newFixture(t)
	g, err := f.svc.CreateGroup(ctx, f.a, "   ", []uuid.UUID{f.b, f.c})
	if err != nil || g.Title != nil || len(g.Members) != 3 {
		t.Fatalf("unnamed group: %+v %v", g, err)
	}
}
