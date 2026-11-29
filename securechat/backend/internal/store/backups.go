package store

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
)

// KeyBackup is an opaque, client-encrypted blob. The server never decrypts it.
type KeyBackup struct {
	Version   int64
	Data      []byte
	UpdatedAt time.Time
}

func GetKeyBackup(ctx context.Context, db DBTX, userID uuid.UUID) (KeyBackup, error) {
	var b KeyBackup
	err := db.QueryRow(ctx, `SELECT version, data, updated_at FROM key_backups WHERE user_id = $1`, userID).
		Scan(&b.Version, &b.Data, &b.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return b, domain.ErrNotFound
	}
	return b, err
}

// PutKeyBackup stores the blob only when version is newer than the stored one,
// so a stale tab or device cannot overwrite a newer backup (ErrBackupStale).
func PutKeyBackup(ctx context.Context, db DBTX, userID uuid.UUID, version int64, data []byte) (time.Time, error) {
	var at time.Time
	err := db.QueryRow(ctx, `
		INSERT INTO key_backups (user_id, version, data) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET version = EXCLUDED.version, data = EXCLUDED.data, updated_at = now()
		WHERE key_backups.version < EXCLUDED.version
		RETURNING updated_at`, userID, version, data).Scan(&at)
	if errors.Is(err, pgx.ErrNoRows) {
		return at, domain.ErrBackupStale
	}
	return at, err
}

func DeleteKeyBackup(ctx context.Context, db DBTX, userID uuid.UUID) error {
	_, err := db.Exec(ctx, `DELETE FROM key_backups WHERE user_id = $1`, userID)
	return err
}
