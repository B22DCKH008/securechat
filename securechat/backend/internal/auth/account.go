package auth

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/securechat/backend/internal/domain"
	"golang.org/x/crypto/bcrypt"
)

// ErrWrongPassword is a wrong current password on an authenticated request.
// It is not ErrUnauthorized: clients treat 401 as an expired session.
var ErrWrongPassword = errors.New("wrong current password")

// Recovery code policy: 6 digits; every recoveryLockStep wrong tries lock the
// code for longer; recoveryMaxFailures wrong tries disable it.
const (
	recoveryDigits      = 6
	recoveryLockStep    = 5
	recoveryMaxFailures = 20
)

// recoveryLock is the lock after the given total number of failures (0 = none).
func recoveryLock(failures int) time.Duration {
	if failures == 0 || failures%recoveryLockStep != 0 {
		return 0
	}
	switch failures / recoveryLockStep {
	case 1:
		return 15 * time.Minute
	case 2:
		return time.Hour
	default:
		return 24 * time.Hour
	}
}

// RecoveryError explains a refused recovery so the client can tell the user.
type RecoveryError struct {
	Reason             string        // wrong_recovery_code | recovery_locked | recovery_disabled
	AttemptsBeforeLock int           // wrong_recovery_code only
	RetryAfter         time.Duration // recovery_locked only
}

func (e *RecoveryError) Error() string { return e.Reason }

type PasswordChange struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

type RecoveryRequest struct {
	Username     string `json:"username"`
	RecoveryCode string `json:"recoveryCode"`
	NewPassword  string `json:"newPassword"`
}

type RecoveryCode struct {
	RecoveryCode string `json:"recoveryCode"`
}

func preparedRecovery(code string) []byte { return []byte("securechat-recovery-v1:" + code) }

// newRecoveryCode returns a uniform 6-digit code and its bcrypt hash.
func (s *Service) newRecoveryCode(ctx context.Context) (string, string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", "", err
	}
	code := fmt.Sprintf("%06d", n.Int64())
	var hash []byte
	err = s.passwordWork(ctx, func() error {
		var e error
		hash, e = bcrypt.GenerateFromPassword(preparedRecovery(code), 12)
		return e
	})
	return code, string(hash), err
}

// normalizeRecoveryCode accepts spaces and dashes between the digits.
func normalizeRecoveryCode(code string) (string, bool) {
	if len(code) > 32 {
		return "", false
	}
	code = strings.NewReplacer(" ", "", "-", "").Replace(code)
	if len(code) != recoveryDigits {
		return "", false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return "", false
		}
	}
	return code, true
}

// revokeUserSessions revokes every session family of the user except keep.
// Each family's advisory lock is taken (sorted) so a concurrent refresh cannot
// mint a session that survives the revocation.
func revokeUserSessions(ctx context.Context, tx pgx.Tx, uid, keep uuid.UUID) error {
	rows, err := tx.Query(ctx, `SELECT DISTINCT family_id FROM auth_sessions
		WHERE user_id=$1 AND family_id<>$2 AND revoked_at IS NULL`, uid, keep)
	if err != nil {
		return err
	}
	families, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return err
	}
	sort.Slice(families, func(i, j int) bool { return families[i].String() < families[j].String() })
	for _, f := range families {
		if err = lockFamily(ctx, tx, f); err != nil {
			return err
		}
		if err = revokeFamily(ctx, tx, f); err != nil {
			return err
		}
	}
	return nil
}

// checkPassword verifies the caller's current password and returns the stored
// hash, for a compare-and-swap update.
func (s *Service) checkPassword(ctx context.Context, uid uuid.UUID, password string) (string, error) {
	var hash *string
	err := s.pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1`, uid).Scan(&hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUnauthorized
	}
	if err != nil {
		return "", err
	}
	if hash == nil { // passwordless dev account
		return "", ErrUnauthorized
	}
	if !validPassword(password) {
		return "", ErrWrongPassword
	}
	err = s.passwordWork(ctx, func() error { return bcrypt.CompareHashAndPassword([]byte(*hash), preparedPassword(password)) })
	if errors.Is(err, domain.ErrRateLimited) {
		return "", err
	}
	if err != nil {
		return "", ErrWrongPassword
	}
	return *hash, nil
}

func (s *Service) currentFamily(ctx context.Context, tx pgx.Tx, p Principal) (uuid.UUID, error) {
	var family uuid.UUID
	err := tx.QueryRow(ctx, `SELECT family_id FROM auth_sessions WHERE id=$1 AND user_id=$2 AND device_id=$3`,
		p.SessionID, p.UserID, p.DeviceID).Scan(&family)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrUnauthorized
	}
	return family, err
}

// ChangePassword sets a new password and signs out every other session.
// The caller's own session stays valid.
func (s *Service) ChangePassword(ctx context.Context, p Principal, in PasswordChange) error {
	if p.SessionID == uuid.Nil {
		return ErrUnauthorized
	}
	if !validPassword(in.NewPassword) {
		return domain.ErrInvalidInput
	}
	old, err := s.checkPassword(ctx, p.UserID, in.CurrentPassword)
	if err != nil {
		return err
	}
	var hash []byte
	if err = s.passwordWork(ctx, func() error { var e error; hash, e = hashPassword(in.NewPassword); return e }); err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	family, err := s.currentFamily(ctx, tx, p)
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash=$3`, string(hash), p.UserID, old)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 { // changed concurrently
		return ErrWrongPassword
	}
	if err = revokeUserSessions(ctx, tx, p.UserID, family); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// NewRecoveryCode replaces the recovery code after re-checking the password
