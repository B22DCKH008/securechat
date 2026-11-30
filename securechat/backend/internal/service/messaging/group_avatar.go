package messaging

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/platform/postgres"
	"github.com/securechat/backend/internal/service/users"
	"github.com/securechat/backend/internal/store"
)

// GroupAvatar returns the group's picture to a member (ErrNotFound when it has none).
func (s *Service) GroupAvatar(ctx context.Context, userID, convID uuid.UUID) (store.Avatar, error) {
	if err := s.requireMember(ctx, convID, userID); err != nil {
		return store.Avatar{}, err
	}
	return store.GetGroupAvatar(ctx, s.pool, convID)
}

// SetGroupAvatar sets the picture (owner only) and tells the members with an
// avatar_changed system message so their clients refetch it.
func (s *Service) SetGroupAvatar(ctx context.Context, actor, convID uuid.UUID, data []byte) error {
	if len(data) == 0 {
		return domain.ErrInvalidInput
	}
	if len(data) > users.MaxAvatarBytes {
		return domain.ErrAvatarTooLarge
	}
	mime, ok := users.SniffAvatar(data)
	if !ok {
		return domain.ErrInvalidInput
	}
	return s.changeGroupAvatar(ctx, actor, convID, func(tx pgx.Tx) (bool, error) {
		return true, store.SetGroupAvatar(ctx, tx, convID, mime, data)
	})
}

// DeleteGroupAvatar removes the picture (owner only); no-op when there is none.
func (s *Service) DeleteGroupAvatar(ctx context.Context, actor, convID uuid.UUID) error {
	return s.changeGroupAvatar(ctx, actor, convID, func(tx pgx.Tx) (bool, error) {
		return store.DeleteGroupAvatar(ctx, tx, convID)
	})
}

func (s *Service) changeGroupAvatar(ctx context.Context, actor, convID uuid.UUID, change func(pgx.Tx) (bool, error)) error {
	err := postgres.WithTx(ctx, s.pool, func(tx pgx.Tx) error {
		me, err := store.LockMemberShare(ctx, tx, convID, actor)
		if err != nil {
			return err
		}
		if me.Role != domain.RoleOwner {
			return domain.ErrNotMember
		}
		seq, kind, err := store.NextSeqForKind(ctx, tx, convID)
		if err != nil {
			return err
		}
		if kind != domain.KindGroup {
			return domain.ErrInvalidInput
		}
		changed, err := change(tx)
		if err != nil {
			return err
		}
		if !changed {
			return errNothingToDo
		}
		members, err := store.Members(ctx, tx, convID)
		if err != nil {
			return err
		}
		return s.appendSystem(ctx, tx, convID, seq, actor, domain.SystemEvent{
			Type: domain.SystemAvatarChanged, ActorID: actor,
		}, without(members, actor))
	})
	if err == errNothingToDo {
		return nil
	}
	return err
}
