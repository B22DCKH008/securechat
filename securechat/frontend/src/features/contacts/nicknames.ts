import { create } from 'zustand';

/**
 * Tên gợi nhớ do CHÍNH người dùng đặt cho từng người. Lưu theo TÀI KHOẢN trên server (chỉ chủ tài khoản
 * đọc được) nên đăng nhập ở thiết bị khác vẫn thấy; localStorage chỉ là bản đệm để hiện ngay khi mở app.
 * Lưu ý: server đọc được tên gợi nhớ (không mã hóa đầu-cuối), đánh đổi để đồng bộ giữa các thiết bị.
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
    void remote?.setNickname(peerId, clean).catch((e: Error) => {
      console.warn('[nicknames] không lưu được lên server:', e.message);
    });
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

interface NicknameRemote {
  nicknames(): Promise<Record<string, string>>;
  setNickname(userId: string, nickname: string): Promise<void>;
}
let remote: NicknameRemote | null = null;

/**
 * Gọi khi bắt đầu phiên: lấy tên từ server (server là nguồn chính). Tên chỉ có trên máy này (từ trước khi
 * có đồng bộ) được đẩy lên server một lần để không bị mất.
 */
export async function syncNicknames(me: string, api: NicknameRemote): Promise<void> {
  remote = api;
  const server = await api.nicknames();
  const local = read(me);
  for (const [id, name] of Object.entries(local)) {
    if (!(id in server)) {
      server[id] = name;
      await api.setNickname(id, name).catch(() => undefined);
    }
  }
  writeNicknames(me, server);
}

/** Dừng đồng bộ (đăng xuất). */
export function detachNicknames(): void {
  remote = null;
}

/** Đọc / ghi đè toàn bộ tên gợi nhớ của một tài khoản (dùng cho sao lưu và khôi phục). */
export const readNicknames = read;
export function writeNicknames(me: string, names: Record<string, string>): void {
  try {
    globalThis.localStorage?.setItem(key(me), JSON.stringify(names));
  } catch {
    /* bỏ qua */
  }
  if (useNicknames.getState().me === me) useNicknames.setState({ names: { ...names } });
}

/** Tên của một người trong phiên hiện tại (undefined nếu chưa đặt). Phiên nạp danh sách khi bắt đầu. */
export function useNickname(peerId: string | undefined): string | undefined {
  return useNicknames((s) => (peerId ? s.names[peerId] : undefined));
}
