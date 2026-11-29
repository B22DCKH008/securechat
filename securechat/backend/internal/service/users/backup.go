package users

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/store"
)

// MaxKeyBackupBytes bounds one encrypted backup (keys + compressed history).
const MaxKeyBackupBytes = 32 << 20

func (s *Service) KeyBackup(ctx context.Context, userID uuid.UUID) (store.KeyBackup, error) {
	return store.GetKeyBackup(ctx, s.db, userID)
}

func (s *Service) PutKeyBackup(ctx context.Context, userID uuid.UUID, version int64, data []byte) (time.Time, error) {
	if version <= 0 || len(data) == 0 {
		return time.Time{}, domain.ErrInvalidInput
	}
	if len(data) > MaxKeyBackupBytes {
		return time.Time{}, domain.ErrBackupTooLarge
	}
	return store.PutKeyBackup(ctx, s.db, userID, version, data)
}

func (s *Service) DeleteKeyBackup(ctx context.Context, userID uuid.UUID) error {
	return store.DeleteKeyBackup(ctx, s.db, userID)
}
