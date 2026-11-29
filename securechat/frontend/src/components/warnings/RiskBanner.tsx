import { useSettings } from '../../app/settings';
import type { StoredRisk } from '../../storage';
import { Icon } from '../ui/Icon';
import { notesForSent, notesForStored } from './riskText';

/**
 * Tin của mình: MỘT dòng chữ nhỏ, mờ, nằm NGOÀI bong bóng (ngay dưới), các ý nối bằng " · ".
 * Không đặt trong bong bóng để bong bóng ngắn ("alo") không bị giãn và câu chữ không bị bẻ nhiều dòng.
 */
export function SentRiskNote({ risk, text }: { risk?: StoredRisk; text?: string | null }) {
  const enabled = useSettings((s) => s.aiEnabled);
  const notes = enabled ? notesForSent(risk, text) : [];
  if (notes.length === 0) return null;
  const line = notes.map((n) => n.text).join(' · ');
  return (
    <div className="sent-note" role="note" title={line}>
      <Icon name="info" size={12} />
      <span>{line}</span>
    </div>
  );
}

/**
 * Dải ở đáy bong bóng tin NHẬN, chỉ khi người dùng bật chế độ cảnh báo: cảnh báo đỏ/vàng (hoặc dòng
 * xám "chưa kiểm tra được"). Không có gì thì không hiện gì. Tin của mình dùng `SentRiskNote`.
 */
export function RiskBanner({ risk, text }: { risk?: StoredRisk; text?: string | null }) {
  const enabled = useSettings((s) => s.aiEnabled);
  const notes = enabled ? notesForStored(risk, text) : [];
  if (notes.length === 0) return null;
  return (
    <ul className="risk-notes" aria-label="Cảnh báo an toàn">
      {notes.map((n) => (
        <li key={n.text} className={`risk risk-${n.kind}`}>
          <Icon name={n.kind} size={11} />
          <span>{n.text}</span>
        </li>
      ))}
    </ul>
  );
}
