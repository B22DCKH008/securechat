package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
)

// Friendship is seen from one user's side: Peer is the other user.
type Friendship struct {
	Peer        domain.UserSummary
	Status      string // pending | accepted
	RequestedBy uuid.UUID
	CreatedAt   time.Time
	AcceptedAt  *time.Time
}

// pair orders two users the same way PostgreSQL compares uuid values (bytewise,
// which equals comparing the canonical lowercase strings).
func pair(a, b uuid.UUID) (uuid.UUID, uuid.UUID) {
	if a.String() < b.String() {
		return a, b
	}
	return b, a
}

func ListFriendships(ctx context.Context, db DBTX, userID uuid.UUID) ([]Friendship, error) {
	rows, err := db.Query(ctx, `
		SELECT u.id, u.username, f.status, f.requested_by, f.created_at, f.accepted_at
		FROM friendships f
		JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
		WHERE f.user_a = $1 OR f.user_b = $1
		ORDER BY lower(u.username) COLLATE "C"`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Friendship{}
	for rows.Next() {
		var f Friendship
		if err := rows.Scan(&f.Peer.UserID, &f.Peer.Username, &f.Status, &f.RequestedBy, &f.CreatedAt, &f.AcceptedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// RequestFriend creates a pending request, or accepts when the other user had
// already asked. Repeating a request is idempotent. One upsert statement, so two
// users requesting each other at the same time still end up accepted.
func RequestFriend(ctx context.Context, db DBTX, me, other uuid.UUID) (string, error) {
	a, b := pair(me, other)
	var status string
	err := db.QueryRow(ctx, `
		INSERT INTO friendships (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'pending')
		ON CONFLICT (user_a, user_b) DO UPDATE SET
			status = CASE WHEN friendships.status = 'pending' AND friendships.requested_by <> EXCLUDED.requested_by
				THEN 'accepted' ELSE friendships.status END,
			accepted_at = CASE WHEN friendships.status = 'pending' AND friendships.requested_by <> EXCLUDED.requested_by
				THEN now() ELSE friendships.accepted_at END
		RETURNING status`, a, b, me).Scan(&status)
	return status, err
}

// AcceptFriend accepts a pending request that `other` sent to `me`.
func AcceptFriend(ctx context.Context, db DBTX, me, other uuid.UUID) error {
	a, b := pair(me, other)
	tag, err := db.Exec(ctx, `UPDATE friendships SET status='accepted', accepted_at=now()
		WHERE user_a=$1 AND user_b=$2 AND status='pending' AND requested_by=$3`, a, b, other)
	if err == nil && tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	return err
}

// RemoveFriendship unfriends, cancels an outgoing or declines an incoming request.
func RemoveFriendship(ctx context.Context, db DBTX, me, other uuid.UUID) error {
	a, b := pair(me, other)
	_, err := db.Exec(ctx, `DELETE FROM friendships WHERE user_a=$1 AND user_b=$2`, a, b)
	return err
}

func ListNicknames(ctx context.Context, db DBTX, owner uuid.UUID) (map[string]string, error) {
	rows, err := db.Query(ctx, `SELECT target_id, nickname FROM contact_nicknames WHERE owner_id = $1`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id uuid.UUID
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			return nil, err
		}
		out[id.String()] = name
	}
	return out, rows.Err()
}

// SetNickname stores the owner's private name for target; empty deletes it.
func SetNickname(ctx context.Context, db DBTX, owner, target uuid.UUID, nickname string) error {
	if nickname == "" {
		_, err := db.Exec(ctx, `DELETE FROM contact_nicknames WHERE owner_id=$1 AND target_id=$2`, owner, target)
		return err
	}
	_, err := db.Exec(ctx, `INSERT INTO contact_nicknames (owner_id, target_id, nickname) VALUES ($1,$2,$3)
		ON CONFLICT (owner_id, target_id) DO UPDATE SET nickname = EXCLUDED.nickname, updated_at = now()`, owner, target, nickname)
	return err
}
