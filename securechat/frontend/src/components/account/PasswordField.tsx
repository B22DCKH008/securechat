import { useId, useState } from 'react';
import { Icon } from '../ui/Icon';

interface Props {
  label: string;
  value: string;
  onChange(v: string): void;
  autoComplete: 'current-password' | 'new-password';
  error?: string | null;
  autoFocus?: boolean;
}

/** Ô mật khẩu có nút hiện/ẩn; nút nằm ngoài nhãn để trình đọc màn hình đọc đúng tên ô. */
export function PasswordField({ label, value, onChange, autoComplete, error, autoFocus }: Props) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="password">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn"
          aria-label={show ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
          aria-pressed={show}
          onClick={() => setShow((v) => !v)}
        >
          <Icon name={show ? 'eyeOff' : 'eye'} />
        </button>
      </span>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}
