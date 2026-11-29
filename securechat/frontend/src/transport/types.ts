/** DTO của REST — khớp backend/api/openapi.yaml. */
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
  createdAt: string;
}

export interface UserRef {
  userId: string;
  username: string;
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
  ciphertext: string; // base64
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
