//go:build integration

package integration

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
)

func joinApprovalOf(t *testing.T, f *fixture, conv uuid.UUID) string {
	t.Helper()
	var mode string
	if err := f.pool.QueryRow(ctx, `SELECT join_approval FROM conversations WHERE id=$1`, conv).Scan(&mode); err != nil {
		t.Fatal(err)
	}
	return mode
}

func TestGroupJoinApproval(t *testing.T) {
	f := newFixture(t)
	a, b, c := f.a, f.b, f.c
	d, e := uuid.New(), uuid.New()
	if _, err := f.pool.Exec(ctx, `INSERT INTO users (id,username) VALUES ($1,'joind'),($2,'joine')`, d, e); err != nil {
		t.Fatal(err)
	}
	g, err := f.svc.CreateGroup(ctx, a, "duyệt", []uuid.UUID{b})
	if err != nil || g.JoinApproval != domain.JoinApprovalAuto || joinApprovalOf(t, f, g.ID) != domain.JoinApprovalAuto {
		t.Fatalf("new group must default to auto: %+v %v", g, err)
	}
	seq := func() int64 { return number(t, f.pool, `SELECT last_seq FROM conversations WHERE id=$1`, g.ID) }

	// auto: an ordinary member adds people directly.
	res, err := f.svc.AddOrRequestMembers(ctx, b, g.ID, []uuid.UUID{c})
	if err != nil || len(res.Pending) != 0 || len(res.Members) != 3 {
		t.Fatalf("auto add by member: %+v %v", res, err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemMembersAdded || ev.System.ActorID != b || !sameSet(ev.Recipients, []uuid.UUID{a, c}) {
		t.Fatalf("members_added by member: %+v", ev.System)
	}

	// Only the owner switches the mode; same mode twice writes nothing.
	if err := f.svc.SetJoinApproval(ctx, b, g.ID, domain.JoinApprovalManual); !errors.Is(err, domain.ErrNotMember) {
		t.Fatal("non-owner changed join approval")
	}
	if err := f.svc.SetJoinApproval(ctx, a, g.ID, "sometimes"); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatal("unknown mode accepted")
	}
	if err := f.svc.SetJoinApproval(ctx, a, g.ID, domain.JoinApprovalManual); err != nil {
		t.Fatal(err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemJoinApprovalChanged || ev.System.JoinApproval != domain.JoinApprovalManual || !sameSet(ev.Recipients, []uuid.UUID{b, c}) {
		t.Fatalf("join_approval_changed: %+v", ev.System)
	}
	before := seq()
	if err := f.svc.SetJoinApproval(ctx, a, g.ID, domain.JoinApprovalManual); err != nil || seq() != before {
		t.Fatalf("same mode again must be a no-op: %v", err)
	}
	convs, err := f.svc.ListConversations(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	for _, cv := range convs {
		want := ""
		if cv.ID == g.ID {
			want = domain.JoinApprovalManual
		}
		if cv.JoinApproval != want {
			t.Fatalf("listing joinApproval for %s: %q want %q", cv.Kind, cv.JoinApproval, want)
		}
	}

	// manual: a member's add becomes a pending request, not a membership.
	res, err = f.svc.AddOrRequestMembers(ctx, b, g.ID, []uuid.UUID{d})
	if err != nil || !slices.Equal(res.Pending, []uuid.UUID{d}) || len(res.Members) != 3 {
		t.Fatalf("manual add by member: %+v %v", res, err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemJoinRequested || ev.System.ActorID != b ||
		!slices.Equal(ev.System.UserIDs, []uuid.UUID{d}) || !sameSet(ev.Recipients, []uuid.UUID{a, c}) {
		t.Fatalf("join_requested: %+v", ev.System)
	}
	if _, err := f.svc.History(ctx, d, g.ID, 0, 50); !errors.Is(err, domain.ErrNotMember) {
		t.Fatal("pending user can read the group")
	}
	before = seq()
	if res, err := f.svc.AddOrRequestMembers(ctx, c, g.ID, []uuid.UUID{d}); err != nil || len(res.Pending) != 0 || seq() != before {
		t.Fatalf("re-proposing a pending user must be a no-op: %+v %v", res, err)
	}

	// Any member sees the requests; outsiders do not.
	reqs, err := f.svc.ListJoinRequests(ctx, c, g.ID)
	if err != nil || len(reqs) != 1 || reqs[0].UserID != d || reqs[0].RequestedBy != b || reqs[0].Username != "joind" {
		t.Fatalf("list requests: %+v %v", reqs, err)
	}
	if _, err := f.svc.ListJoinRequests(ctx, d, g.ID); !errors.Is(err, domain.ErrNotMember) {
		t.Fatal("outsider listed join requests")
	}

	// Only the owner decides; unknown requests are not found.
	if err := f.svc.DecideJoinRequest(ctx, b, g.ID, d, true); !errors.Is(err, domain.ErrNotMember) {
		t.Fatal("non-owner approved")
	}
	if err := f.svc.DecideJoinRequest(ctx, a, g.ID, e, true); !errors.Is(err, domain.ErrNotFound) {
		t.Fatal("approved a request that does not exist")
	}
	if err := f.svc.DecideJoinRequest(ctx, a, g.ID, d, true); err != nil {
		t.Fatal(err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemMembersAdded || ev.System.ActorID != a ||
		!slices.Equal(ev.System.UserIDs, []uuid.UUID{d}) || !sameSet(ev.Recipients, []uuid.UUID{b, c, d}) {
		t.Fatalf("approval event: %+v", ev.System)
	}
	if h, err := f.svc.History(ctx, d, g.ID, 0, 50); err != nil || len(h) != 1 || h[0].System.Type != domain.SystemMembersAdded {
		t.Fatalf("approved member must see from its join message on: %v", err)
	}

	// Decline: the request disappears, nobody joins.
	if res, err := f.svc.AddOrRequestMembers(ctx, c, g.ID, []uuid.UUID{e}); err != nil || len(res.Pending) != 1 {
		t.Fatalf("second request: %v", err)
	}
	if err := f.svc.DecideJoinRequest(ctx, a, g.ID, e, false); err != nil {
		t.Fatal(err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemJoinRequestDeclined || !sameSet(ev.Recipients, []uuid.UUID{b, c, d}) {
		t.Fatalf("join_request_declined: %+v", ev.System)
	}
	if reqs, _ := f.svc.ListJoinRequests(ctx, a, g.ID); len(reqs) != 0 {
		t.Fatal("declined request still pending")
	}
	if _, err := f.svc.History(ctx, e, g.ID, 0, 50); !errors.Is(err, domain.ErrNotMember) {
		t.Fatal("declined user joined")
	}

	// The owner adds directly even in manual mode; that clears a pending request.
	if res, err := f.svc.AddOrRequestMembers(ctx, b, g.ID, []uuid.UUID{e}); err != nil || len(res.Pending) != 1 {
		t.Fatalf("third request: %v", err)
	}
	if res, err := f.svc.AddOrRequestMembers(ctx, a, g.ID, []uuid.UUID{e}); err != nil || len(res.Pending) != 0 || len(res.Members) != 5 {
		t.Fatalf("owner add in manual mode: %+v %v", res, err)
	}
	if reqs, _ := f.svc.ListJoinRequests(ctx, a, g.ID); len(reqs) != 0 {
		t.Fatal("direct add left a stale request")
	}

	// Seq stays gapless across every system message above.
	if number(t, f.pool, `SELECT count(*) FROM messages WHERE conversation_id=$1`, g.ID) != seq() {
		t.Fatal("seq gap")
	}
}
