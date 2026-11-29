package store

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
)

// UpsertUser returns the user with this username, creating it if needed.
// Used only by explicitly enabled DEV login; normal auth uses auth.Service.
func UpsertUser(ctx context.Context, db DBTX, username string) (domain.User, error) {
	var u domain.User
	err := db.QueryRow(ctx, `
		INSERT INTO users (username) VALUES ($1)
		ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username
		RETURNING id, username, created_at`, username).
		Scan(&u.ID, &u.Username, &u.CreatedAt)
	return u, err
}

func UserExists(ctx context.Context, db DBTX, id uuid.UUID) (bool, error) {
	var ok bool
	err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1)`, id).Scan(&ok)
	return ok, err
}

func GetUser(ctx context.Context, db DBTX, id uuid.UUID) (domain.User, error) {
	var u domain.User
	err := db.QueryRow(ctx, `SELECT id, username, created_at FROM users WHERE id = $1`, id).
		Scan(&u.ID, &u.Username, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, domain.ErrNotFound
	}
	return u, err
}

// UserSummaries preserves the caller's ID order in a single bounded query.
func UserSummaries(ctx context.Context, db DBTX, ids []uuid.UUID) ([]domain.UserSummary, error) {
	rows, err := db.Query(ctx, `SELECT id, username FROM users WHERE id = ANY($1::uuid[])
		ORDER BY array_position($1::uuid[], id)`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.UserSummary, 0, len(ids))
	for rows.Next() {
		var u domain.UserSummary
		if err := rows.Scan(&u.UserID, &u.Username); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// SearchUsers uses a literal, case-insensitive prefix, not user-supplied LIKE
// wildcards. The functional pattern index supports this bounded directory query.
func SearchUsers(ctx context.Context, db DBTX, caller uuid.UUID, prefix string, limit int) ([]domain.UserSummary, error) {
	pattern := strings.ReplaceAll(strings.ToLower(prefix), "_", "!_") + "%"
	rows, err := db.Query(ctx, `SELECT id, username FROM users
		WHERE id <> $1 AND lower(username) LIKE $2 ESCAPE '!'
		ORDER BY lower(username) COLLATE "C", username COLLATE "C" LIMIT $3`, caller, pattern, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]domain.UserSummary, 0, limit)
	for rows.Next() {
		var u domain.UserSummary
		if err := rows.Scan(&u.UserID, &u.Username); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// UserByUsername preserves the exact, case-sensitive frontend lookup contract.
func UserByUsername(ctx context.Context, db DBTX, username string) (domain.User, error) {
	var u domain.User
	err := db.QueryRow(ctx, `SELECT id, username, created_at FROM users WHERE username = $1`, username).
		Scan(&u.ID, &u.Username, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, domain.ErrNotFound
	}
	return u, err
}
