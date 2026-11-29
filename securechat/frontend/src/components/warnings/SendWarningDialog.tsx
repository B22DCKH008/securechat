import { Icon } from '../ui/Icon';
import type { RiskNote } from './riskText';

interface Props {
  notes: RiskNote[];
  onCancel(): void;
  onSend(): void;
}

/** Hỏi lại trước khi gửi tin có thông tin nhạy cảm. Chỉ là cảnh báo: người dùng vẫn có thể gửi. */
export function SendWarningDialog({ notes, onCancel, onSend }: Props) {
  return (
    <div className="overlay" role="presentation">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="warn-title">
        <span className="dialog-icon">
          <Icon name="danger" size={24} />
        </span>
        <h2 id="warn-title">Tin nhắn có thông tin nhạy cảm</h2>
        <ul>
          {notes.map((n) => (
            <li key={n.text} className={`risk risk-${n.kind}`}>
              <Icon name={n.kind} size={16} />
              <span>{n.text}</span>
            </li>
          ))}
        </ul>
        <p className="dialog-hint">Bạn có chắc muốn gửi tin này không?</p>
        <div className="dialog-actions">
          <button type="button" onClick={onSend}>
            Vẫn gửi
          </button>
          <button type="button" className="primary" autoFocus onClick={onCancel}>
            Sửa lại
          </button>
        </div>
      </div>
    </div>
  );
}
