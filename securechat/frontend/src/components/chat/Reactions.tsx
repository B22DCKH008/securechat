import { useState } from 'react';
import { Icon } from '../ui/Icon';
import { QUICK_REACTIONS, type ReactionOp } from '../../features/messages/content';
import type { ReactionSummary } from '../../features/messages/timeline';

interface Props {
  reactions: ReactionSummary[];
  /** Không có => chỉ hiển thị (vd. tin chưa được server nhận). */
  onReact?(emoji: string, op: ReactionOp): void;
}

export function Reactions({ reactions, onReact }: Props) {
  const [open, setOpen] = useState(false);
  const mine = reactions.find((r) => r.mine)?.emoji;
  const react = (emoji: string) => {
    onReact?.(emoji, emoji === mine ? 'remove' : 'add');
    setOpen(false);
  };
  if (!onReact && reactions.length === 0) return null;
  return (
    <div className="reactions">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          className={`chip ${r.mine ? 'chip-mine' : ''}`}
          aria-pressed={r.mine}
          aria-label={`${r.emoji} ${r.count}`}
          disabled={!onReact}
          onClick={() => react(r.emoji)}
        >
          {r.emoji} {r.count}
        </button>
      ))}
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
