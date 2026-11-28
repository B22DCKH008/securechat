import { useState } from 'react';
import { passwordErrorText } from '../../features/auth/account';
import { validatePassword } from '../../features/auth/validation';
import type { ApiClient } from '../../transport/rest';
import { Modal } from './Modal';
import { PasswordField } from './PasswordField';

export type ChangePasswordApi = Pick<ApiClient, 'changePassword'>;

/** Đổi mật khẩu: máy này vẫn đăng nhập, các thiết bị khác bị đăng xuất. */
export function ChangePasswordDialog({
  api,
  onClose,
}: {
  api: ChangePasswordApi;
  onClose(): void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const cErr = current ? null : 'Nhập mật khẩu hiện tại';
  const nErr =
    validatePassword(next) ?? (next === current ? 'Mật khẩu mới phải khác mật khẩu cũ' : null);
  const aErr = again === next ? null : 'Mật khẩu nhập lại không khớp';

  if (done)
    return (
      <Modal title="Đã đổi mật khẩu" onClose={onClose} onSubmit={onClose}>
        <p className="dialog-hint">
          Máy này vẫn đăng nhập. Các thiết bị khác đã bị đăng xuất và phải đăng nhập bằng mật khẩu
          mới.
        </p>
        <button type="submit" className="primary" autoFocus>
          Xong
        </button>
      </Modal>
    );

  const submit = async () => {
    setTouched(true);
    if (cErr || nErr || aErr) return;
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (e) {
      setError(passwordErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Đổi mật khẩu" onClose={onClose} onSubmit={() => void submit()}>
      <PasswordField
        label="Mật khẩu hiện tại"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
        error={touched ? cErr : null}
        autoFocus
      />
      <PasswordField
        label="Mật khẩu mới"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
        error={touched ? nErr : null}
      />
      <PasswordField
        label="Nhập lại mật khẩu mới"
        value={again}
        onChange={setAgain}
        autoComplete="new-password"
        error={touched ? aErr : null}
      />
      <p className="dialog-hint">Đổi xong, các thiết bị khác sẽ bị đăng xuất.</p>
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
          {busy ? 'Đang đổi…' : 'Đổi mật khẩu'}
        </button>
      </div>
    </Modal>
  );
}
