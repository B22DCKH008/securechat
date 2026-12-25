/**
 * Kiểm tra dữ liệu nhạy cảm trước khi gửi (doc §3.1 bước 2) bằng luật regex — KHÔNG dùng model.
 * Chỉ trả về LOẠI phát hiện (không trả/ghi giá trị) để không làm lộ dữ liệu qua log.
 * Đây là cảnh báo cho người dùng, không phải rào chắn: người dùng vẫn có thể chọn gửi.
 */
import { stripUrls } from '../features/text';

export type SensitiveKind =
  | 'card_number'
  | 'card_cvv'
  | 'national_id'
  | 'otp'
  | 'password'
  | 'bank_account'
  | 'private_key'
  | 'seed_phrase';

export interface SensitiveFinding {
  kind: SensitiveKind;
}

export const SENSITIVE_LABELS_VI: Record<SensitiveKind, string> = {
  card_number: 'số thẻ ngân hàng',
  card_cvv: 'mã CVV/CVC của thẻ',
  national_id: 'số CCCD/CMND',
  otp: 'mã OTP / mã xác thực',
  password: 'mật khẩu',
  bank_account: 'số tài khoản ngân hàng',
  private_key: 'khóa bí mật',
  seed_phrase: 'cụm từ khôi phục ví',
};

/** lower + bỏ dấu tiếng Việt (không đổi số/URL như featurizer của model). */
export function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split('đ').join('d');
}

