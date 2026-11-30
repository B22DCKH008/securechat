import { useId, useState, type FormEvent } from 'react';
import { api } from '../app/services';
import { RecoverForm } from '../components/account/RecoverForm';
import { Icon } from '../components/ui/Icon';
import { LogoMark, Wordmark } from '../components/ui/Logo';
import { useAuth } from '../features/auth/authStore';
import { validatePassword, validateUsername } from '../features/auth/validation';

export function LoginPage() {
  const { login, register, busy, error } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [notice, setNotice] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState(false);
  const pwId = useId();

  const uErr = validateUsername(username);
  const pErr = mode === 'register' ? validatePassword(password) : password ? null : 'Nhập mật khẩu';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (uErr || pErr) return;
    setNotice(null);
    void (mode === 'login' ? login : register)({ username, password });
  };

  const brand = (
    <div className="brand">
      <div className="brand-tile">
        <LogoMark size={44} variant="onAccent" />
      </div>
      <h1>
        <Wordmark />
      </h1>
      <p>
        Nhắn tin riêng tư: chỉ bạn và người nhận đọc được, có cảnh báo lừa đảo ngay trên máy bạn.
      </p>
    </div>
  );

  if (mode === 'recover')
    return (
      <main className="auth">
        {brand}
        <RecoverForm
          api={api}
          initialUsername={username}
          onBack={() => setMode('login')}
          onDone={(u) => {
            setUsername(u);
            setPassword('');
            setTouched(false);
            setNotice('Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới.');
            setMode('login');
          }}
        />
      </main>
    );

  return (
    <main className="auth">
      {brand}
      <form className="card" onSubmit={submit} noValidate>
        <h2>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</h2>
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
        <div className="field">
          <label htmlFor={pwId}>Mật khẩu</label>
          <span className="password">
            <input
              id={pwId}
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} />
            </button>
          </span>
        </div>
        {touched && pErr && <p className="field-error">{pErr}</p>}
        {mode === 'login' && (
          <button
            type="button"
            className="link forgot-link"
            onClick={() => {
              setNotice(null);
              setMode('recover');
            }}
          >
            Quên mật khẩu?
          </button>
        )}
        {notice && !error && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Đang xử lý…' : mode === 'login' ? 'Đăng nhập' : 'Đăng ký'}
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setNotice(null);
            setMode(mode === 'login' ? 'register' : 'login');
          }}
        >
          {mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}
        </button>
      </form>
    </main>
  );
}
