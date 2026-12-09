import type { Conversation } from '../transport/types';
import type { RecipientCiphertext, SystemEvent } from '../transport/protocol';

/**
 * Trạng thái hiển thị của tin nhắn.
 *  out: sending → sent → delivered → read   (failed: lỗi gửi, có thể thử lại)
 *  in : received | undecryptable
 * delivered/read chỉ tăng, không bao giờ giảm (receipt có thể đến lộn xộn).
 */
export type MessageStatus =
  'sending' | 'failed' | 'sent' | 'delivered' | 'read' | 'received' | 'undecryptable';

export const OUT_RANK: Partial<Record<MessageStatus, number>> = { sent: 1, delivered: 2, read: 3 };

/** Tóm tắt kết quả AI lưu kèm tin (KHÔNG lưu nội dung/URL đầy đủ ngoài những gì đã có trong tin). */
export interface StoredRisk {
  level: 'none' | 'warn' | 'unknown';
  label?: string;
  /** các URL bị gắn nhãn độc hại */
  badUrls?: string[];
  /** URL chưa tới mức cảnh báo nhưng tên miền lạ: chỉ nhắc nhẹ. */
  cautionUrls?: string[];
  /** Tin nhắn chưa tới mức cảnh báo nhưng điểm đủ cao để nhắc nhẹ. */
  cautionMessage?: boolean;
  modelVersion?: string;
  /** Cờ ngữ cảnh người gửi (xem ai/context/context.ts): người chưa quen nhắn lần đầu, người vừa đổi khóa... */
  context?: string[];
  /** Có phần chưa kiểm tra được (model lỗi/quá hạn/chưa nạp) dù đã có cảnh báo khác. */
  unchecked?: boolean;
  /** Số liên kết vượt giới hạn nên không được kiểm tra. */
  skippedUrls?: number;
  /** Tin vừa đến, AI chưa xét xong (mốc thời gian, ms). Có mốc này thì chưa vội báo "chưa kiểm tra". */
  pendingAt?: number;
}

export interface LocalMessage {
  /** Khóa chính cục bộ: clientMessageId với tin gửi; messageId với tin nhận. */
  id: string;
  clientMessageId: string;
  messageId?: string;
  conversationId: string;
  seq?: number;
  senderId: string;
  direction: 'in' | 'out';
  /** null khi không giải mã được */
  text: string | null;
  status: MessageStatus;
  createdAt: string;
  /** Chỉ giữ cho tin gửi chưa được server nhận: phải gửi lại ĐÚNG ciphertext này (idempotency). */
  pending?: {
    /** 1:1: bản mã; nhóm: chuỗi rỗng (xem ciphertexts). */
    ciphertext: string;
    /** Nhóm: một bản mã cho mỗi thành viên khác mình (pairwise fan-out). */
    ciphertexts?: RecipientCiphertext[];
    protocolMeta: Record<string, unknown>;
    permanentFailure?: boolean;
  };
  /**
   * Chỉ cho tin đến CHƯA giải mã được: giữ ciphertext để thử lại (sau khi chấp nhận khóa mới, hoặc sau
   * lỗi tạm thời) vì cursor đã đi qua tin này.
   */
  sealed?: { ciphertext: string; protocolMeta: Record<string, unknown> };
  risk?: StoredRisk;
  error?: string;
  /** Tin hệ thống của nhóm (tạo nhóm, thêm/xóa thành viên, đổi tên). Không có nội dung mã hóa. */
  system?: SystemEvent;
  /** Tin đến: mình đã mở cuộc trò chuyện và thấy tin này (dùng đếm "tin chưa đọc"). */
  seen?: boolean;
  /**
   * Mình đã xóa tin này Ở PHÍA MÌNH. Chỉ còn lại "dấu" (id, seq, người gửi, giờ) để tin gửi lại qua mạng không
   * hiện lại; nội dung, bản mã dự phòng và kết quả cảnh báo đã bị bỏ. Không ảnh hưởng người kia và server.
   */
  deleted?: boolean;
}

export interface Cursor {
  seq: number;
  receiptSeq: number;
}

export interface ChatStorage {
  putMessage(m: LocalMessage): Promise<void>;
  getMessage(id: string): Promise<LocalMessage | undefined>;
  findByMessageId(messageId: string): Promise<LocalMessage | undefined>;
  findByClientMessageId(clientMessageId: string): Promise<LocalMessage | undefined>;
  /** Đã sắp xếp: có seq theo seq tăng dần, rồi tới tin chưa có seq theo createdAt. */
  listMessages(conversationId: string): Promise<LocalMessage[]>;
  listPending(): Promise<LocalMessage[]>;

  getCursor(conversationId: string): Promise<Cursor>;
  setCursor(conversationId: string, patch: Partial<Cursor>): Promise<void>;
  allCursors(): Promise<Record<string, Cursor>>;

  putConversation(c: Conversation): Promise<void>;
  listConversations(): Promise<Conversation[]>;

  /** Xóa mọi dữ liệu (đăng xuất). */
  clear(): Promise<void>;

  /** Toàn bộ dữ liệu, cho bản sao lưu mã hóa. */
  exportAll?(): Promise<ChatDump>;
  /** Thay TOÀN BỘ dữ liệu bằng bản dump (khôi phục từ bản sao lưu). */
  importAll?(dump: ChatDump): Promise<void>;
}

export interface ChatDump {
  messages: LocalMessage[];
  cursors: (Cursor & { conversationId: string })[];
  conversations: Conversation[];
}

export function sortMessages(ms: LocalMessage[]): LocalMessage[] {
  return [...ms].sort((a, b) => {
    if (a.seq !== undefined && b.seq !== undefined) return a.seq - b.seq;
    if (a.seq !== undefined) return -1;
    if (b.seq !== undefined) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}
