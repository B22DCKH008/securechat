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
      title="Khôi phục tin nhắn"
      onClose={() => undefined}
      onSubmit={() => {
        if (!pass) return;
        setBusy(true);
        onAnswer(pass);
      }}
    >
      <p className="dialog-hint">
        Trình duyệt này chưa có khóa mã hóa của bạn, nhưng tài khoản có một bản sao lưu. Nhập cụm
        mật khẩu sao lưu để khôi phục khóa và toàn bộ lịch sử chat.
      </p>
      <div className="field">
        <label htmlFor={id}>Cụm mật khẩu sao lưu</label>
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
              title: 'Bỏ qua khôi phục?',
              message:
                'Bỏ qua sẽ tạo khóa mới trên trình duyệt này: tin cũ không đọc được ở đây và người khác sẽ thấy mã an toàn của bạn thay đổi.',
              confirmLabel: 'Bỏ qua và tạo khóa mới',
              danger: true,
            }).then((ok) => ok && onAnswer(null));
          }}
        >
          Bỏ qua
        </button>
        <button type="submit" className="primary" disabled={busy || !pass}>
          {busy ? 'Đang khôi phục…' : 'Khôi phục'}
        </button>
      </div>
    </Modal>
  );
}
