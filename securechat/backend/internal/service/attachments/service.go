// Package attachments authorizes encrypted media transfer.
//
// Contract:
//   - The client encrypts a file with a fresh key, asks for an upload slot with
//     the CIPHERTEXT size, uploads directly to object storage and completes it.
//   - The file key, name, type and hash go inside the E2EE message, which uses
//     the normal send path (no change to outbox, Kafka or WebSocket).
//   - The server cannot know which message references a blob, so access is
//     decided from the attachment row: current member of the conversation and
//     joined_seq <= created_seq. If a send fails with membership_changed the
//     client uploads again so newly added members can read it.
package attachments

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/metrics"
	"github.com/securechat/backend/internal/platform/objectstore"
	"github.com/securechat/backend/internal/platform/postgres"
	"github.com/securechat/backend/internal/store"
)

// ObjectStore is the part of the blob store this service needs.
type ObjectStore interface {
	PresignUpload(ctx context.Context, key string, size int64, ttl time.Duration) (string, map[string]string, error)
	PresignDownload(ctx context.Context, key string, ttl time.Duration) (string, error)
	Size(ctx context.Context, key string) (int64, error)
	Delete(ctx context.Context, key string) error
}

type Limits struct {
	MaxBytes       int64         // ciphertext bytes per file
	UserQuotaBytes int64         // total retained bytes per uploader
	URLTTL         time.Duration // signed upload/download lifetime
	PendingTTL     time.Duration // unfinished uploads are removed after this
	Retention      time.Duration // ready files are removed after this
}

const cleanupBatch = 50

type Service struct {
	pool    *pgxpool.Pool
	objects ObjectStore
	limits  Limits
}

func New(pool *pgxpool.Pool, objects ObjectStore, limits Limits) *Service {
	return &Service{pool: pool, objects: objects, limits: limits}
}

type Upload struct {
	AttachmentID uuid.UUID         `json:"attachmentId"`
	UploadURL    string            `json:"uploadUrl"`
	UploadFields map[string]string `json:"uploadFields"`
	URLExpiresAt time.Time         `json:"urlExpiresAt"`
}

type Download struct {
	AttachmentID uuid.UUID `json:"attachmentId"`
	SizeBytes    int64     `json:"sizeBytes"`
	DownloadURL  string    `json:"downloadUrl"`
	URLExpiresAt time.Time `json:"urlExpiresAt"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

type Status struct {
	AttachmentID uuid.UUID `json:"attachmentId"`
	Status       string    `json:"status"`
	SizeBytes    int64     `json:"sizeBytes"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

// Create reserves quota and returns a signed upload bound to the exact size.
func (s *Service) Create(ctx context.Context, userID, convID uuid.UUID, size int64) (Upload, error) {
	if size <= 0 {
		return Upload{}, domain.ErrInvalidInput
	}
	if size > s.limits.MaxBytes {
		return Upload{}, domain.ErrAttachmentTooLarge
	}
	id := uuid.New()
	a := domain.Attachment{ID: id, ConversationID: convID, UploaderID: userID, SizeBytes: size,
		// Server-generated key: no client file name ever reaches the store.
		ObjectKey: "attachments/" + id.String()}
	expires := time.Now().UTC().Add(s.limits.URLTTL)
	var up Upload
	err := postgres.WithTx(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := store.LockMemberShare(ctx, tx, convID, userID); err != nil {
			return err
		}
		if err := store.LockUploaderQuota(ctx, tx, userID); err != nil {
			return err
		}
		used, err := store.UploaderUsage(ctx, tx, userID)
		if err != nil {
			return err
		}
		if used+size > s.limits.UserQuotaBytes {
			return domain.ErrQuotaExceeded
		}
		if _, err := store.InsertAttachment(ctx, tx, a, s.limits.PendingTTL); err != nil {
			return err
		}
		// Signing is local; a failure rolls the reservation back.
		url, fields, err := s.objects.PresignUpload(ctx, a.ObjectKey, size, s.limits.URLTTL)
		if err != nil {
			return fmt.Errorf("%w: sign upload: %v", domain.ErrStorageUnavailable, err)
		}
		up = Upload{AttachmentID: id, UploadURL: url, UploadFields: fields, URLExpiresAt: expires}
		return nil
	})
	if err == nil {
		metrics.Attachments.WithLabelValues("created").Inc()
	}
	return up, err
}

