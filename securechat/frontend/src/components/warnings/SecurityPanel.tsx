import { useEffect, useState } from 'react';
import type { SafetyInfo } from '../../crypto';
import { Icon } from '../ui/Icon';

export interface SecurityChat {
  safetyInfo(conversationId: string): Promise<SafetyInfo | null>;
  trustPeer(conversationId: string, safetyNumber: string): Promise<void>;
  on(event: 'changed', fn: (e: { conversationId: string }) => void): () => void;
}

/** 60 chữ số thành các nhóm 5 để đọc đối chiếu. */
export const groupDigits = (s: string) => s.match(/.{1,5}/g)?.join(' ') ?? s;

/**
 * Mã an toàn của cuộc trò chuyện. Khi khóa của người kia đổi, hiện cảnh báo và chỉ tiếp tục sau khi
 * người dùng xác nhận đã đối chiếu qua một kênh KHÁC (gặp mặt, gọi điện) — server không đáng tin ở đây.
 */
export function SecurityPanel({
  chat,
  conversationId,
}: {
  chat: SecurityChat;
  conversationId: string;
}) {
  const [info, setInfo] = useState<SafetyInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let alive = true;
    // Tính mã an toàn tốn CPU: chỉ cập nhật state khi giá trị thật sự đổi.
    const load = () =>
      void chat.safetyInfo(conversationId).then(
        (next) =>
          alive &&
          setInfo((old) =>
            old?.current === next?.current && old?.pending === next?.pending ? old : next,
          ),
        (e: Error) => alive && setError(e.message),
      );
    load();
    const off = chat.on('changed', (e) => e.conversationId === conversationId && load());
    return () => {
      alive = false;
      off();
    };
  }, [chat, conversationId]);

  if (!info) return null;
  if (info.pending) {
    const pending = info.pending;
    return (
      <div className="banner banner-danger" role="alert">
        <strong>Mã an toàn đã thay đổi.</strong> Người này có thể đã đăng nhập lại trên thiết bị
        mới, hoặc có người đang chen vào giữa. Tin mới bị giữ lại cho đến khi bạn đối chiếu mã sau
        với họ qua kênh khác:
        <code className="safety-number">{groupDigits(pending)}</code>
        <button
          type="button"
          onClick={() =>
            void chat.trustPeer(conversationId, pending).then(
              () => setError(undefined),
              (e: Error) => setError(e.message),
            )
          }
        >
          Tôi đã đối chiếu, tin cậy khóa mới
        </button>
        {error && <p className="bubble-error">{error}</p>}
      </div>
    );
  }
  return (
    <div className="security">
      <button
        type="button"
        className="link"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="lock" size={14} />
        Mã an toàn
      </button>
      {open &&
        (info.current ? (
          <>
            <code className="safety-number">{groupDigits(info.current)}</code>
            <p className="muted small">Hai người phải thấy cùng một dãy số.</p>
          </>
        ) : (
          <p className="muted small">Mã sẽ có sau khi gửi hoặc nhận tin đầu tiên.</p>
        ))}
    </div>
  );
}
