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

// getAvatar serves another user's profile picture (204 when they have none).
// Any signed-in user may read it, like the username.
func (a *api) getAvatar(w http.ResponseWriter, r *http.Request) {
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	av, err := a.Users.Avatar(r.Context(), id)
	if errors.Is(err, domain.ErrNotFound) {
		w.Header().Set("Cache-Control", "private, no-cache")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	etag := `"` + strconv.FormatInt(av.UpdatedAt.UnixNano(), 36) + `"`
	h := w.Header()
	h.Set("ETag", etag)
	h.Set("Cache-Control", "private, no-cache") // revalidate: a new picture shows up at once
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	h.Set("Content-Type", av.Mime)
	h.Set("Content-Length", strconv.Itoa(len(av.Data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(av.Data)
}

func (a *api) putAvatar(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, users.MaxAvatarBytes+1))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, a.Log, domain.ErrAvatarTooLarge)
			return
		}
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	at, err := a.Users.SetAvatar(r.Context(), uid, data)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"updatedAt": at.UTC().Format(time.RFC3339Nano)})
}

func (a *api) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	if err := a.Users.DeleteAvatar(r.Context(), uid); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getGroupAvatar serves a group's picture to its members (204 when it has none).
func (a *api) getGroupAvatar(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	av, err := a.Messaging.GroupAvatar(r.Context(), uid, convID)
	if errors.Is(err, domain.ErrNotFound) {
		w.Header().Set("Cache-Control", "private, no-cache")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	etag := `"` + strconv.FormatInt(av.UpdatedAt.UnixNano(), 36) + `"`
	h := w.Header()
	h.Set("ETag", etag)
	h.Set("Cache-Control", "private, no-cache")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	h.Set("Content-Type", av.Mime)
	h.Set("Content-Length", strconv.Itoa(len(av.Data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(av.Data)
}

func (a *api) putGroupAvatar(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, users.MaxAvatarBytes+1))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, a.Log, domain.ErrAvatarTooLarge)
			return
		}
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	if err := a.Messaging.SetGroupAvatar(r.Context(), uid, convID, data); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) deleteGroupAvatar(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Messaging.DeleteGroupAvatar(r.Context(), uid, convID); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
