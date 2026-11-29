package httpapi

import (
	"net/http"

	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/users"
)

func (a *api) currentUser(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	p, _ := auth.FromContext(r.Context())
	profile, err := a.Users.Current(r.Context(), p.UserID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		users.Profile
		DeviceID int `json:"deviceId"`
	}{Profile: profile, DeviceID: p.DeviceID})
}

func (a *api) searchUsers(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	limit, err := queryInt(r, "limit", 20)
	if err != nil || limit < 1 || limit > 50 {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	caller, _ := auth.UserID(r.Context())
	result, err := a.Users.Search(r.Context(), caller, r.URL.Query().Get("q"), int(limit))
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
