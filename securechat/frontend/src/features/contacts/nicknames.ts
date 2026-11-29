import { create } from 'zustand';

/**
 * Tên gợi nhớ do CHÍNH người dùng đặt cho từng người (backend chưa trả tên hiển thị). Chỉ lưu trên trình
 * duyệt này, theo từng tài khoản, không gửi lên server; bị xóa cùng lịch sử khi đăng xuất.
 */
export const MAX_NICKNAME = 40;
const key = (me: string) => `securechat.nicknames.${me}`;

function read(me: string): Record<string, string> {
  try {
    const raw = globalThis.localStorage?.getItem(key(me));
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).filter(
        (e): e is [string, string] => typeof e[1] === 'string' && e[1].length > 0,
      ),
    );
  } catch {
    return {};
  }
}

/** Chuẩn hóa tên: bỏ khoảng trắng thừa, cắt còn MAX_NICKNAME ký tự. Chuỗi rỗng = xóa tên. */
export function cleanNickname(s: string): string {
  return [...s.replace(/\s+/g, ' ').trim()].slice(0, MAX_NICKNAME).join('');
}

interface NicknameState {
  me: string | null;
  names: Record<string, string>;
  load(me: string): void;
  setName(peerId: string, name: string): void;
  clear(me: string): void;
}

export const useNicknames = create<NicknameState>((set, get) => ({
  me: null,
  names: {},
  load(me) {
    if (get().me !== me) set({ me, names: read(me) });
  },
  setName(peerId, name) {
    const me = get().me;
    if (!me) return;
    const names = { ...get().names };
    const clean = cleanNickname(name);
    if (clean) names[peerId] = clean;
    else delete names[peerId];
    set({ names });
    try {
      globalThis.localStorage?.setItem(key(me), JSON.stringify(names));
    } catch {
      /* localStorage bị chặn: tên chỉ giữ đến khi tải lại trang */
    }
  },
  clear(me) {
    try {
      globalThis.localStorage?.removeItem(key(me));
    } catch {
      /* bỏ qua */
    }
    if (get().me === me) set({ names: {} });
  },
}));

/** Tên của một người trong phiên hiện tại (undefined nếu chưa đặt). Phiên nạp danh sách khi bắt đầu. */
export function useNickname(peerId: string | undefined): string | undefined {
  return useNicknames((s) => (peerId ? s.names[peerId] : undefined));
}
