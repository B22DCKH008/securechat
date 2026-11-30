import { useState } from 'react';
import { Icon } from '../ui/Icon';

export interface PinnedItem {
  id: string;
  /** Một dòng xem trước của tin (đã rút gọn). */
  preview: string;
}

/**
 * Thanh "Tin đã ghim" ở đầu phòng chat (chỉ của máy mình). Bấm vào thì nhảy tới tin đó; nếu có nhiều tin ghim thì
 * mỗi lần bấm chuyển sang tin kế tiếp. Nút "x" để bỏ ghim tin đang hiện.
 */
export function PinnedBar({
  items,
  onJump,
  onUnpin,
}: {
  items: PinnedItem[];
  onJump(id: string): void;
  onUnpin(id: string): void;
}) {
  // Tin ghim gần nhất hiện trước; mỗi lần bấm đi tiếp theo vòng.
  const [cursor, setCursor] = useState(0);
  if (items.length === 0) return null;
  const ordered = [...items].reverse();
  const cur = ordered[cursor % ordered.length]!;
  return (
    <div className="pinned-bar" role="region" aria-label="Tin đã ghim">
      <button
        type="button"
        className="pinned-main"
        onClick={() => {
          onJump(cur.id);
          setCursor((c) => (c + 1) % ordered.length);
        }}
        title="Nhảy tới tin đã ghim"
      >
        <Icon name="pin" size={14} />
        <span className="pinned-label">
          Tin đã ghim
          {ordered.length > 1 ? ` (${(cursor % ordered.length) + 1}/${ordered.length})` : ''}
        </span>
        <span className="pinned-text">{cur.preview}</span>
      </button>
      <button
        type="button"
        className="pinned-x"
        aria-label="Bỏ ghim tin này"
        title="Bỏ ghim tin này"
        onClick={() => {
          onUnpin(cur.id);
          setCursor(0);
        }}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
