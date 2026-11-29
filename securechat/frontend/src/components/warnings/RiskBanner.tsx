import { useSettings } from '../../app/settings';
import type { StoredRisk } from '../../storage';
import { Icon } from '../ui/Icon';
import { notesForSent, notesForStored } from './riskText';

/**
 * Dải ở đáy bong bóng, chỉ khi người dùng bật chế độ cảnh báo. Tin nhận: cảnh báo đỏ/vàng (hoặc dòng
 * xám "chưa kiểm tra được"). Tin của mình (`mine`): chỉ dòng xám nhẹ. Không có gì thì không hiện gì.
 */
export function RiskBanner({
  risk,
  text,
  mine = false,
}: {
  risk?: StoredRisk;
  text?: string | null;
  mine?: boolean;
}) {
  const enabled = useSettings((s) => s.aiEnabled);
  const notes = !enabled ? [] : mine ? notesForSent(risk, text) : notesForStored(risk, text);
  if (notes.length === 0) return null;
  return (
    <ul className="risk-notes" aria-label="Cảnh báo an toàn">
      {notes.map((n) => (
        <li key={n.text} className={`risk risk-${n.kind}`}>
          <Icon name={n.kind} size={13} />
          <span>{n.text}</span>
        </li>
      ))}
    </ul>
  );
}
