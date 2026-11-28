package httpapi

import (
	"net/http"

	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
)

// Attachment handlers answer 503 attachments_disabled when no object store is
// configured, so clients can hide the feature with a clear reason.

func (a *api) createAttachment(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	if a.Attachments == nil {
		writeError(w, a.Log, domain.ErrAttachmentsDisabled)
		return
	}
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		SizeBytes int64 `json:"sizeBytes"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	up, err := a.Attachments.Create(r.Context(), uid, convID, req.SizeBytes)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, up)
}

func (a *api) completeAttachment(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	if a.Attachments == nil {
		writeError(w, a.Log, domain.ErrAttachmentsDisabled)
		return
	}
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	status, err := a.Attachments.Complete(r.Context(), uid, id)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, status)
}

func (a *api) downloadAttachment(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	if a.Attachments == nil {
		writeError(w, a.Log, domain.ErrAttachmentsDisabled)
		return
	}
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	d, err := a.Attachments.DownloadURL(r.Context(), uid, id)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, d)
}
