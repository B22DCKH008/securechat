import { create } from 'zustand';

const KEY = 'securechat.settings';

/** 'system' = theo cài đặt sáng/tối của hệ điều hành hoặc trình duyệt. */
export type ThemeChoice = 'system' | 'light' | 'dark';

interface Persisted {
  aiEnabled: boolean;
  theme: ThemeChoice;
}

const DEFAULTS: Persisted = { aiEnabled: true, theme: 'system' };

function load(): Persisted {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) {
      const p = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Persisted>) };
      if (!['system', 'light', 'dark'].includes(p.theme)) p.theme = 'system';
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
}

/** Cài đặt cục bộ của người dùng (chỉ lưu trong trình duyệt này). */
export const useSettings = create<SettingsState>((set, get) => {
  const save = () => {
    try {
      const { aiEnabled, theme } = get();
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ aiEnabled, theme }));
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
  };
});

/** Ghi lựa chọn lên <html data-theme>; 'system' thì bỏ thuộc tính để CSS theo prefers-color-scheme. */
export function applyTheme(theme: ThemeChoice, root: HTMLElement = document.documentElement): void {
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
}
