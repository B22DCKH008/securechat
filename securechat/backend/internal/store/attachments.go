package store

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
)

const attachmentCols = `id, conversation_id, uploader_id, object_key, size_bytes, status, created_seq, created_at, expires_at`

func scanAttachment(row pgx.Row) (domain.Attachment, error) {
	var a domain.Attachment
	err := row.Scan(&a.ID, &a.ConversationID, &a.UploaderID, &a.ObjectKey, &a.SizeBytes, &a.Status, &a.CreatedSeq, &a.CreatedAt, &a.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return a, domain.ErrNotFound
	}
	return a, err
}

// LockUploaderQuota serializes quota checks per uploader until commit. The
// two-key advisory space is separate from the relay's single-key lock. A row
// lock on users would also block unrelated foreign-key checks.
func LockUploaderQuota(ctx context.Context, tx pgx.Tx, userID uuid.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(5005, hashtext($1))`, userID.String())
	return err
}

// UploaderUsage counts bytes of every attachment not yet cleaned up.
func UploaderUsage(ctx context.Context, db DBTX, userID uuid.UUID) (int64, error) {
	var n int64
	err := db.QueryRow(ctx, `SELECT COALESCE(sum(size_bytes), 0)::bigint FROM attachments WHERE uploader_id = $1`, userID).Scan(&n)
	return n, err
}

func InsertAttachment(ctx context.Context, tx pgx.Tx, a domain.Attachment, pendingTTL time.Duration) (domain.Attachment, error) {
	return scanAttachment(tx.QueryRow(ctx, `
		INSERT INTO attachments (id, conversation_id, uploader_id, object_key, size_bytes, created_seq, expires_at)
		SELECT $1, c.id, $3, $4, $5, c.last_seq, now() + $6::interval FROM conversations c WHERE c.id = $2
		RETURNING `+attachmentCols,
		a.ID, a.ConversationID, a.UploaderID, a.ObjectKey, a.SizeBytes, pendingTTL))
}

// LiveAttachment returns an unexpired attachment.
func LiveAttachment(ctx context.Context, db DBTX, id uuid.UUID) (domain.Attachment, error) {
	return scanAttachment(db.QueryRow(ctx, `SELECT `+attachmentCols+` FROM attachments WHERE id = $1 AND expires_at > now()`, id))
}

// MarkAttachmentReady moves pending → ready and starts the retention period.
// Calling it again for a ready row keeps the original expiry.
func MarkAttachmentReady(ctx context.Context, db DBTX, id uuid.UUID, retention time.Duration) (domain.Attachment, error) {
	return scanAttachment(db.QueryRow(ctx, `
		UPDATE attachments SET
			expires_at = CASE WHEN status = 'pending' THEN now() + $2::interval ELSE expires_at END,
			status = 'ready'
		WHERE id = $1 AND expires_at > now() RETURNING `+attachmentCols, id, retention))
}

// LockExpiredAttachments claims a batch; SKIP LOCKED lets instances share work.
func LockExpiredAttachments(ctx context.Context, tx pgx.Tx, limit int) ([]domain.Attachment, error) {
	rows, err := tx.Query(ctx, `SELECT `+attachmentCols+` FROM attachments
		WHERE expires_at <= now() ORDER BY expires_at LIMIT $1 FOR UPDATE SKIP LOCKED`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []domain.Attachment
	for rows.Next() {
		a, err := scanAttachment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func DeleteAttachments(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) error {
	_, err := tx.Exec(ctx, `DELETE FROM attachments WHERE id = ANY($1)`, ids)
	return err
}
