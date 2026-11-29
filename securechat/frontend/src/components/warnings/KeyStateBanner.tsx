import { useEffect, useState } from 'react';
import type { KeyState, Session } from '../../app/session';

export function KeyStateBanner({ session }: { session: Pick<Session, 'keyState' | 'onKeyState'> }) {
  const [state, setState] = useState<KeyState>(session.keyState());
  useEffect(() => {
    setState(session.keyState());
    return session.onKeyState(setState);
  }, [session]);
  if (state !== 'replaced') return null;
  return (
    <div className="banner banner-danger" role="alert">
      Tài khoản này vừa được đăng nhập trên thiết bị khác. Thiết bị này không còn nhận được phiên
      mới. Đăng xuất rồi đăng nhập lại nếu muốn tiếp tục dùng ở đây.
    </div>
  );
}
