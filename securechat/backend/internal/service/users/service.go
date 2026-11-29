// Package users provides authenticated account metadata and username discovery.
package users

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/store"
)

type Service struct{ db store.DBTX }

func New(db store.DBTX) *Service { return &Service{db: db} }

type Profile struct {
	domain.UserSummary
	CreatedAt time.Time `json:"createdAt"`
}

type SearchResult struct {
	Users   []domain.UserSummary `json:"users"`
	HasMore bool                 `json:"hasMore"`
}

func (s *Service) Current(ctx context.Context, caller uuid.UUID) (Profile, error) {
	u, err := store.GetUser(ctx, s.db, caller)
	return Profile{UserSummary: domain.UserSummary{UserID: u.ID, Username: u.Username}, CreatedAt: u.CreatedAt}, err
}

// Search matches usernames CONTAINING the keyword (case-insensitive, literal:
// no wildcards), names starting with it first. There is no unfiltered listing:
// at least one character and at most 50 results keep autocomplete bounded; when
// there are more matches the client should refine the keyword.
// Username uniqueness remains case-sensitive; discovery is case-insensitive.
func (s *Service) Search(ctx context.Context, caller uuid.UUID, query string, limit int) (SearchResult, error) {
	prefix := strings.TrimPrefix(strings.TrimSpace(query), "@")
	if len(prefix) < 1 || len(prefix) > 32 || limit < 1 || limit > 50 {
		return SearchResult{}, domain.ErrInvalidInput
	}
	for _, c := range prefix {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_') {
			return SearchResult{}, domain.ErrInvalidInput
		}
	}
	matches, err := store.SearchUsers(ctx, s.db, caller, prefix, limit+1)
	if err != nil {
		return SearchResult{}, err
	}
	hasMore := len(matches) > limit
	if hasMore {
		matches = matches[:limit]
	}
	return SearchResult{Users: matches, HasMore: hasMore}, nil
}
