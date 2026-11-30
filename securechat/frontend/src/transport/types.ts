/** DTO của REST — khớp backend/api/openapi.yaml. */
import type { RecipientCiphertext, SystemEvent } from './protocol';
export interface Credentials {
  username: string;
  password: string;
  deviceId?: number;
}

export interface Tokens {
  userId: string;
  deviceId: number;
  accessToken: string;
  refreshToken: string;
  expiresAt: string; // ISO
  /** Chỉ có khi đăng ký: mã khôi phục 6 số, hiện cho người dùng đúng một lần, không lưu lại. */
  recoveryCode?: string;
}

export interface Conversation {
  id: string;
  kind: 'direct' | 'group';
  lastSeq: number;
  members: string[];
  /** id thành viên -> tên đăng nhập (chỉ có trong danh sách hội thoại). */
  memberUsernames?: Record<string, string>;
  /** Dạng backend trả về; api client chuyển thành memberUsernames. */
  participants?: { userId: string; username: string }[];
  createdAt: string;
  /** Nhóm: tên nhóm. */
  title?: string;
  /** Nhóm: người tạo (chủ nhóm ban đầu). */
  createdBy?: string;
  /** Nhóm: chỉ thấy tin có seq > joinedSeq (người được thêm sau). */
  joinedSeq?: number;
  /** Cục bộ: mình đã rời / bị xóa khỏi nhóm (không còn gửi/đồng bộ được). */
  left?: boolean;
  /**
   * Nhóm: 'auto' = thành viên thêm ai thì người đó vào ngay; 'manual' = thành viên thêm thì thành
   * yêu cầu chờ chủ nhóm duyệt (chủ nhóm thêm luôn vào ngay). Không có = dữ liệu cũ, coi như 'auto'.
   */
  joinApproval?: JoinApproval;
  /** Cục bộ: thời điểm mình ghim đoạn chat này (nằm trên đầu danh sách). Không gửi lên server. */
  pinnedAt?: string;
  /** Cục bộ: thời điểm mình chuyển đoạn chat vào thùng rác. Tự xóa vĩnh viễn sau TRASH_DAYS ngày. */
  trashedAt?: string;
  /** Cục bộ: đoạn chat đã bị xóa vĩnh viễn ở phía mình; ẩn cho đến khi có tin mới. */
  hiddenAt?: string;
  /** Cục bộ: id (cục bộ) của các tin mình đã ghim, cũ trước mới sau. */
  pinnedMessageIds?: string[];
}

export type JoinApproval = 'auto' | 'manual';

/** Yêu cầu thêm người đang chờ chủ nhóm duyệt (GET /v1/conversations/{id}/join-requests). */
export interface JoinRequest {
  userId: string;
  username?: string;
  /** Thành viên đã đề xuất. */
  requestedBy: string;
  createdAt: string;
}

/** Thành viên nhóm (GET /v1/conversations/{id}/members). */
export interface GroupMember {
  userId: string;
  username?: string;
  role: 'owner' | 'member';
  joinedSeq: number;
  joinedAt: string;
}

export interface UserRef {
  userId: string;
  username: string;
}

export interface FriendEntry extends UserRef {
  since: string;
}

/** GET /v1/friends: bạn bè, lời mời nhận được, lời mời đã gửi. */
export interface FriendLists {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export interface RecoveryRequest {
  username: string;
  recoveryCode: string;
  newPassword: string;
}

export interface ApiMessage {
  messageId: string;
  clientMessageId: string;
  conversationId: string;
  seq: number;
  senderId: string;
  ciphertext: string; // base64
  protocolMeta?: Record<string, unknown>;
  clientCreatedAt?: string;
  createdAt: string;
  /** Vắng mặt = tin thường. 'system' = sự kiện thành viên của nhóm, ciphertext rỗng, không giải mã. */
  kind?: 'message' | 'system';
  system?: SystemEvent;
}

export interface ApiReceipt {
  receiptSeq?: number;
  messageId: string;
  conversationId: string;
  seq: number;
  recipientId: string;
  senderId: string;
  state: 'delivered' | 'read';
  at: string;
}

export interface SendRequest {
  clientMessageId: string;
  /** 1:1 */
  ciphertext?: string; // base64
  /** nhóm: một bản cho mỗi thành viên trừ mình */
  ciphertexts?: RecipientCiphertext[];
  protocolMeta?: Record<string, unknown>;
  clientCreatedAt?: string;
}

export interface Accepted {
  messageId: string;
  clientMessageId: string;
  conversationId: string;
  seq: number;
  state: 'accepted';
  duplicate: boolean;
}

export interface SyncRequest {
  /** conversationId -> seq cuối cùng client đã có */
  cursors: Record<string, number>;
  /** conversationId -> receiptSeq cuối cùng đã lưu (độc lập với cursors) */
  receiptCursors?: Record<string, number>;
  limit?: number;
}

export interface SyncConversation {
  conversationId: string;
  messages: ApiMessage[];
  nextCursor: number;
  hasMore: boolean;
  receipts?: ApiReceipt[];
  nextReceiptCursor?: number;
  hasMoreReceipts?: boolean;
}

export interface SyncResponse {
  conversations: SyncConversation[];
  /** Nhóm mình đã rời / bị xóa (cursor cũ vẫn gửi lên). */
  left?: { conversationId: string; leftSeq: number; leftAt: string }[];
}

/** Pre-key bundle CÔNG KHAI (SC2). Các trường byte là base64. */
export interface PublicKeyBundle {
  deviceId: number;
  registrationId: number;
  identityKey: string;
  signedPreKeyId: number;
  signedPreKey: string;
  signedPreKeySignature: string;
  oneTimePreKeys?: { keyId: number; publicKey: string }[];
}

/** Chỗ upload đã ký, ràng buộc đúng kích thước bản mã (backend: POST /v1/conversations/{id}/attachments). */
export interface AttachmentUpload {
  attachmentId: string;
  uploadUrl: string;
  uploadFields: Record<string, string>;
  urlExpiresAt: string;
}

export interface AttachmentDownload {
  attachmentId: string;
  sizeBytes: number;
  downloadUrl: string;
  urlExpiresAt: string;
  expiresAt: string;
}

/** Bundle của người khác do server trả về: kèm tối đa MỘT prekey dùng một lần (đã bị tiêu thụ). */
export interface ClaimedBundle extends Omit<PublicKeyBundle, 'oneTimePreKeys'> {
  oneTimePreKeyId?: number;
  oneTimePreKey?: string;
}

export interface KeyStatus {
  deviceId: number;
  /** null khi chưa công bố khóa */
  identityKey: string | null;
  oneTimePreKeys: number;
}
