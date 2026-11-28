import type { StoredRisk } from '../../storage';
import { Icon } from '../ui/Icon';
import { notesForStored } from './riskText';

/** Dải cảnh báo gắn ở đáy bong bóng tin nhận được. Không có gì đáng cảnh báo thì không hiện gì. */
export function RiskBanner({ risk }: { risk?: StoredRisk }) {
  const notes = notesForStored(risk);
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
