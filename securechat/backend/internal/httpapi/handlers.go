package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/auth"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/keys"
)

// ---- auth (DEV ONLY) ----

func (a *api) devLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
	}
	if err := decodeJSON(r, &req); err != nil || len(req.Username) < 2 || len(req.Username) > 32 {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	uid, err := a.DevLogin(r.Context(), req.Username)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	tok, exp, err := a.Auth.Issue(uid)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"userId": uid, "accessToken": tok, "expiresAt": exp})
}

// ---- conversations ----

func (a *api) listConversations(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convs, err := a.Messaging.ListConversations(r.Context(), uid)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"conversations": convs})
}

func (a *api) lookupUser(w http.ResponseWriter, r *http.Request) {
	u, err := a.Messaging.LookupUser(r.Context(), r.URL.Query().Get("username"))
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"userId": u.ID, "username": u.Username})
}

func (a *api) createConversation(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	var req struct {
		PeerUserID uuid.UUID `json:"peerUserId"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	c, err := a.Messaging.CreateDirect(r.Context(), uid, req.PeerUserID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

// ---- groups (pairwise fan-out, RS31/RS34) ----

func (a *api) createGroup(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	var req struct {
		Title         string      `json:"title"`
		MemberUserIDs []uuid.UUID `json:"memberUserIds"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	c, err := a.Messaging.CreateGroup(r.Context(), uid, req.Title, req.MemberUserIDs)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (a *api) renameGroup(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		Title string `json:"title"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Messaging.RenameGroup(r.Context(), uid, convID, req.Title); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) listMembers(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	members, err := a.Messaging.ListMembers(r.Context(), uid, convID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": members})
}

// presence reports which OTHER members of the conversation are connected right now.
// Members only, so it cannot be used to probe arbitrary users. Advisory: when Redis
// is unavailable the user is reported offline.
func (a *api) presence(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	members, err := a.Messaging.ListMembers(r.Context(), uid, convID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	online := []uuid.UUID{}
	for _, m := range members {
		if m.UserID == uid || a.Presence == nil {
			continue
		}
		if ok, err := a.Presence.IsOnline(r.Context(), m.UserID); err == nil && ok {
			online = append(online, m.UserID)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"online": online})
}

func (a *api) addMembers(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		UserIDs []uuid.UUID `json:"userIds"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	// Any member may add; in a "manual" group a non-owner's add only creates
	// join requests (pendingUserIds) for the owner to approve.
	res, err := a.Messaging.AddOrRequestMembers(r.Context(), uid, convID, req.UserIDs)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	pending := res.Pending
	if pending == nil {
		pending = []uuid.UUID{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"members": res.Members, "pendingUserIds": pending})
}

// removeMember: owner removes {userId}; any member removes itself to leave.
func (a *api) removeMember(w http.ResponseWriter, r *http.Request) {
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
	if err := a.Messaging.RemoveMember(r.Context(), uid, convID, target); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- messages ----

// history: GET /v1/conversations/{id}/messages?before_seq=&limit=  (cursor pagination, RS8)
func (a *api) history(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	before, err := queryInt(r, "before_seq", 0)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	limit, err := queryInt(r, "limit", 50)
	if err != nil || limit < 1 || limit > 200 || before < 0 {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	msgs, err := a.Messaging.History(r.Context(), uid, convID, before, int(limit))
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var next *int64
	if len(msgs) > 0 {
		s := msgs[len(msgs)-1].Seq
		next = &s
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs, "nextBeforeSeq": next})
}

type sendRequest struct {
	ClientMessageID string                       `json:"clientMessageId"`
	Ciphertext      []byte                       `json:"ciphertext,omitempty"`
	Ciphertexts     []domain.RecipientCiphertext `json:"ciphertexts,omitempty"` // group
	ProtocolMeta    json.RawMessage              `json:"protocolMeta"`
	ClientCreatedAt *time.Time                   `json:"clientCreatedAt,omitempty"`
}

// sendMessage: REST fallback for sending (same semantics as WS "send").
func (a *api) sendMessage(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	convID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req sendRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	res, err := a.Messaging.Send(r.Context(), domain.SendCommand{
		SenderID: uid, ClientMessageID: req.ClientMessageID, ConversationID: convID,
		Ciphertext: req.Ciphertext, Ciphertexts: req.Ciphertexts, ProtocolMeta: req.ProtocolMeta, ClientCreatedAt: req.ClientCreatedAt,
	})
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	status := http.StatusCreated
	if res.Duplicate {
		status = http.StatusOK
	}
	writeJSON(w, status, map[string]any{
		"messageId": res.Message.ID, "clientMessageId": res.Message.ClientMessageID,
		"conversationId": res.Message.ConversationID, "seq": res.Message.Seq,
		"state": domain.StateAccepted, "duplicate": res.Duplicate,
	})
}

func (a *api) receipt(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	msgID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	var req struct {
		State domain.DeliveryState `json:"state"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	if err := a.Messaging.Acknowledge(r.Context(), uid, msgID, req.State); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// sync: POST /v1/sync {"cursors": {"<convId>": <lastSeenSeq>}, "limit": 100}  (RS4)
func (a *api) sync(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	var req struct {
		Cursors        map[uuid.UUID]int64 `json:"cursors"`
		ReceiptCursors map[uuid.UUID]int64 `json:"receiptCursors"`
		Limit          int                 `json:"limit"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	res, left, err := a.Messaging.SyncFull(r.Context(), uid, req.Cursors, req.ReceiptCursors, req.Limit)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	// "left": conversations in the cursors the user was removed from or left.
	writeJSON(w, http.StatusOK, map[string]any{"conversations": res, "left": left})
}

// ---- keys (Signal pre-key directory, public material only) ----

func (a *api) uploadKeys(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	var req keys.UploadRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	principal, _ := auth.FromContext(r.Context())
	if principal.DeviceID > 0 && principal.DeviceID != req.DeviceID {
		writeError(w, a.Log, domain.ErrNotMember)
		return
	}
	if err := a.Keys.Upload(r.Context(), uid, req); err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) claimBundle(w http.ResponseWriter, r *http.Request) {
	peerID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	deviceID, err := strconv.Atoi(r.PathValue("deviceId"))
	if err != nil {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	b, err := a.Keys.Claim(r.Context(), peerID, deviceID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

// keyStatus reports the caller's OWN device (the one bound to its session).
func (a *api) keyStatus(w http.ResponseWriter, r *http.Request) {
	uid, _ := auth.UserID(r.Context())
	principal, _ := auth.FromContext(r.Context())
	deviceID := principal.DeviceID
	if deviceID <= 0 {
		deviceID = 1
	}
	status, err := a.Keys.Status(r.Context(), uid, deviceID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, status)
}

func (a *api) peerIdentity(w http.ResponseWriter, r *http.Request) {
	peerID, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	deviceID, err := strconv.Atoi(r.PathValue("deviceId"))
	if err != nil || deviceID <= 0 {
		writeError(w, a.Log, domain.ErrInvalidInput)
		return
	}
	identity, err := a.Keys.Identity(r.Context(), peerID, deviceID)
	if err != nil {
		writeError(w, a.Log, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"identityKey": identity})
}
