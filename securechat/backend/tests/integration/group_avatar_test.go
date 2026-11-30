//go:build integration

package integration

import (
	"bytes"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/users"
)

// A tiny but valid-looking PNG (only the magic bytes are checked).
var pngBytes = append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, bytes.Repeat([]byte{1}, 32)...)

func TestGroupAvatar(t *testing.T) {
	f := newFixture(t)
	a, b, c := f.a, f.b, f.c
	g, err := f.svc.CreateGroup(ctx, a, "ảnh nhóm", []uuid.UUID{b})
	if err != nil {
		t.Fatal(err)
	}
	seq := func() int64 { return number(t, f.pool, `SELECT last_seq FROM conversations WHERE id=$1`, g.ID) }

	// No picture yet; members read, outsiders do not.
	if _, err := f.svc.GroupAvatar(ctx, b, g.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("no avatar yet: %v", err)
	}
	if _, err := f.svc.GroupAvatar(ctx, c, g.ID); !errors.Is(err, domain.ErrNotMember) {
		t.Fatalf("outsider read the group picture: %v", err)
	}

	// Only the owner sets it; bad formats and sizes are rejected.
	if err := f.svc.SetGroupAvatar(ctx, b, g.ID, pngBytes); !errors.Is(err, domain.ErrNotMember) {
		t.Fatalf("non-owner set the picture: %v", err)
	}
	if err := f.svc.SetGroupAvatar(ctx, a, g.ID, []byte("<svg onload=alert(1)>")); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatalf("svg accepted: %v", err)
	}
	if err := f.svc.SetGroupAvatar(ctx, a, g.ID, append(pngBytes, make([]byte, users.MaxAvatarBytes)...)); !errors.Is(err, domain.ErrAvatarTooLarge) {
		t.Fatalf("oversize accepted: %v", err)
	}
	if err := f.svc.SetGroupAvatar(ctx, a, g.ID, pngBytes); err != nil {
		t.Fatal(err)
	}
	if ev := lastOutbox(t, f); ev.System.Type != domain.SystemAvatarChanged || ev.System.ActorID != a || !sameSet(ev.Recipients, []uuid.UUID{b}) {
		t.Fatalf("avatar_changed: %+v", ev.System)
	}
	av, err := f.svc.GroupAvatar(ctx, b, g.ID)
	if err != nil || av.Mime != "image/png" || !bytes.Equal(av.Data, pngBytes) {
		t.Fatalf("member reads picture: %+v %v", av.Mime, err)
	}

	// Removing: owner only; a second removal writes nothing.
	if err := f.svc.DeleteGroupAvatar(ctx, b, g.ID); !errors.Is(err, domain.ErrNotMember) {
		t.Fatalf("non-owner removed the picture: %v", err)
	}
	if err := f.svc.DeleteGroupAvatar(ctx, a, g.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.GroupAvatar(ctx, b, g.ID); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("picture still there: %v", err)
	}
	before := seq()
	if err := f.svc.DeleteGroupAvatar(ctx, a, g.ID); err != nil || seq() != before {
		t.Fatalf("removing nothing must be a no-op: %v", err)
	}
}
