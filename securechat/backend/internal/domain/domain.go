// Package domain holds core types shared by store, service and transport layers.
// The server only ever handles ciphertext + minimal metadata (SC6).
package domain

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

var usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9_]{3,32}$`)

// ValidUsername is the single username rule shared by auth and lookup.
func ValidUsername(username string) bool { return usernamePattern.MatchString(username) }

var (
	ErrNotFound       = errors.New("not found")
	ErrNotMember      = errors.New("user is not a member of conversation") // SC5
	ErrInvalidInput   = errors.New("invalid input")
	ErrConflict       = errors.New("clientMessageId reused with different payload")
	ErrRateLimited    = errors.New("rate limited")
	ErrNoPreKeyBundle = errors.New("no pre-key bundle for user")
	// ErrMembershipChanged: a group send did not carry exactly one ciphertext per
	// current member. Nothing was stored, so the client refetches members,
	// encrypts again and may retry with the same clientMessageId.
	ErrMembershipChanged = errors.New("recipient ciphertexts do not match current members")

	ErrAttachmentTooLarge  = errors.New("attachment exceeds the size limit")
	ErrQuotaExceeded       = errors.New("attachment quota exceeded")
	ErrUploadIncomplete    = errors.New("uploaded object is missing or has the wrong size")
	ErrStorageUnavailable  = errors.New("object storage unavailable")
	ErrAttachmentsDisabled = errors.New("attachments are not configured")
	// ErrBackupStale: a key backup older than (or equal to) the stored one.
	ErrBackupStale = errors.New("key backup version is not newer than the stored one")
	// ErrAvatarTooLarge: the profile picture exceeds the size limit.
	ErrAvatarTooLarge = errors.New("avatar exceeds the size limit")
	// ErrBackupTooLarge: the encrypted key backup exceeds the size limit.
	ErrBackupTooLarge = errors.New("key backup exceeds the size limit")
)

const (
	AttachmentPending = "pending"
	AttachmentReady   = "ready"
)

// Attachment is the authorization record of one encrypted blob. It never holds
// the file key, name or type.
type Attachment struct {
	ID             uuid.UUID
	ConversationID uuid.UUID
	UploaderID     uuid.UUID
	ObjectKey      string
	SizeBytes      int64
	Status         string
	CreatedSeq     int64
	CreatedAt      time.Time
	ExpiresAt      time.Time
}

const (
	KindDirect = "direct"
	KindGroup  = "group"

	MessageKindText   = "message"
	MessageKindSystem = "system"

	RoleOwner  = "owner"
	RoleMember = "member"

	// MaxGroupMembers bounds pairwise fan-out: one ciphertext per member per send.
	MaxGroupMembers = 32
	MaxGroupTitle   = 64

	systemClientPrefix = "sys:"
)

// System event types carried by kind="system" messages.
const (
	SystemGroupCreated  = "group_created"
	SystemMembersAdded  = "members_added"
	SystemMemberRemoved = "member_removed"
	SystemMemberLeft    = "member_left"
	SystemTitleChanged  = "title_changed"
	// SystemAvatarChanged: the owner set or removed the group picture (clients refetch it).
	SystemAvatarChanged = "avatar_changed"
	// Join approval (manual groups): a member proposed people; the owner declined
	// a request; the owner switched the mode. Approval itself is a members_added
	// event whose actor is the owner.
	SystemJoinRequested       = "join_requested"
	SystemJoinRequestDeclined = "join_request_declined"
	SystemJoinApprovalChanged = "join_approval_changed"
)

// Join approval modes of a group (who must approve people added by members).
const (
	JoinApprovalAuto   = "auto"   // anyone a member adds joins immediately
	JoinApprovalManual = "manual" // members' adds wait for the owner
)

// ValidJoinApproval reports whether mode is a known join approval mode.
func ValidJoinApproval(mode string) bool {
	return mode == JoinApprovalAuto || mode == JoinApprovalManual
}

// JoinRequest is a pending proposal to add UserID to a manual-approval group.
type JoinRequest struct {
	UserID      uuid.UUID `json:"userId"`
	Username    string    `json:"username,omitempty"`
	RequestedBy uuid.UUID `json:"requestedBy"`
	CreatedAt   time.Time `json:"createdAt"`
}

// SystemEvent is server-generated membership metadata (never message content).
type SystemEvent struct {
	Type     string      `json:"type"`
	ActorID  uuid.UUID   `json:"actorId"`
	UserIDs  []uuid.UUID `json:"userIds,omitempty"`
	Title    string      `json:"title,omitempty"`
	NewOwner *uuid.UUID  `json:"newOwnerId,omitempty"`
	// JoinApproval is set on join_approval_changed (the new mode).
	JoinApproval string `json:"joinApproval,omitempty"`
}

// SystemClientMessageID is reserved for server-generated messages.
func SystemClientMessageID() string { return systemClientPrefix + uuid.NewString() }

// RecipientCiphertext is one pairwise Signal ciphertext for one group member.
type RecipientCiphertext struct {
	RecipientID  uuid.UUID       `json:"recipientId"`
	DeviceID     int             `json:"deviceId"`
	Ciphertext   []byte          `json:"ciphertext"`
	ProtocolMeta json.RawMessage `json:"protocolMeta,omitempty"`
}

type Member struct {
	UserID    uuid.UUID `json:"userId"`
	Role      string    `json:"role"`
	JoinedSeq int64     `json:"joinedSeq"`
	JoinedAt  time.Time `json:"joinedAt"`
	// Username is filled by member listings; empty in internal lock results.
	Username string `json:"username,omitempty"`
}

// Departure tells a removed member's client that a conversation is gone.
type Departure struct {
	ConversationID uuid.UUID `json:"conversationId"`
	LeftSeq        int64     `json:"leftSeq"`
	LeftAt         time.Time `json:"leftAt"`
}

// DeliveryState is kept separate from server acceptance (RS6).
type DeliveryState string

const (
	StateAccepted  DeliveryState = "accepted"  // committed in PostgreSQL
	StateDelivered DeliveryState = "delivered" // recipient device received + stored
	StateRead      DeliveryState = "read"      // recipient opened it
)

func (s DeliveryState) ValidReceipt() bool { return s == StateDelivered || s == StateRead }

type User struct {
	ID        uuid.UUID `json:"id"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"createdAt"`
}

// UserSummary is public account metadata; it never includes credentials or keys.
type UserSummary struct {
	UserID   uuid.UUID `json:"userId"`
	Username string    `json:"username"`
}

type Conversation struct {
	ID        uuid.UUID  `json:"id"`
	Kind      string     `json:"kind"` // "direct" | "group" (pairwise fan-out)
	Title     *string    `json:"title,omitempty"`
	CreatedBy *uuid.UUID `json:"createdBy,omitempty"`
	LastSeq   int64      `json:"lastSeq"`
	JoinedSeq int64      `json:"joinedSeq,omitempty"` // viewer sees seq > joinedSeq
	// JoinApproval is "auto" | "manual" for groups; empty for direct conversations.
	JoinApproval string        `json:"joinApproval,omitempty"`
	Members      []uuid.UUID   `json:"members"`
	Participants []UserSummary `json:"participants"`
	// MemberUsernames preserves the map consumed by the current frontend.
	MemberUsernames map[string]string `json:"memberUsernames,omitempty"`
	CreatedAt       time.Time         `json:"createdAt"`
}

// Message is what the server persists. Ciphertext is opaque to the server.
// For group messages the ciphertext/protocolMeta returned to a reader are that
// reader's pairwise copy; the sender's own view has an empty ciphertext.
type Message struct {
	ID              uuid.UUID       `json:"messageId"`
	Kind            string          `json:"kind"` // "message" | "system"
	ClientMessageID string          `json:"clientMessageId"`
	ConversationID  uuid.UUID       `json:"conversationId"`
	Seq             int64           `json:"seq"` // authoritative order (RS5, KF4)
	SenderID        uuid.UUID       `json:"senderId"`
	Ciphertext      []byte          `json:"ciphertext"`                // base64 in JSON
	ProtocolMeta    json.RawMessage `json:"protocolMeta"`              // e.g. {"type":3,"deviceId":1,"registrationId":..}
	ClientCreatedAt *time.Time      `json:"clientCreatedAt,omitempty"` // reference only
	System          *SystemEvent    `json:"system,omitempty"`
	CreatedAt       time.Time       `json:"createdAt"`
}

// SendCommand is the validated input for sending a message.
// SenderID MUST come from the authenticated identity, never from the client body.
type SendCommand struct {
	SenderID        uuid.UUID
	ClientMessageID string
	ConversationID  uuid.UUID
	Ciphertext      []byte // direct conversations
	// Ciphertexts is used for group conversations instead of Ciphertext:
	// exactly one entry per current member other than the sender.
	Ciphertexts     []RecipientCiphertext
	ProtocolMeta    json.RawMessage
	ClientCreatedAt *time.Time
}

// IsGroup reports whether the command carries pairwise group ciphertexts.
func (c SendCommand) IsGroup() bool { return len(c.Ciphertexts) > 0 }

// Validate checks shape and size. maxCiphertext bounds a direct ciphertext and,
// for a group send, the sum of all copies and their metadata, so one group
// send fits the same WebSocket frame and Kafka record budget as a direct one.
func (c SendCommand) Validate(maxCiphertext int) error {
	switch {
	case c.SenderID == uuid.Nil, c.ConversationID == uuid.Nil:
		return ErrInvalidInput
	case len(c.ClientMessageID) == 0 || len(c.ClientMessageID) > 64:
		return ErrInvalidInput
	case strings.HasPrefix(c.ClientMessageID, systemClientPrefix):
		return ErrInvalidInput
	case len(c.ProtocolMeta) > 4096 || !validMeta(c.ProtocolMeta):
		return ErrInvalidInput
	}
	if !c.IsGroup() {
		if len(c.Ciphertext) == 0 || len(c.Ciphertext) > maxCiphertext {
			return ErrInvalidInput
		}
		return nil
	}
	if len(c.Ciphertext) > 0 || len(c.Ciphertexts) > MaxGroupMembers-1 {
		return ErrInvalidInput
	}
	seen := make(map[uuid.UUID]bool, len(c.Ciphertexts))
	total := 0
	for _, rc := range c.Ciphertexts {
		switch {
		case rc.RecipientID == uuid.Nil, rc.RecipientID == c.SenderID, seen[rc.RecipientID]:
			return ErrInvalidInput
		case rc.DeviceID < 0, len(rc.Ciphertext) == 0:
			return ErrInvalidInput
		case len(rc.ProtocolMeta) > 1024 || !validMeta(rc.ProtocolMeta):
			return ErrInvalidInput
		}
		seen[rc.RecipientID] = true
		total += len(rc.Ciphertext) + len(rc.ProtocolMeta)
	}
	if total > maxCiphertext {
		return ErrInvalidInput
	}
	return nil
}

// Normalize fills defaults so retries compare equal: deviceId 0 → 1, empty
// protocolMeta → {}.
func (c *SendCommand) Normalize() {
	if len(c.ProtocolMeta) == 0 {
		c.ProtocolMeta = json.RawMessage(`{}`)
	}
	if c.Ciphertext == nil {
		c.Ciphertext = []byte{}
	}
	for i := range c.Ciphertexts {
		if c.Ciphertexts[i].DeviceID == 0 {
			c.Ciphertexts[i].DeviceID = 1
		}
		if len(c.Ciphertexts[i].ProtocolMeta) == 0 {
			c.Ciphertexts[i].ProtocolMeta = json.RawMessage(`{}`)
		}
	}
	if c.ClientCreatedAt != nil {
		at := c.ClientCreatedAt.UTC().Truncate(time.Microsecond)
		c.ClientCreatedAt = &at
	}
}

func validMeta(raw json.RawMessage) bool {
	if len(raw) == 0 {
		return true
	}
	var object map[string]json.RawMessage
	return json.Unmarshal(raw, &object) == nil && object != nil
}

// ValidGroupTitle trims and bounds a group title.
func ValidGroupTitle(title string) (string, bool) {
	title = strings.TrimSpace(title)
	n := len([]rune(title))
	// Empty is allowed: clients show an unnamed group by its member names.
	return title, n <= MaxGroupTitle
}

// SendResult is returned to the sender as the server-accepted ACK.
type SendResult struct {
	Message   Message
	Duplicate bool // true when clientMessageId was already accepted (RS2)
}

type Receipt struct {
	ReceiptSeq     int64         `json:"receiptSeq"`
	MessageID      uuid.UUID     `json:"messageId"`
	ConversationID uuid.UUID     `json:"conversationId"`
	Seq            int64         `json:"seq"`
	SenderID       uuid.UUID     `json:"senderId"`
	RecipientID    uuid.UUID     `json:"recipientId"`
	State          DeliveryState `json:"state"`
	At             time.Time     `json:"at"`
}

// PreKeyBundle holds PUBLIC key material only (SC2). Private keys never leave the client.
type PreKeyBundle struct {
	UserID                uuid.UUID `json:"userId"`
	DeviceID              int       `json:"deviceId"`
	RegistrationID        int       `json:"registrationId"`
	IdentityKey           []byte    `json:"identityKey"`
	SignedPreKeyID        int       `json:"signedPreKeyId"`
	SignedPreKey          []byte    `json:"signedPreKey"`
	SignedPreKeySignature []byte    `json:"signedPreKeySignature"`
	OneTimePreKeyID       *int      `json:"oneTimePreKeyId,omitempty"`
	OneTimePreKey         []byte    `json:"oneTimePreKey,omitempty"`
}

type OneTimePreKey struct {
	KeyID     int    `json:"keyId"`
	PublicKey []byte `json:"publicKey"`
}
