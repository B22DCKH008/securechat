/**
 * Nhớ thời điểm người dùng chấp nhận khóa mới của một người (mã an toàn đã thay đổi), để tầng cảnh báo biết
 * "người này vừa đổi thiết bị/khóa". Chỉ lưu trên máy này (localStorage), theo từng tài khoản, không gửi đi đâu.
 * Là một tín hiệu mềm: không có bản ghi thì coi như chưa đổi khóa gần đây.
 */
const key = (me: string) => `securechat.keychange.${me}`;
const DAY_MS = 24 * 3600 * 1000;

function read(me: string): Record<string, number> {
  try {
    const raw = globalThis.localStorage?.getItem(key(me));
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function recordKeyChange(me: string, peerId: string, at: number = Date.now()): void {
  try {
    const m = read(me);
    m[peerId] = at;
    globalThis.localStorage?.setItem(key(me), JSON.stringify(m));
  } catch {
    /* localStorage bị chặn: bỏ qua */
  }
}

export function keyChangedWithin(
  me: string,
  peerId: string,
  days: number,
  now: number = Date.now(),
): boolean {
  const at = read(me)[peerId];
  return typeof at === 'number' && now - at >= 0 && now - at <= days * DAY_MS;
}

export function forgetKeyChanges(me: string): void {
  try {
    globalThis.localStorage?.removeItem(key(me));
  } catch {
    /* bỏ qua */
  }
}
