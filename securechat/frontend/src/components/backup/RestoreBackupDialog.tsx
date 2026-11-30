import { useId, useState } from 'react';
import { Modal } from '../account/Modal';
import { confirmDialog } from '../ui/confirm';

interface Props {
  error?: string;
  onAnswer(passphrase: string | null): void;
}

/**
 * Hiện khi đăng nhập trên trình duyệt chưa có khóa (trình duyệt/địa chỉ mới, dữ liệu đã bị xóa) mà
 * server có bản sao lưu mã hóa. Khôi phục => giữ nguyên khóa + đọc lại toàn bộ lịch sử.
 */
export function RestoreBackupDialog({ error, onAnswer }: Props) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <Modal
      title="Lấy lại tin nhắn cũ"
      onClose={() => undefined}
      onSubmit={() => {
        if (!pass) return;
        setBusy(true);
        onAnswer(pass);
      }}
    >
      <p className="dialog-hint">
        Bạn đã bật sao lưu trước đây. Nhập mật khẩu sao lưu để xem lại tin nhắn cũ trên máy này.
      </p>
      <div className="field">
        <label htmlFor={id}>Mật khẩu sao lưu</label>
        <input
          id={id}
          type="password"
          autoComplete="off"
          value={pass}
          autoFocus
          onChange={(e) => setPass(e.target.value)}
        />
      </div>
      {error && <p className="field-error">{error}</p>}
      <div className="dialog-actions">
        <button
          type="button"
          onClick={() => {
            void confirmDialog({
              title: 'Không lấy lại tin nhắn cũ?',
              message:
                'Bạn sẽ bắt đầu lại với tin nhắn trống trên máy này, và không xem lại được tin cũ ở đây. Người đang chat với bạn sẽ thấy thông báo "mã an toàn đã thay đổi".',
              confirmLabel: 'Bắt đầu lại',
              danger: true,
            }).then((ok) => ok && onAnswer(null));
          }}
        >
          Bỏ qua
        </button>
        <button type="submit" className="primary" disabled={busy || !pass}>
          {busy ? 'Đang lấy lại…' : 'Lấy lại tin nhắn'}
        </button>
      </div>
    </Modal>
  );
}