export function luhnValid(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const CARD_RE = /(?<![0-9])(?:[0-9][ -]?){12,18}[0-9](?![0-9])/g;
const NATIONAL_ID_RE = /(cccd|cmnd|can cuoc|chung minh)[^0-9]{0,30}([0-9]{12}|[0-9]{9})(?![0-9])/;
const CVV_RE = /\b(?:cvv2?|cvc2?|cid)\b\s*[:=]?\s*[0-9]{3,4}(?![0-9])/;
// Từ khóa neo ở đầu từ (\b) để "hotpot 123456" không bị tính là OTP.
const OTP_RE =
  /\b(otp|2fa|ma xac thuc|ma xac nhan|ma bao mat|ma dang nhap)[^0-9]{0,20}[0-9]{4,8}(?![0-9])/;
// "mã xác thực 6 số: 482913": bỏ cụm đếm chữ số để nó không cắt khoảng giữa từ khóa và mã.
const DIGIT_COUNT_RE = /\b[0-9]{1,2}\s*(?:chu\s+)?so\b/g;
// Từ viết tắt dễ trùng nghĩa khác ("pass bài", "mk" = mình) nên đòi dấu phân cách rõ ràng và
// giá trị có ít nhất một chữ số, như mật khẩu thật.
const PASSWORD_VALUE = String.raw`(?=\S*[0-9])\S{4,}`;
// "mật khẩu" đứng trước từ thường ("mật khẩu không đúng") thì bỏ qua. Bắt khi có ":" / "là" ngay sau,
// hoặc giá trị có chữ số; cho chen vài từ ("mật khẩu wifi nhà mình là abc12345").
const PASSWORD_RE = new RegExp(
  String.raw`\b(?:mat khau|password|passcode)\b(?:` +
    String.raw`\s*(?:(?:la|is)\b\s*[:=]?|[:=])\s*\S{4,}` +
    String.raw`|\s+${PASSWORD_VALUE}` +
    String.raw`|\s+[^\s:=]+\s+(?=\S*[0-9])\S{6,}` +
    String.raw`|(?:\s+[^\s:=]+){1,4}\s*(?:\b(?:la|is)\b\s*[:=]?|[:=])\s*${PASSWORD_VALUE})`,
);
// "pin" còn là pin điện thoại: phải đi với mã 4-8 chữ số, và không phải dung lượng ("pin 5000 mAh").
const PIN_RE =
  /\bpin\b(?:(?:\s+[^\s:=]+){0,4}\s*(?:\b(?:la|is)\b\s*[:=]?|[:=]))?\s*[0-9]{4,8}(?![0-9a-z])(?!\s*mah)/;
const PASSWORD_SHORT_RE = new RegExp(
  String.raw`\b(?:pass|pw|pwd|mat ma)\b(?:\s+cua\s+\S+)?\s*(?:la|is|:|=)\s*${PASSWORD_VALUE}|\bmk\b\s*[:=]\s*${PASSWORD_VALUE}`,
);
const BANK_ACCOUNT_RE = /\b(stk|so tai khoan|so tk)\s*[:=]?\s*[0-9]{8,19}(?![0-9])/;
// "tk của mình 0123456789 mb bank": cho phép vài từ chen giữa, trừ khi đang nói về số điện thoại.
const BANK_TK_RE =
  /\b(?:tk|tai khoan)\b(?:(?!sdt|zalo|dien thoai|lien he|phone)[^0-9]){0,25}[0-9]{8,19}(?![0-9])/;
// Số dài đứng cạnh tên ngân hàng ("chuyển vào 0123456789 vcb"). Không bắt số dài trơn: số điện
// thoại, mã đơn hàng sẽ bị báo nhầm hàng loạt.
const BANK_NAMES =
  '(?:vietcombank|vcb|techcombank|tcb|bidv|agribank|vietinbank|ctg|mbbank|mb bank|mb|vpbank|acb|sacombank|tpbank|hdbank|vib|shb|ocb|msb|seabank|eximbank|lpbank|bank)';
const BANK_NAME_BEFORE_RE = new RegExp(
  String.raw`\b${BANK_NAMES}\b[^0-9]{0,25}[0-9]{8,19}(?![0-9])`,
);
const BANK_NAME_AFTER_RE = new RegExp(
  String.raw`(?<![0-9])[0-9]{8,19}[^0-9]{0,25}\b${BANK_NAMES}\b`,
);
const PRIVATE_KEY_RE = /-----begin [a-z ]*private key-----/;
// Cụm từ khôi phục ví = 12/24 từ tiếng Anh. Đòi đủ 12 từ liền nhau (mỗi từ 3-8 chữ) sau từ khóa:
// câu hỏi tiếng Việt ("cụm từ khôi phục là gì vậy") có từ 1-2 chữ nên không khớp.
const SEED_RE =
  /\b(?:seed phrase|recovery phrase|secret recovery phrase|cum tu khoi phuc|cum tu bi mat|tu khoa khoi phuc)\b\s*(?:la|is)?\s*[:=]?\s*(?:[a-z]{3,8}\s+){11}[a-z]{3,8}\b/;

export function checkSensitive(text: string): SensitiveFinding[] {
  const s = fold(text);
  // Mã số trong đường dẫn (ID bài viết, sản phẩm) không phải số thẻ hay số tài khoản.
  const noUrl = stripUrls(s);
  const found = new Set<SensitiveKind>();

  for (const m of noUrl.matchAll(CARD_RE)) {
    const digits = m[0].replace(/[^0-9]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) found.add('card_number');
  }
  if (NATIONAL_ID_RE.test(s)) found.add('national_id');
  if (CVV_RE.test(s)) found.add('card_cvv');
  if (OTP_RE.test(s.replace(DIGIT_COUNT_RE, ' '))) found.add('otp');
  if (PASSWORD_RE.test(s) || PASSWORD_SHORT_RE.test(s) || PIN_RE.test(s)) found.add('password');
  if (
    BANK_ACCOUNT_RE.test(noUrl) ||
    BANK_TK_RE.test(noUrl) ||
    BANK_NAME_BEFORE_RE.test(noUrl) ||
    BANK_NAME_AFTER_RE.test(noUrl)
  )
    found.add('bank_account');
  if (PRIVATE_KEY_RE.test(s)) found.add('private_key');
  if (SEED_RE.test(s)) found.add('seed_phrase');

  return [...found].map((kind) => ({ kind }));
}
