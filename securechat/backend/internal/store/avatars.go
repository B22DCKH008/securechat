package store

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
)

type Avatar struct {
	Mime      string
	Data      []byte
	UpdatedAt time.Time
}

func GetAvatar(ctx context.Context, db DBTX, userID uuid.UUID) (Avatar, error) {
	var a Avatar
	err := db.QueryRow(ctx, `SELECT mime, data, updated_at FROM user_avatars WHERE user_id = $1`, userID).
		Scan(&a.Mime, &a.Data, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, domain.ErrNotFound
	}
	return a, err
}

func SetAvatar(ctx context.Context, db DBTX, userID uuid.UUID, mime string, data []byte) (time.Time, error) {
	var at time.Time
	err := db.QueryRow(ctx, `INSERT INTO user_avatars (user_id, mime, data) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()
		RETURNING updated_at`, userID, mime, data).Scan(&at)
	return at, err
}

func DeleteAvatar(ctx context.Context, db DBTX, userID uuid.UUID) error {
	_, err := db.Exec(ctx, `DELETE FROM user_avatars WHERE user_id = $1`, userID)
	return err
}

// Group pictures (table group_avatars): same shape as user avatars, keyed by conversation.

func GetGroupAvatar(ctx context.Context, db DBTX, convID uuid.UUID) (Avatar, error) {
	var a Avatar
	err := db.QueryRow(ctx, `SELECT mime, data, updated_at FROM group_avatars WHERE conversation_id = $1`, convID).
		Scan(&a.Mime, &a.Data, &a.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, domain.ErrNotFound
	}
	return a, err
}

func SetGroupAvatar(ctx context.Context, db DBTX, convID uuid.UUID, mime string, data []byte) error {
	_, err := db.Exec(ctx, `INSERT INTO group_avatars (conversation_id, mime, data) VALUES ($1, $2, $3)
		ON CONFLICT (conversation_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
		convID, mime, data)
	return err
}

// DeleteGroupAvatar reports whether a picture existed.
func DeleteGroupAvatar(ctx context.Context, db DBTX, convID uuid.UUID) (bool, error) {
	tag, err := db.Exec(ctx, `DELETE FROM group_avatars WHERE conversation_id = $1`, convID)
	return tag.RowsAffected() > 0, err
}
