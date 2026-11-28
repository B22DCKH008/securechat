import { useState } from 'react';
import { passwordErrorText } from '../../features/auth/account';
import type { ApiClient } from '../../transport/rest';
import { Modal } from './Modal';
import { PasswordField } from './PasswordField';
import { RecoveryCodeHint, RecoveryCodeView } from './RecoveryCodeView';

export type RecoveryCodeApi = Pick<ApiClient, 'newRecoveryCode'>;

/** Tạo mã khôi phục mới (cần mật khẩu hiện tại). Mã cũ hết hiệu lực ngay. */
export function RecoveryCodeDialog({ api, onClose }: { api: RecoveryCodeApi; onClose(): void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  if (code)
    return (
      <Modal title="Mã khôi phục mới" onClose={onClose} onSubmit={onClose}>
        <RecoveryCodeView code={code} />
        <RecoveryCodeHint />
        <button type="submit" className="primary">
          Tôi đã lưu mã
        </button>
      </Modal>
    );

  const submit = async () => {
    if (!password) return setError('Nhập mật khẩu hiện tại');
    setBusy(true);
    setError(null);
    try {
      setCode(await api.newRecoveryCode(password));
    } catch (e) {
      setError(passwordErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Tạo mã khôi phục mới" onClose={onClose} onSubmit={() => void submit()}>
      <p className="dialog-hint">
        Mã khôi phục giúp bạn đặt lại mật khẩu khi quên. Tạo mã mới thì mã cũ không dùng được nữa.
      </p>
      <PasswordField
        label="Mật khẩu hiện tại"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        autoFocus
      />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          Hủy
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Đang tạo…' : 'Tạo mã'}
        </button>
      </div>
    </Modal>
  );
}
