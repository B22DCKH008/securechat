/**
 * Chuyển kết quả AI thành câu chữ hiển thị. Tách riêng để kiểm thử.
 * Nguyên tắc: KHÔNG BAO GIỜ nói "an toàn". 'none' hoặc 'unknown' (AI tắt/lỗi) = không hiện gì.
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

/**
 * Cho tin ĐÃ nhận: kết quả model đã lưu (StoredRisk) + luật dữ liệu nhạy cảm chạy lại trên chữ
 * (regex, rẻ; nên cả tin cũ nhận lúc chưa có luật này cũng được cảnh báo).
 */
export function notesForStored(r: StoredRisk | undefined, text?: string | null): RiskNote[] {
  const notes: RiskNote[] = [];
  if (text) {
    for (const s of checkSensitive(text)) {
      notes.push({
        kind: 'danger',
        text: `Tin nhắn có chứa ${SENSITIVE_LABELS_VI[s.kind]}. Cẩn thận lừa đảo: không chia sẻ hay nhập lại thông tin này cho bất kỳ ai.`,
      });
    }
  }
  if (!r) return notes;
  if (r.label && LABEL_VI[r.label]) {
    notes.push({
      kind: r.label === 'scam' ? 'danger' : 'warning',
      text: `Tin nhắn ${LABEL_VI[r.label]}.`,
    });
  }
  if (r.badUrls?.length)
    notes.push({
      kind: 'danger',
      text: 'Chứa liên kết đáng ngờ — đừng bấm vào nếu chưa chắc chắn.',
    });
  return notes;
}

/** Cho tin SẮP GỬI (đọc từ RiskAssessment đầy đủ, gồm cả luật nhạy cảm). */
export function notesForOutgoing(r: RiskAssessment): RiskNote[] {
  const notes: RiskNote[] = [];
  for (const s of r.sensitive) {
    notes.push({
      kind: 'danger',
      text: `Tin nhắn có vẻ chứa ${SENSITIVE_LABELS_VI[s.kind]}. Chỉ gửi nếu bạn chắc chắn người nhận đáng tin.`,
    });
  }
  if (r.message.status === 'ok' && r.message.label && LABEL_VI[r.message.label]) {
    notes.push({ kind: 'warning', text: `Nội dung ${LABEL_VI[r.message.label]}.` });
  }
  if (r.urls.some((u) => u.status === 'ok' && u.label === 'malicious')) {
    // Model URL chưa đạt ngưỡng chất lượng (meetsBar=false), nên không khẳng định "độc hại".
    notes.push({
      kind: 'danger',
      text: 'Tin chứa liên kết có dấu hiệu đáng ngờ — hãy kiểm tra lại trước khi gửi.',
    });
  }
  return notes;
}
