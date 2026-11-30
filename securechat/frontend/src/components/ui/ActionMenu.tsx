import { useEffect, useId, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';

export interface ActionItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  onSelect(): void;
}

/**
 * Nút "⋯" mở một menu nhỏ. Đóng khi bấm ra ngoài hoặc nhấn Escape. Dùng cho đoạn chat (danh sách)
 * và cho từng tin (phòng chat).
 */
export function ActionMenu({
  label,
  items,
  className = '',
}: {
  label: string;
  items: ActionItem[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <span
      ref={wrap}
      className={`action-menu ${open ? 'open' : ''} ${className}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className="action-menu-btn"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          // Nút nằm trong liên kết của hàng danh sách chat: không để bấm vào đây mở cuộc trò chuyện.
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <Icon name="more" size={18} />
      </button>
      {open && (
        <ul id={menuId} className="action-menu-list" role="menu">
          {items.map((it) => (
            <li key={it.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={it.danger ? 'danger' : ''}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  it.onSelect();
                }}
              >
                {it.icon && <Icon name={it.icon} size={16} />}
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
