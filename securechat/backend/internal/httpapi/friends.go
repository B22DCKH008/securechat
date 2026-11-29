package httpapi

import (
	"net/http"

	"github.com/securechat/backend/internal/auth"
)

func (a *api) listFriends(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	f, err := a.Users.Friends(r.Context(), uid)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, f)
}

func (a *api) requestFriend(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	other, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	status, err := a.Users.RequestFriend(r.Context(), uid, other)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": status})
}

func (a *api) acceptFriend(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	other, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Users.AcceptFriend(r.Context(), uid, other); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) removeFriend(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	other, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Users.RemoveFriend(r.Context(), uid, other); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) listNicknames(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	n, err := a.Users.Nicknames(r.Context(), uid)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"nicknames": n})
}

func (a *api) setNickname(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	target, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		Nickname string `json:"nickname"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Users.SetNickname(r.Context(), uid, target, req.Nickname); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
