import { useState, type FormEvent } from 'react';
import {
  normalizeRecoveryCode,
  recoverErrorText,
  validateRecoveryCode,
} from '../../features/auth/account';
import { validatePassword, validateUsername } from '../../features/auth/validation';
import type { ApiClient } from '../../transport/rest';
import { PasswordField } from './PasswordField';
import { RecoveryCodeView } from './RecoveryCodeView';

export type RecoverApi = Pick<ApiClient, 'recover'>;

interface Props {
  api: RecoverApi;
  initialUsername?: string;
  onBack(): void;
  /** Đặt lại xong và người dùng đã lưu mã mới: quay về đăng nhập với tên này. */
  onDone(username: string): void;
}

/** Quên mật khẩu: tên đăng nhập + mã khôi phục 6 số + mật khẩu mới. */
export function RecoverForm({ api, initialUsername = '', onBack, onDone }: Props) {
  const [username, setUsername] = useState(initialUsername);
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);

  const uErr = validateUsername(username);
  const cErr = validateRecoveryCode(code);
  const nErr = validatePassword(next);
  const aErr = again === next ? null : 'Mật khẩu nhập lại không khớp';

  if (newCode)
    return (
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          onDone(username);
        }}
      >
        <h2>Đã đặt lại mật khẩu</h2>
        <p className="dialog-hint">
          Mã khôi phục cũ đã hết hiệu lực. Đây là <strong>mã mới</strong>, hãy lưu lại cho lần sau.
          Mọi thiết bị đã bị đăng xuất.
        </p>
        <RecoveryCodeView code={newCode} />
        <button type="submit" className="primary">
          Tôi đã lưu mã, đăng nhập
        </button>
      </form>
    );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (uErr || cErr || nErr || aErr) return;
    setBusy(true);
    setError(null);
    try {
      setNewCode(
        await api.recover({
          username,
          recoveryCode: normalizeRecoveryCode(code),
          newPassword: next,
        }),
      );
    } catch (e2) {
      setError(recoverErrorText(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={(e) => void submit(e)} noValidate>
      <h2>Quên mật khẩu</h2>
      <p className="dialog-hint">Nhập mã khôi phục 6 số bạn đã lưu khi đăng ký.</p>
      <label>
        Tên đăng nhập
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
        />
      </label>
      {touched && uErr && <p className="field-error">{uErr}</p>}
      <label>
        Mã khôi phục
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={9}
          placeholder="123 456"
          className="code-input"
        />
      </label>
      {touched && cErr && <p className="field-error">{cErr}</p>}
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
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Đang xử lý…' : 'Đặt lại mật khẩu'}
      </button>
      <button type="button" className="link" onClick={onBack}>
        Quay lại đăng nhập
      </button>
    </form>
  );
}
