package httpapi

import (
	"net/http"

	"github.com/securechat/backend/internal/auth"
)

// Group join approval (BE2 groups): any member may add people; in a "manual"
// group a non-owner's add waits for the owner. See messaging.AddOrRequestMembers.

// listJoinRequests: GET /v1/conversations/{id}/join-requests (any member).
func (a *api) listJoinRequests(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	reqs, err := a.Messaging.ListJoinRequests(r.Context(), uid, convID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": reqs})
}

// approveJoinRequest: POST /v1/conversations/{id}/join-requests/{userId}/approve (owner).
func (a *api) approveJoinRequest(w http.ResponseWriter, r *http.Request) {
	a.decideJoinRequest(w, r, true)
}

// declineJoinRequest: DELETE /v1/conversations/{id}/join-requests/{userId} (owner).
func (a *api) declineJoinRequest(w http.ResponseWriter, r *http.Request) {
	a.decideJoinRequest(w, r, false)
}

func (a *api) decideJoinRequest(w http.ResponseWriter, r *http.Request, approve bool) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	target, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Messaging.DecideJoinRequest(r.Context(), uid, convID, target, approve); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// setJoinApproval: PUT /v1/conversations/{id}/join-approval {"joinApproval":"auto"|"manual"} (owner).
func (a *api) setJoinApproval(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		JoinApproval string `json:"joinApproval"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Messaging.SetJoinApproval(r.Context(), uid, convID, req.JoinApproval); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
