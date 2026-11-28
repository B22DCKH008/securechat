import { useEffect, useId, useRef, useState } from 'react';
import { useSettings, type ThemeChoice } from '../../app/settings';
import { Icon, type IconName } from './Icon';

const THEMES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: 'system', label: 'Theo máy', icon: 'monitor' },
  { value: 'light', label: 'Sáng', icon: 'sun' },
  { value: 'dark', label: 'Tối', icon: 'moon' },
];

/** Nút tài khoản: chọn giao diện sáng/tối và đăng xuất. */
export function AccountMenu({ onLogout }: { onLogout(): void }) {
  const { theme, setTheme } = useSettings();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const labelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div
      className="menu-wrap"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="icon-btn"
        aria-label="Tài khoản và giao diện"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="user" />
      </button>
      {open && (
        <div className="menu">
          <p className="menu-label" id={labelId}>
            Giao diện
          </p>
          <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
            {THEMES.map((t) => (
              <label key={t.value}>
                <input
                  type="radio"
                  name="theme"
                  value={t.value}
                  checked={theme === t.value}
                  onChange={() => setTheme(t.value)}
                />
                <Icon name={t.icon} size={18} />
                {t.label}
              </label>
            ))}
          </div>
          <button type="button" className="menu-item" onClick={onLogout}>
            <Icon name="logout" />
            Đăng xuất
          </button>
        </div>
      )}
    </div>
  );
}
