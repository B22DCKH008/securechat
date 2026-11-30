/**
 * Tầng ngữ cảnh người gửi: nâng cảnh báo khi tin có yêu cầu tiền hoặc mã xác nhận VÀ người gửi chưa đủ tin cậy.
 *
 * "Đủ tin cậy" = đã là bạn trong ứng dụng VÀ hai bên đã nhắn ít nhất `trustedMinMessages` tin. Ngoài ra,
 * người vừa đổi khóa/thiết bị luôn bị coi là đáng ngờ, kể cả bạn lâu năm (tài khoản có thể đã bị chiếm).
 *
 * Nguyên tắc:
 *  - Chỉ NÂNG cảnh báo, không bao giờ hạ: người đáng tin cũng không làm mất cảnh báo của model.
 *  - Chạy hoàn toàn trên máy: chỉ dùng thông tin ứng dụng đã biết (danh sách bạn, số tin trước đó, lần đổi khóa).
 *    Không đọc nội dung các tin cũ.
 *  - Luật và từ khóa nằm ở `rules.json`, dùng chung với bản Python (`ml/src/securechat_ml/context.py`),
 *    có fixtures đối chiếu. Luật được ghi trước khi đo (ml/CONTEXT_RULES.md): không chỉnh theo kết quả đo.
 */
import { normalizeText } from '../features/text';
import rules from './rules.json';

export type Relation = 'friend' | 'unknown';

export interface SenderContext {
  /** Không có = chưa biết (danh sách bạn chưa tải xong): bỏ qua các luật dựa trên quan hệ. */
  relation?: Relation;
  /** Số tin hai bên đã nhắn trước tin này trong hội thoại. */
  priorMessages: number;
  /** Người gửi vừa đổi khóa/thiết bị trong `keyChangeDays` ngày gần nhất. */
  keyChanged: boolean;
}

export type ContextFlag = 'unknown_sender_request' | 'new_contact_request' | 'key_changed_request';

export const KEY_CHANGE_DAYS: number = rules.keyChangeDays;
export const TRUSTED_MIN_MESSAGES: number = rules.trustedMinMessages;

const compile = (list: string[]) => list.map((p) => new RegExp(p));
const MONEY = compile(rules.cues.money);
const CODE = compile(rules.cues.code);

/** Tin có nhắc tới yêu cầu tiền/chuyển khoản hoặc mã xác nhận/OTP/mật khẩu (chạy trên chữ đã chuẩn hóa). */
export function requestCues(text: string): { money: boolean; code: boolean } {
  const s = normalizeText(text);
  return { money: MONEY.some((r) => r.test(s)), code: CODE.some((r) => r.test(s)) };
}

export function contextFlags(text: string, ctx: SenderContext): ContextFlag[] {
  const { money, code } = requestCues(text);
  if (!money && !code) return [];
  const flags: ContextFlag[] = [];
  if (ctx.relation === 'unknown') flags.push('unknown_sender_request');
  if (ctx.relation === 'friend' && ctx.priorMessages < TRUSTED_MIN_MESSAGES)
    flags.push('new_contact_request');
  if (ctx.keyChanged) flags.push('key_changed_request');
  return flags;
}
