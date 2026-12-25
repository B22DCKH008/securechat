/**
 * Chuyển kết quả AI thành câu chữ hiển thị. Tách riêng để kiểm thử.
 * Nguyên tắc: KHÔNG BAO GIỜ nói "an toàn". 'none' = không hiện gì (đã quét, không thấy dấu hiệu).
 * 'unknown' (model chưa nạp/lỗi/quá hạn) = nói thẳng "chưa kiểm tra được" bằng một dòng xám nhẹ,
 * để tin chưa được xét không trông giống tin đã quét sạch.
 */
import type { RiskAssessment } from '../../ai';
import { SENSITIVE_LABELS_VI, checkSensitive } from '../../ai/rules/sensitive';
import type { StoredRisk } from '../../storage';

export interface RiskNote {
  kind: 'danger' | 'warning' | 'info';
  text: string;
}

const LABEL_VI: Record<string, string> = {
  scam: 'có dấu hiệu lừa đảo',
  spam: 'có dấu hiệu spam/quảng cáo rác',
};

/** Không nhắc "AI" (người dùng chỉ thấy "Chế độ cảnh báo") và không bao giờ nói "an toàn". */
export const UNCHECKED_TEXT = 'Chưa kiểm tra được tin này';
/** Dòng nhắc nhẹ cho tin có điểm trong vùng giữa hai ngưỡng. */
export const CAUTION_MESSAGE_TEXT = 'Hãy cân nhắc trước khi làm theo tin này.';
export const LINKS_SKIPPED_TEXT = 'Một số liên kết chưa được kiểm tra';
/** Tin vừa đến: chờ chừng này ms cho AI xét xong rồi mới báo "chưa kiểm tra được" (tránh nháy dòng chữ). */
export const PENDING_GRACE_MS = 3000;

/** Câu cảnh báo cho từng cờ ngữ cảnh người gửi (ai/context/context.ts). */
export const CONTEXT_TEXT: Record<string, string> = {
  unknown_sender_request:
    'Người này chưa phải bạn trong ứng dụng mà đã nhắc đến tiền hoặc mã. Hãy gọi điện xác nhận trước khi làm theo.',
  new_contact_request:
    'Hai bạn mới nhắn ít tin mà đã nhắc đến tiền hoặc mã. Hãy gọi điện xác nhận trước khi làm theo.',
  key_changed_request:
    'Người này vừa đổi thiết bị, có thể tài khoản đã bị chiếm. Hãy gọi điện xác nhận trước khi chuyển tiền hoặc đưa mã.',
};

/**
 * Cho tin ĐÃ nhận: kết quả model đã lưu (StoredRisk) + luật dữ liệu nhạy cảm chạy lại trên chữ
 * (regex, rẻ; nên cả tin cũ nhận lúc chưa có luật này cũng được cảnh báo).
 */
export function notesForStored(
  r: StoredRisk | undefined,
  text?: string | null,
  now: number = Date.now(),
): RiskNote[] {
  const notes: RiskNote[] = [];
  for (const f of r?.context ?? []) {
    if (CONTEXT_TEXT[f]) notes.push({ kind: 'danger', text: CONTEXT_TEXT[f] });
  }
  if (text) {
    for (const s of checkSensitive(text)) {
      notes.push({
        kind: 'danger',
        text: `Tin có chứa ${SENSITIVE_LABELS_VI[s.kind]} — đừng chia sẻ lại cho ai.`,
      });
    }
  }
  if (!r) return notes;
  const strongLabel = r.label === 'scam' || r.label === 'spam';
  // Tin có liên kết đáng ngờ: chỉ hiện dòng về liên kết (gọn hơn, và liên kết là điều cần tránh bấm).
  if (r.label && LABEL_VI[r.label] && !r.badUrls?.length) {
    notes.push({
      kind: r.label === 'scam' ? 'danger' : 'warning',
      text: `Tin nhắn ${LABEL_VI[r.label]}.`,
    });
  }
  if (r.badUrls?.length)
    notes.push({
      kind: 'danger',
      text: 'Có liên kết đáng ngờ — đừng bấm nếu chưa chắc chắn.',
    });
  else if (r.cautionMessage && !strongLabel && !r.context?.length)
    // Nhắc nhẹ chỉ một dòng: gộp cả tin lẫn liên kết lạ; không hiện khi đã có cảnh báo mạnh
    // hoặc cờ ngữ cảnh (cờ ngữ cảnh đã dặn xác nhận rồi).
    notes.push({ kind: 'warning', text: CAUTION_MESSAGE_TEXT });
  else if (r.cautionUrls?.length && !strongLabel)
    // Tin đã có cảnh báo lừa đảo/spam thì không thêm dòng nhắc nhẹ về liên kết.
    notes.push({
      kind: 'warning',
      text: 'Liên kết này lạ, hãy kiểm tra kỹ địa chỉ trước khi bấm.',
    });
  // Các dòng xám đứng SAU cảnh báo thật; luôn hiện khi có phần chưa kiểm tra, kể cả đã có cảnh báo khác.
  const waiting = r.pendingAt !== undefined && now - r.pendingAt < PENDING_GRACE_MS;
  if ((r.level === 'unknown' || r.unchecked) && !waiting) {
    notes.push({ kind: 'info', text: UNCHECKED_TEXT });
  }
  if (r.skippedUrls) notes.push({ kind: 'info', text: LINKS_SKIPPED_TEXT });
  return notes;
}

/**
 * Cho tin SẮP GỬI: CHỈ dữ liệu nhạy cảm (luật regex, chắc chắn) mới chặn hỏi lại. Nhãn lừa đảo/spam/
 * link xấu của model KHÔNG chặn: model đoán sai không hiếm, và hộp thoại lặp lại sẽ bị bấm qua
 * mà không đọc. Những nhãn đó chỉ hiện sau khi gửi, dưới bong bóng.
 */
export function notesForOutgoing(r: RiskAssessment): RiskNote[] {
  return r.sensitive.map((s) => ({
    kind: 'danger' as const,
    text: `Có vẻ chứa ${SENSITIVE_LABELS_VI[s.kind]}.`,
  }));
}

export const SENT_SENSITIVE_TEXT = 'Có thông tin nhạy cảm';
/** Trung tính: không dùng chữ "lừa đảo"/"spam" lên tin của chính người gửi (model có thể sai). */
export const SENT_FLAGGED_TEXT = 'Người nhận có thể thấy cảnh báo';

/**
 * Cho tin ĐÃ GỬI (phía người gửi): dòng xám nhẹ, không phải khung cảnh báo. Không có dòng
 * "chưa kiểm tra được" ở phía này: người gửi không cần biết tin của mình có được quét hay không.
 */
export function notesForSent(r: StoredRisk | undefined, text?: string | null): RiskNote[] {
  const notes: RiskNote[] = [];
  if (text && checkSensitive(text).length > 0) {
    notes.push({ kind: 'info', text: SENT_SENSITIVE_TEXT });
  }
  if (r && ((r.label && LABEL_VI[r.label]) || r.badUrls?.length)) {
    notes.push({ kind: 'info', text: SENT_FLAGGED_TEXT });
  }
  return notes;
}
