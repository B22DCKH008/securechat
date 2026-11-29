package users

import (
	"bytes"
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/store"
)

// MaxAvatarBytes matches the table CHECK. The client resizes to a small square
// (about 256 px) before upload, which is far below this limit.
const MaxAvatarBytes = 256 << 10

// SniffAvatar accepts only JPEG, PNG and WebP, recognised by their magic bytes.
// The declared Content-Type is ignored: SVG/HTML can never be stored or served.
func SniffAvatar(data []byte) (string, bool) {
	switch {
	case len(data) >= 3 && bytes.Equal(data[:3], []byte{0xFF, 0xD8, 0xFF}):
		return "image/jpeg", true
	case len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}):
		return "image/png", true
	case len(data) >= 12 && bytes.Equal(data[:4], []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")):
		return "image/webp", true
	}
	return "", false
}

func (s *Service) Avatar(ctx context.Context, userID uuid.UUID) (store.Avatar, error) {
	return store.GetAvatar(ctx, s.db, userID)
}

func (s *Service) SetAvatar(ctx context.Context, me uuid.UUID, data []byte) (time.Time, error) {
	if len(data) == 0 {
		return time.Time{}, domain.ErrInvalidInput
	}
	if len(data) > MaxAvatarBytes {
		return time.Time{}, domain.ErrAvatarTooLarge
	}
	mime, ok := SniffAvatar(data)
	if !ok {
		return time.Time{}, domain.ErrInvalidInput
	}
	return store.SetAvatar(ctx, s.db, me, mime, data)
}

func (s *Service) DeleteAvatar(ctx context.Context, me uuid.UUID) error {
	return store.DeleteAvatar(ctx, s.db, me)
}