// and clears any failures or lock.
func (s *Service) NewRecoveryCode(ctx context.Context, p Principal, currentPassword string) (RecoveryCode, error) {
	if p.SessionID == uuid.Nil {
		return RecoveryCode{}, ErrUnauthorized
	}
	if _, err := s.checkPassword(ctx, p.UserID, currentPassword); err != nil {
		return RecoveryCode{}, err
	}
	code, hash, err := s.newRecoveryCode(ctx)
	if err != nil {
		return RecoveryCode{}, err
	}
	if _, err = s.pool.Exec(ctx, `UPDATE users SET recovery_hash=$1, recovery_failures=0, recovery_locked_until=NULL
		WHERE id=$2`, hash, p.UserID); err != nil {
		return RecoveryCode{}, err
	}
	return RecoveryCode{RecoveryCode: code}, nil
}

// Recover resets a forgotten password with the one-time recovery code. The
// user row stays locked for the whole attempt, so parallel guesses are
// counted one by one. On success the code rotates and every session is
// revoked; the client then logs in.
func (s *Service) Recover(ctx context.Context, in RecoveryRequest) (RecoveryCode, error) {
	if !validPassword(in.NewPassword) {
		return RecoveryCode{}, domain.ErrInvalidInput
	}
	code, okCode := normalizeRecoveryCode(in.RecoveryCode)
	wrong := &RecoveryError{Reason: "wrong_recovery_code", AttemptsBeforeLock: recoveryLockStep}
	if !okCode || !domain.ValidUsername(in.Username) {
		return RecoveryCode{}, wrong // malformed input reveals nothing and is not counted
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return RecoveryCode{}, err
	}
	defer tx.Rollback(context.Background())
	var uid uuid.UUID
	var stored *string
	var failures, lockedSecs int
	err = tx.QueryRow(ctx, `SELECT id, recovery_hash, recovery_failures,
		GREATEST(0, CEIL(EXTRACT(EPOCH FROM (recovery_locked_until - now()))))::int
		FROM users WHERE username=$1 FOR UPDATE`, in.Username).Scan(&uid, &stored, &failures, &lockedSecs)
	if errors.Is(err, pgx.ErrNoRows) {
		// Same bcrypt work as a real attempt.
		_ = s.passwordWork(ctx, func() error { return bcrypt.CompareHashAndPassword(s.dummyHash, preparedRecovery(code)) })
		return RecoveryCode{}, wrong
	}
	if err != nil {
		return RecoveryCode{}, err
	}
	if stored == nil {
		return RecoveryCode{}, &RecoveryError{Reason: "recovery_disabled"}
	}
	if lockedSecs > 0 {
		return RecoveryCode{}, &RecoveryError{Reason: "recovery_locked", RetryAfter: time.Duration(lockedSecs) * time.Second}
	}
	err = s.passwordWork(ctx, func() error { return bcrypt.CompareHashAndPassword([]byte(*stored), preparedRecovery(code)) })
	if errors.Is(err, domain.ErrRateLimited) {
		return RecoveryCode{}, err
	}
	if err != nil {
		failures++
		lock := recoveryLock(failures)
		var refusal *RecoveryError
		switch {
		case failures >= recoveryMaxFailures:
			_, err = tx.Exec(ctx, `UPDATE users SET recovery_hash=NULL, recovery_failures=$2, recovery_locked_until=NULL
				WHERE id=$1`, uid, failures)
			refusal = &RecoveryError{Reason: "recovery_disabled"}
		case lock > 0:
			_, err = tx.Exec(ctx, `UPDATE users SET recovery_failures=$2, recovery_locked_until=now()+make_interval(secs => $3)
				WHERE id=$1`, uid, failures, lock.Seconds())
			refusal = &RecoveryError{Reason: "recovery_locked", RetryAfter: lock}
		default:
			_, err = tx.Exec(ctx, `UPDATE users SET recovery_failures=$2 WHERE id=$1`, uid, failures)
			refusal = &RecoveryError{Reason: "wrong_recovery_code", AttemptsBeforeLock: recoveryLockStep - failures%recoveryLockStep}
		}
		if err != nil {
			return RecoveryCode{}, err
		}
		if err = tx.Commit(ctx); err != nil {
			return RecoveryCode{}, err
		}
		return RecoveryCode{}, refusal
	}
	var hash []byte
	if err = s.passwordWork(ctx, func() error { var e error; hash, e = hashPassword(in.NewPassword); return e }); err != nil {
		return RecoveryCode{}, err
	}
	next, nextHash, err := s.newRecoveryCode(ctx)
	if err != nil {
		return RecoveryCode{}, err
	}
	if _, err = tx.Exec(ctx, `UPDATE users SET password_hash=$1, recovery_hash=$2, recovery_failures=0, recovery_locked_until=NULL
		WHERE id=$3`, string(hash), nextHash, uid); err != nil {
		return RecoveryCode{}, err
	}
	if err = revokeUserSessions(ctx, tx, uid, uuid.Nil); err != nil {
		return RecoveryCode{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return RecoveryCode{}, err
	}
	return RecoveryCode{RecoveryCode: next}, nil
}
