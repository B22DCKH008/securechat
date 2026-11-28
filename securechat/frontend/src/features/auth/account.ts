/** Tài khoản: mã khôi phục 6 số, thông báo lỗi đổi/quên mật khẩu, nhớ tên đăng nhập của mình. */
import { ApiError } from '../../transport/rest';

export const RECOVERY_DIGITS = 6;

/** Bỏ khoảng trắng và gạch nối; người dùng có thể gõ "123 456" hoặc "123-456". */
export function normalizeRecoveryCode(input: string): string {
  return input.replace(/[\s-]/g, '');
}

export function validateRecoveryCode(input: string): string | null {
  return /^\d{6}$/.test(normalizeRecoveryCode(input)) ? null : 'Mã khôi phục gồm 6 chữ số';
}

/** Hiển thị "123 456" cho dễ đọc, dễ chép tay. */
export function formatRecoveryCode(code: string): string {
  const c = normalizeRecoveryCode(code);
  return c.length === RECOVERY_DIGITS ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
}

/** "15 phút", "1 giờ", "24 giờ"; làm tròn lên để không hứa sớm hơn thực tế. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} giây`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} phút`;
  return `${Math.ceil(seconds / 3600)} giờ`;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

export function recoverErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'wrong_recovery_code') {
      const left = num(e.data.attemptsBeforeLock);
      return left
        ? `Tên đăng nhập hoặc mã khôi phục không đúng. Còn ${left} lần thử trước khi bị khóa tạm.`
        : 'Tên đăng nhập hoặc mã khôi phục không đúng.';
    }
    if (e.code === 'recovery_locked') {
      const wait = num(e.data.retryAfterSeconds);
      return `Nhập sai quá nhiều lần. Thử lại sau ${wait ? formatWait(wait) : 'một lúc'}.`;
    }
    if (e.code === 'recovery_disabled')
      return 'Mã khôi phục của tài khoản này không còn dùng được. Nếu còn nhớ mật khẩu, hãy đăng nhập rồi tạo mã mới trong menu tài khoản.';
    if (e.status === 400) return 'Mật khẩu mới chưa hợp lệ';
    if (e.status === 429) return 'Máy chủ đang bận, thử lại sau vài giây';
    if (e.status >= 500) return 'Máy chủ đang bận, thử lại sau';
    return e.message;
  }
  if (e instanceof TypeError) return 'Không kết nối được máy chủ';
  return e instanceof Error ? e.message : String(e);
}

/** Lỗi khi đổi mật khẩu hoặc tạo mã mới (cần mật khẩu hiện tại). */
export function passwordErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'wrong_password' || e.status === 403) return 'Mật khẩu hiện tại không đúng';
    if (e.status === 400) return 'Mật khẩu mới chưa hợp lệ';
    if (e.status === 401) return 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại';
    if (e.status === 429) return 'Thử quá nhiều lần, vui lòng đợi một lúc';
    if (e.status >= 500) return 'Máy chủ đang bận, thử lại sau';
    return e.message;
  }
  if (e instanceof TypeError) return 'Không kết nối được máy chủ';
  return e instanceof Error ? e.message : String(e);
}

// ---- tên đăng nhập của chính mình (token không chứa tên, nên nhớ lại lúc đăng nhập)
const key = (userId: string) => `securechat.username.${userId}`;

export function rememberUsername(userId: string, username: string): void {
  try {
    localStorage.setItem(key(userId), username);
  } catch {
    /* trình duyệt chặn lưu: chỉ mất phần hiển thị tên */
  }
}
export function knownUsername(userId: string): string | undefined {
  try {
    return localStorage.getItem(key(userId)) ?? undefined;
  } catch {
    return undefined;
  }
}
export function forgetUsername(userId: string): void {
  try {
    localStorage.removeItem(key(userId));
  } catch {
    /* bỏ qua */
  }
}
