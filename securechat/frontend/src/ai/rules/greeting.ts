/**
 * Nhận ra tin chỉ gồm lời chào ("em chào cô ạ", "chào mọi người"). Model tin nhắn hay báo nhầm loại tin này
 * vì dữ liệu huấn luyện ít lời chào. Mọi từ phải nằm trong danh sách, nên thêm bất kỳ nội dung nào khác
 * ("chào bạn, nhận quà") là không còn được bỏ qua.
 */
import { normalizeText } from '../features/text';

const words = (s: string) => new Set(s.split(' '));
/** Chữ thường, không dấu (giống `normalizeText`). */
const GREETING = words('chao alo hello hi hey oi');
const ALLOWED = words(
  'xin em anh chi co thay ban minh cau bac chu ong ba me bo con moi nguoi ca cac nha nhom lop ' +
    'a nhe nhi day buoi sang trua chieu toi',
);
const MAX_WORDS = 8;

export function isGreetingOnly(text: string): boolean {
  const ws = normalizeText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return (
    ws.length <= MAX_WORDS &&
    ws.some((w) => GREETING.has(w)) &&
    ws.every((w) => GREETING.has(w) || ALLOWED.has(w))
  );
}
