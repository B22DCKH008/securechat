// Package keys serves Signal Protocol PUBLIC pre-key bundles (SC1, SC2).
// The server never generates, sees or stores private keys; it is a directory only.
package keys

import (
	"bytes"
	"context"
	"math"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/platform/postgres"
	"github.com/securechat/backend/internal/store"
)

type Service struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

type UploadRequest struct {
	DeviceID              int                    `json:"deviceId"`
	RegistrationID        int                    `json:"registrationId"`
	IdentityKey           []byte                 `json:"identityKey"`
	SignedPreKeyID        int                    `json:"signedPreKeyId"`
	SignedPreKey          []byte                 `json:"signedPreKey"`
	SignedPreKeySignature []byte                 `json:"signedPreKeySignature"`
	OneTimePreKeys        []domain.OneTimePreKey `json:"oneTimePreKeys"`
}

// Upper bounds on opaque public material. Real Curve25519 keys are 33 bytes and
// signatures 64; the margin keeps the directory independent of one library.
const (
	maxPublicKeyBytes   = 64
	maxSignatureBytes   = 128
	MaxOneTimePerUpload = 100
)

func validKey(b []byte, max int) bool { return len(b) > 0 && len(b) <= max }

func (r UploadRequest) valid() bool {
	if r.DeviceID <= 0 || r.RegistrationID < 0 || r.SignedPreKeyID < 0 || len(r.OneTimePreKeys) > MaxOneTimePerUpload ||
		!validKey(r.IdentityKey, maxPublicKeyBytes) || !validKey(r.SignedPreKey, maxPublicKeyBytes) ||
		!validKey(r.SignedPreKeySignature, maxSignatureBytes) {
		return false
	}
	seen := make(map[int]bool, len(r.OneTimePreKeys))
	for _, k := range r.OneTimePreKeys {
		if k.KeyID < 0 || k.KeyID > math.MaxInt32 || seen[k.KeyID] || !validKey(k.PublicKey, maxPublicKeyBytes) {
			return false
		}
		seen[k.KeyID] = true
	}
	return true
}

func (s *Service) Upload(ctx context.Context, userID uuid.UUID, req UploadRequest) error {
	if !req.valid() {
		return domain.ErrInvalidInput
	}
	// NOTE: signature verification of the signed pre-key is done by the CLIENT
	// library when building a session; the server stores bytes as-is.
	return postgres.WithTx(ctx, s.pool, func(tx pgx.Tx) error {
		if err := store.LockDeviceKeys(ctx, tx, userID, req.DeviceID); err != nil {
			return err
		}
		previous, err := store.StoredIdentityKey(ctx, tx, userID, req.DeviceID)
		if err != nil {
			return err
		}
		// One-time pre-keys belong to one installation. After an identity change
		// their private halves are gone: serving one would make the first message
		// undecryptable, and old IDs would also block the new upload.
		if !bytes.Equal(previous, req.IdentityKey) {
			if err := store.DeleteOneTimePreKeys(ctx, tx, userID, req.DeviceID); err != nil {
				return err
			}
		}
		if err := store.UpsertPreKeyBundle(ctx, tx, domain.PreKeyBundle{
			UserID: userID, DeviceID: req.DeviceID, RegistrationID: req.RegistrationID,
			IdentityKey: req.IdentityKey, SignedPreKeyID: req.SignedPreKeyID,
			SignedPreKey: req.SignedPreKey, SignedPreKeySignature: req.SignedPreKeySignature,
		}); err != nil {
			return err
		}
		return store.AddOneTimePreKeys(ctx, tx, userID, req.DeviceID, req.OneTimePreKeys)
	})
}

// Status describes a device's published keys without consuming any.
type Status struct {
	DeviceID       int    `json:"deviceId"`
	IdentityKey    []byte `json:"identityKey"` // null when nothing is published
	OneTimePreKeys int    `json:"oneTimePreKeys"`
}

// Status lets an owner decide when to replenish one-time pre-keys.
func (s *Service) Status(ctx context.Context, userID uuid.UUID, deviceID int) (Status, error) {
	identity, n, err := store.KeyStatus(ctx, s.pool, userID, deviceID)
	return Status{DeviceID: deviceID, IdentityKey: identity, OneTimePreKeys: n}, err
}

// Identity returns only the public identity key, so a sender with an existing
// session can notice a reinstall without consuming a one-time pre-key.
func (s *Service) Identity(ctx context.Context, peerID uuid.UUID, deviceID int) ([]byte, error) {
	identity, _, err := store.KeyStatus(ctx, s.pool, peerID, deviceID)
	if err == nil && identity == nil {
		err = domain.ErrNoPreKeyBundle
	}
	return identity, err
}

// Claim returns a peer's bundle and consumes one one-time pre-key.
func (s *Service) Claim(ctx context.Context, peerID uuid.UUID, deviceID int) (domain.PreKeyBundle, error) {
	var b domain.PreKeyBundle
	err := postgres.WithTx(ctx, s.pool, func(tx pgx.Tx) error {
		var err error
		b, err = store.ClaimPreKeyBundle(ctx, tx, peerID, deviceID)
		return err
	})
	return b, err
}

// TODO(BE2, SC4): list devices of a user for multi-device fan-out.
