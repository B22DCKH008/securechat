import { useState } from 'react';
import { Icon } from '../ui/Icon';
import { QUICK_REACTIONS, type ReactionOp } from '../../features/messages/content';
import type { ReactionSummary } from '../../features/messages/timeline';

interface Props {
  reactions: ReactionSummary[];
  /** Không có => chỉ hiển thị (vd. tin chưa được server nhận). */
  onReact?(emoji: string, op: ReactionOp): void;
}

/** Số loại emoji tối đa hiện trên góc tin; phần còn lại gộp vào con số tổng. */
export const MAX_SHOWN_REACTIONS = 3;

/**
 * Chọn emoji để hiện: nhiều lượt nhất trước (giữ thứ tự cũ khi bằng nhau), tối đa
 * MAX_SHOWN_REACTIONS loại, và emoji của chính mình luôn có mặt (để còn bấm gỡ được).
 */
export function pickShownReactions(reactions: ReactionSummary[]): ReactionSummary[] {
  const sorted = [...reactions].sort((a, b) => b.count - a.count);
  const shown = sorted.slice(0, MAX_SHOWN_REACTIONS);
  const mine = sorted.find((r) => r.mine);
  if (mine && !shown.includes(mine)) shown[shown.length - 1] = mine;
  return shown;
}

export function Reactions({ reactions, onReact }: Props) {
  const [open, setOpen] = useState(false);
  const mine = reactions.find((r) => r.mine)?.emoji;
  const react = (emoji: string) => {
    onReact?.(emoji, emoji === mine ? 'remove' : 'add');
    setOpen(false);
  };
  if (!onReact && reactions.length === 0) return null;
  const total = reactions.reduce((n, r) => n + r.count, 0);
  return (
    <div className="reactions">
      {reactions.length > 0 && (
        // Đè lên mép trên bong bóng (CSS), không chiếm hàng bên dưới. Tối đa 3 emoji + số tổng.
        <div
          className="reaction-chips"
          title={reactions.map((r) => `${r.emoji} ${r.count}`).join(' · ')}
        >
          {pickShownReactions(reactions).map((r) => (
            <button
              key={r.emoji}
              type="button"
              className={`chip ${r.mine ? 'chip-mine' : ''}`}
              aria-pressed={r.mine}
              aria-label={`${r.emoji} ${r.count}`}
              disabled={!onReact}
              onClick={() => react(r.emoji)}
            >
              {r.emoji}
            </button>
          ))}
          {total > 1 && (
            <span className="chip-count" aria-label={`${total} lượt thả cảm xúc`}>
              {total}
            </span>
          )}
        </div>
      )}
      {onReact && (
        <button
          type="button"
          className="chip chip-add"
          aria-label="Thả cảm xúc"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name="smile" size={22} />
        </button>
      )}
      {open && (
        <div className="reaction-picker" role="group" aria-label="Chọn cảm xúc">
          {QUICK_REACTIONS.map((e) => (
            <button
              key={e}
              type="button"
              className={`picker-emoji${e === mine ? ' picked' : ''}`}
              aria-label={e}
              onClick={() => react(e)}
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