// visible loads a live attachment the caller may access. Everything else is
// ErrNotFound so outsiders cannot probe which IDs exist.
func (s *Service) visible(ctx context.Context, userID, id uuid.UUID) (domain.Attachment, error) {
	a, err := store.LiveAttachment(ctx, s.pool, id)
	if err != nil {
		return a, err
	}
	m, err := store.Membership(ctx, s.pool, a.ConversationID, userID)
	if errors.Is(err, domain.ErrNotMember) {
		return a, domain.ErrNotFound
	}
	if err != nil {
		return a, err
	}
	if a.UploaderID != userID && m.JoinedSeq > a.CreatedSeq {
		return a, domain.ErrNotFound
	}
	return a, nil
}

// Complete verifies the stored size and marks the upload readable. Idempotent.
func (s *Service) Complete(ctx context.Context, userID, id uuid.UUID) (Status, error) {
	a, err := s.visible(ctx, userID, id)
	if err != nil {
		return Status{}, err
	}
	if a.UploaderID != userID {
		return Status{}, domain.ErrNotFound
	}
	if a.Status != domain.AttachmentReady {
		size, err := s.objects.Size(ctx, a.ObjectKey)
		if errors.Is(err, objectstore.ErrObjectNotFound) {
			return Status{}, domain.ErrUploadIncomplete
		}
		if err != nil {
			return Status{}, fmt.Errorf("%w: stat: %v", domain.ErrStorageUnavailable, err)
		}
		// The signed policy already enforces this; verify in case a store ignores it.
		// The row stays pending and is removed when it expires.
		if size != a.SizeBytes {
			return Status{}, domain.ErrUploadIncomplete
		}
		if a, err = store.MarkAttachmentReady(ctx, s.pool, id, s.limits.Retention); err != nil {
			return Status{}, err
		}
		metrics.Attachments.WithLabelValues("completed").Inc()
	}
	return Status{AttachmentID: a.ID, Status: a.Status, SizeBytes: a.SizeBytes, ExpiresAt: a.ExpiresAt}, nil
}

// DownloadURL returns a short-lived signed GET. A URL already issued stays valid
// until it expires, even if the member is removed afterwards.
func (s *Service) DownloadURL(ctx context.Context, userID, id uuid.UUID) (Download, error) {
	a, err := s.visible(ctx, userID, id)
	if err != nil {
		return Download{}, err
	}
	if a.Status != domain.AttachmentReady {
		return Download{}, domain.ErrNotFound
	}
	expires := time.Now().UTC().Add(s.limits.URLTTL)
	url, err := s.objects.PresignDownload(ctx, a.ObjectKey, s.limits.URLTTL)
	if err != nil {
		return Download{}, fmt.Errorf("%w: sign download: %v", domain.ErrStorageUnavailable, err)
	}
	return Download{AttachmentID: a.ID, SizeBytes: a.SizeBytes, DownloadURL: url, URLExpiresAt: expires, ExpiresAt: a.ExpiresAt}, nil
}

// CleanupExpired removes one batch of expired blobs and rows. A row is deleted
// only after its object deletion succeeded, so failures are retried later.
func (s *Service) CleanupExpired(ctx context.Context) (int, error) {
	var removed int
	var firstFailure error
	err := postgres.WithTx(ctx, s.pool, func(tx pgx.Tx) error {
		expired, err := store.LockExpiredAttachments(ctx, tx, cleanupBatch)
		if err != nil {
			return err
		}
		done := make([]uuid.UUID, 0, len(expired))
		for _, a := range expired {
			op, cancel := context.WithTimeout(ctx, 5*time.Second)
			err := s.objects.Delete(op, a.ObjectKey)
			cancel()
			if err != nil {
				firstFailure = fmt.Errorf("%w: delete: %v", domain.ErrStorageUnavailable, err)
				break // the store is probably down; try again next round
			}
			done = append(done, a.ID)
		}
		if len(done) == 0 {
			return nil
		}
		removed = len(done)
		return store.DeleteAttachments(ctx, tx, done)
	})
	if err != nil {
		return 0, err
	}
	metrics.Attachments.WithLabelValues("removed").Add(float64(removed))
	return removed, firstFailure
}

// RunCleanup removes expired attachments until the context ends.
func (s *Service) RunCleanup(ctx context.Context, interval time.Duration, log *slog.Logger) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		for {
			n, err := s.CleanupExpired(ctx)
			if err != nil && ctx.Err() == nil {
				log.Warn("attachment cleanup failed", "err", err)
			}
			if err != nil || n < cleanupBatch {
				break
			}
		}
	}
}
