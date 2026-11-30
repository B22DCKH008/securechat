import { useEffect, useState } from 'react';
import type { KeyState, Session } from '../../app/session';
import { confirmDialog } from '../ui/confirm';

export const RECLAIM_TITLE = 'Dùng tài khoản này trên máy này?';
export const RECLAIM_MESSAGE =
  '• Máy này sẽ đăng ký lại khóa của nó; tin MỚI sẽ đọc được ở đây.\n' +
  '• Trình duyệt/thiết bị kia sẽ không nhận được phiên mới nữa (nó sẽ thấy cảnh báo này).\n' +
  '• Tin đã gửi cho bộ khóa ở nơi kia vẫn chỉ đọc được ở nơi kia.\n' +
  '• Người chat với bạn sẽ thấy mã an toàn của bạn thay đổi.';

/**
 * Khóa trên server là của bản cài đặt khác (cùng tài khoản đăng nhập ở trình duyệt/địa chỉ khác).
 * Đăng xuất thường GIỮ khóa nên "đăng nhập lại" không gỡ được tình trạng này: phải chủ động chọn
 * dùng tiếp ở máy này (đăng ký lại khóa) hoặc chuyển sang nơi kia.
 */
export function KeyStateBanner({
  session,
}: {
  session: Pick<Session, 'keyState' | 'onKeyState' | 'reclaimKeys'>;
}) {
  const [state, setState] = useState<KeyState>(session.keyState());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setState(session.keyState());
    return session.onKeyState(setState);
  }, [session]);
  if (state !== 'replaced') return null;

  const reclaim = async () => {
    const ok = await confirmDialog({
      title: RECLAIM_TITLE,
      message: RECLAIM_MESSAGE,
      confirmLabel: 'Dùng trên máy này',
    });
    if (!ok) return;
    setBusy(true);
    setError(undefined);
    try {
      await session.reclaimKeys();
    } catch (e) {
      setError(`Không đăng ký lại được khóa: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="banner banner-danger" role="alert">
      <strong>Tài khoản này đang dùng khóa của một trình duyệt hoặc thiết bị khác.</strong> Tin mới
      gửi cho bạn sẽ không đọc được ở đây cho đến khi bạn chọn dùng tài khoản trên máy này.
      <button type="button" disabled={busy} onClick={() => void reclaim()}>
        {busy ? 'Đang đăng ký lại khóa…' : 'Dùng tài khoản trên máy này'}
      </button>
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}
