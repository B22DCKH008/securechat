import { useSettings } from '../../app/settings';
import type { StoredRisk } from '../../storage';
import { Icon } from '../ui/Icon';
import { notesForStored } from './riskText';

/**
 * Dải cảnh báo đỏ gắn ở đáy bong bóng tin nhận được, chỉ khi người NHẬN bật chế độ cảnh báo.
 * Không có gì đáng cảnh báo thì không hiện gì.
 */
export function RiskBanner({ risk, text }: { risk?: StoredRisk; text?: string | null }) {
  const enabled = useSettings((s) => s.aiEnabled);
  const notes = enabled ? notesForStored(risk, text) : [];
  if (notes.length === 0) return null;
  return (
    <ul className="risk-notes" aria-label="Cảnh báo an toàn">
      {notes.map((n) => (
        <li key={n.text} className={`risk risk-${n.kind}`}>
          <Icon name={n.kind} size={16} />
          <span>{n.text}</span>
        </li>
      ))}
    </ul>
  );
}
