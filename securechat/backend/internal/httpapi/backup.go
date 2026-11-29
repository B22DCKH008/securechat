package httpapi

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/users"
)

// The key backup is an opaque binary blob encrypted on the client (E2EE): the
// body is raw bytes, the monotonic version travels in a header.
const backupVersionHeader = "X-Backup-Version"

func (a *api) getKeyBackup(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	b, err := a.Users.KeyBackup(r.Context(), uid)
	if errors.Is(err, domain.ErrNotFound) {
		// "No backup yet" is a normal answer, not an error: 204 keeps browser consoles clean.
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set(backupVersionHeader, strconv.FormatInt(b.Version, 10))
	w.Header().Set("Last-Modified", b.UpdatedAt.UTC().Format(http.TimeFormat))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(b.Data)
}

func (a *api) putKeyBackup(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	version, err := strconv.ParseInt(r.Header.Get(backupVersionHeader), 10, 64)
	if err != nil || version <= 0 {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, users.MaxKeyBackupBytes+1))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, a.Log, domain.ErrBackupTooLarge)
			return
		}
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	at, err := a.Users.PutKeyBackup(r.Context(), uid, version, data)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": version, "updatedAt": at.UTC().Format(time.RFC3339Nano)})
}

func (a *api) deleteKeyBackup(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	if err := a.Users.DeleteKeyBackup(r.Context(), uid); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
