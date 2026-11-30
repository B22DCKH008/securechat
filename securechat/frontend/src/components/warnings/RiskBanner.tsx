import { useSettings } from '../../app/settings';
import type { StoredRisk } from '../../storage';
import { Icon } from '../ui/Icon';
import { notesForSent, notesForStored, type RiskNote } from './riskText';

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
 * Cảnh báo của tin NHẬN, chia làm hai loại:
 *  - `alerts`: cảnh báo thật (đỏ/vàng). Chỉ hiện MỘT dấu cảnh báo nhỏ cạnh bong bóng (`RiskFlag`); bấm vào
 *    mới mở câu đầy đủ ở đáy bong bóng (`RiskBanner`).
 *  - `infos`: dòng xám nhẹ ("Chưa kiểm tra được tin này"), hiện sẵn.
 * Chỉ khi người dùng bật chế độ cảnh báo. Tin của mình dùng `SentRiskNote`.
 */
export function useReceivedNotes(risk?: StoredRisk, text?: string | null) {
  const enabled = useSettings((s) => s.aiEnabled);
  const notes = enabled ? notesForStored(risk, text) : [];
  return {
    alerts: notes.filter((n) => n.kind !== 'info'),
    infos: notes.filter((n) => n.kind === 'info'),
  };
}

/** Dấu cảnh báo nhỏ cạnh bong bóng; đỏ nếu có cảnh báo nặng, vàng nếu chỉ có cảnh báo nhẹ. */
export function RiskFlag({
  alerts,
  open,
  onToggle,
}: {
  alerts: RiskNote[];
  open: boolean;
  onToggle(): void;
}) {
  if (alerts.length === 0) return null;
  const kind = alerts.some((n) => n.kind === 'danger') ? 'danger' : 'warning';
  return (
    <button
      type="button"
      className={`risk-flag risk-flag-${kind}`}
      aria-expanded={open}
      aria-label={open ? 'Ẩn cảnh báo' : 'Có cảnh báo, bấm để xem'}
      title={open ? 'Ẩn cảnh báo' : 'Có cảnh báo, bấm để xem'}
      onClick={onToggle}
    >
      <Icon name={kind} size={15} />
    </button>
  );
}

/** Phần chữ cảnh báo ở đáy bong bóng tin nhận: dòng xám luôn hiện; cảnh báo đỏ/vàng chỉ hiện khi `open`. */
export function RiskBanner({
  alerts,
  infos,
  open,
}: {
  alerts: RiskNote[];
  infos: RiskNote[];
  open: boolean;
}) {
  const shown = open ? [...alerts, ...infos] : infos;
  if (shown.length === 0) return null;
  return (
    <ul className="risk-notes" aria-label="Cảnh báo an toàn">
      {shown.map((n) => (
        <li key={n.text} className={`risk risk-${n.kind}`}>
          <Icon name={n.kind} size={11} />
          <span>{n.text}</span>
        </li>
      ))}
    </ul>
  );
}
