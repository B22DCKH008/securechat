/**
 * Tầng ngữ cảnh người gửi: nâng cảnh báo khi tin có yêu cầu tiền hoặc mã xác nhận VÀ ngữ cảnh đáng ngờ
 * (người chưa quen nhắn lần đầu, người vừa đổi khóa/thiết bị).
 *
 * Nguyên tắc:
 *  - Chỉ NÂNG cảnh báo, không bao giờ hạ: là bạn bè hay hội thoại dài đều không làm mất cảnh báo của model
 *    (tài khoản bạn bè bị chiếm vẫn là bạn bè).
 *  - Chạy hoàn toàn trên máy: chỉ dùng thông tin ứng dụng đã biết (danh sách bạn, số tin trước đó, lần đổi khóa).
 *    Không đọc nội dung các tin cũ.
 *  - Luật và danh sách từ khóa nằm ở `rules.json`, dùng chung với bản Python (`ml/src/securechat_ml/context.py`),
 *    có fixtures đối chiếu. Luật được ghi trước khi đo (ml/CONTEXT_RULES.md): không chỉnh theo kết quả đo.
 */
import { normalizeText } from '../features/text';
import rules from './rules.json';

export type Relation = 'friend' | 'unknown';
export type HistoryBucket = 'first' | 'short' | 'long';

export interface SenderContext {
  relation: Relation;
  /** Số tin hai bên đã nhắn trước tin này trong hội thoại. */
  priorMessages: number;
  /** Người gửi vừa đổi khóa/thiết bị trong `keyChangeDays` ngày gần nhất. */
  keyChanged: boolean;
}

export type ContextFlag =
  'stranger_first_request' | 'key_changed_request' | 'stranger_code_request';

export const KEY_CHANGE_DAYS: number = rules.keyChangeDays;

export function historyBucket(priorMessages: number): HistoryBucket {
  if (priorMessages <= rules.history.firstMax) return 'first';
  if (priorMessages <= rules.history.shortMax) return 'short';
  return 'long';
}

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
  const bucket = historyBucket(ctx.priorMessages);
  const flags: ContextFlag[] = [];
  if (ctx.relation === 'unknown' && bucket === 'first') flags.push('stranger_first_request');
  if (ctx.keyChanged) flags.push('key_changed_request');
  if (ctx.relation === 'unknown' && bucket !== 'long' && code) flags.push('stranger_code_request');
  return flags;
}
