import { Icon } from '../ui/Icon';

export interface TrashItem {
  id: string;
  title: string;
  /** Ví dụ "Còn 1 ngày 20 giờ". */
  timeLeft: string;
}

/**
 * Thùng rác của danh sách chat: các đoạn chat đã xóa ở phía mình, còn khôi phục được cho tới khi hết hạn
 * (tự xóa vĩnh viễn). Chỉ ở máy này; người kia không biết gì.
 */
export function TrashPanel({
  items,
  days,
  onRestore,
  onDeleteForever,
  onBack,
}: {
  items: TrashItem[];
  days: number;
  onRestore(id: string): void;
  onDeleteForever(id: string, title: string): void;
  onBack(): void;
}) {
  return (
    <div className="trash-panel">
      <div className="trash-head">
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Quay lại danh sách chat"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <h2>Thùng rác</h2>
      </div>
      <p className="trash-hint">
        Đoạn chat trong thùng rác tự xóa vĩnh viễn sau {days} ngày (chỉ khi ứng dụng đang mở). Nếu
        người kia nhắn tiếp, đoạn chat sẽ tự quay lại danh sách.
      </p>
      {items.length === 0 ? (
        <p className="empty">Thùng rác trống.</p>
      ) : (
        <ul className="trash-list">
          {items.map((it) => (
            <li key={it.id}>
              <span className="trash-main">
                <span className="trash-title">{it.title}</span>
                <span className="trash-left">{it.timeLeft}</span>
              </span>
              <span className="trash-actions">
                <button type="button" className="link" onClick={() => onRestore(it.id)}>
                  Khôi phục
                </button>
                <button
                  type="button"
                  className="link danger-link"
                  onClick={() => onDeleteForever(it.id, it.title)}
                >
                  Xóa ngay
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
