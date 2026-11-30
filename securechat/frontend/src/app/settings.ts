import { create } from 'zustand';

const KEY = 'securechat.settings';

/** 'system' = theo cài đặt sáng/tối của hệ điều hành hoặc trình duyệt. */
export type ThemeChoice = 'system' | 'light' | 'dark';

/** Hình nền khung chat ('default' = nền chấm theo sáng/tối). Chỉ là CSS, không tải ảnh ngoài. */
export const CHAT_BGS = ['default', 'stars', 'ocean', 'sunset', 'sunrise', 'meadow'] as const;
export type ChatBg = (typeof CHAT_BGS)[number];

/** Cột danh sách chat nằm bên nào của màn hình (mặc định: bên phải). */
export type ListSide = 'left' | 'right';

interface Persisted {
  aiEnabled: boolean;
  theme: ThemeChoice;
  chatBg: ChatBg;
  listSide: ListSide;
}

const DEFAULTS: Persisted = {
  aiEnabled: true,
  theme: 'system',
  chatBg: 'default',
  listSide: 'right',
};

function load(): Persisted {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const p = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Persisted>) };
      if (!['system', 'light', 'dark'].includes(p.theme)) p.theme = 'system';
      if (!CHAT_BGS.includes(p.chatBg)) p.chatBg = 'default';
      if (p.listSide !== 'left' && p.listSide !== 'right') p.listSide = DEFAULTS.listSide;
      return p;
    }
  } catch {
    /* localStorage bị chặn */
  }
  return { ...DEFAULTS };
}

interface SettingsState extends Persisted {
  setAiEnabled(v: boolean): void;
  setTheme(v: ThemeChoice): void;
  setChatBg(v: ChatBg): void;
  setListSide(v: ListSide): void;
}

/** Cài đặt cục bộ của người dùng (chỉ lưu trong trình duyệt này). */
export const useSettings = create<SettingsState>((set, get) => {
  const save = () => {
    try {
      const { aiEnabled, theme, chatBg, listSide } = get();
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ aiEnabled, theme, chatBg, listSide }));
    } catch {
      /* bỏ qua */
    }
  };
  return {
    ...load(),
    setAiEnabled(v) {
      set({ aiEnabled: v });
      save();
    },
    setTheme(v) {
      set({ theme: v });
      save();
    },
    setChatBg(v) {
      set({ chatBg: v });
      save();
    },
    setListSide(v) {
      set({ listSide: v });
      save();
    },
  };
});

/** Ghi lựa chọn lên <html data-theme>; 'system' thì bỏ thuộc tính để CSS theo prefers-color-scheme. */
export function applyTheme(theme: ThemeChoice, root: HTMLElement = document.documentElement): void {
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
}
