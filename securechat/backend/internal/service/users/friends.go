package users

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/store"
)

// MaxNickname matches the client limit and the table CHECK.
const MaxNickname = 40

type FriendEntry struct {
	UserID   uuid.UUID `json:"userId"`
	Username string    `json:"username"`
	Since    time.Time `json:"since"`
}

// Friends splits the caller's relationships: accepted friends, requests the
// caller received (incoming) and requests the caller sent (outgoing).
type Friends struct {
	Friends  []FriendEntry `json:"friends"`
	Incoming []FriendEntry `json:"incoming"`
	Outgoing []FriendEntry `json:"outgoing"`
}

func (s *Service) Friends(ctx context.Context, me uuid.UUID) (Friends, error) {
	rows, err := store.ListFriendships(ctx, s.db, me)
	if err != nil {
		return Friends{}, err
	}
	out := Friends{Friends: []FriendEntry{}, Incoming: []FriendEntry{}, Outgoing: []FriendEntry{}}
	for _, f := range rows {
		e := FriendEntry{UserID: f.Peer.UserID, Username: f.Peer.Username, Since: f.CreatedAt}
		switch {
		case f.Status == "accepted":
			if f.AcceptedAt != nil {
				e.Since = *f.AcceptedAt
			}
			out.Friends = append(out.Friends, e)
		case f.RequestedBy == me:
			out.Outgoing = append(out.Outgoing, e)
		default:
			out.Incoming = append(out.Incoming, e)
		}
	}
	return out, nil
}

func (s *Service) otherUser(ctx context.Context, me, other uuid.UUID) error {
	if other == me || other == uuid.Nil {
		return domain.ErrInvalidInput
	}
	ok, err := store.UserExists(ctx, s.db, other)
	if err != nil {
		return err
	}
	if !ok {
		return domain.ErrNotFound
	}
	return nil
}

// RequestFriend returns "pending", or "accepted" when the other user had already asked.
func (s *Service) RequestFriend(ctx context.Context, me, other uuid.UUID) (string, error) {
	if err := s.otherUser(ctx, me, other); err != nil {
		return "", err
	}
	return store.RequestFriend(ctx, s.db, me, other)
}

func (s *Service) AcceptFriend(ctx context.Context, me, other uuid.UUID) error {
	if other == me {
		return domain.ErrInvalidInput
	}
	return store.AcceptFriend(ctx, s.db, me, other)
}

func (s *Service) RemoveFriend(ctx context.Context, me, other uuid.UUID) error {
	if other == me {
		return domain.ErrInvalidInput
	}
	return store.RemoveFriendship(ctx, s.db, me, other)
}

func (s *Service) Nicknames(ctx context.Context, me uuid.UUID) (map[string]string, error) {
	return store.ListNicknames(ctx, s.db, me)
}

// SetNickname collapses whitespace; an empty name removes it.
func (s *Service) SetNickname(ctx context.Context, me, target uuid.UUID, nickname string) error {
	if err := s.otherUser(ctx, me, target); err != nil {
		return err
	}
	name := strings.Join(strings.Fields(nickname), " ")
	if utf8.RuneCountInString(name) > MaxNickname ||
		strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		return domain.ErrInvalidInput
	}
	return store.SetNickname(ctx, s.db, me, target, name)
}
