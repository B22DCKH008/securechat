import { useState } from 'react';
import { useFriends } from '../../features/contacts/friends';
import { Icon } from '../ui/Icon';

/**
 * Nút kết bạn ở đầu phòng chat 1:1, theo quan hệ hiện tại với người kia:
 *  - chưa là bạn: "Kết bạn" (gửi lời mời);
 *  - mình đã gửi lời mời: "Đã gửi lời mời" (không bấm được);
 *  - người kia đã gửi lời mời cho mình: "Chấp nhận lời mời";
 *  - đã là bạn, hoặc danh sách bạn chưa tải xong: không hiện gì.
 * Kết bạn giúp tầng cảnh báo ngữ cảnh bớt nghi ngờ người này (chỉ tin người đã là bạn và đã nhắn đủ lâu).
 */
export function AddFriendButton({ peerId }: { peerId: string }) {
  const loaded = useFriends((s) => s.loaded);
  const relation = useFriends((s) => s.relation(peerId));
  const request = useFriends((s) => s.request);
  const accept = useFriends((s) => s.accept);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  if (!loaded || relation === 'friend') return null;

  if (relation === 'outgoing')
    return (
      <span className="strip-btn strip-btn-done" role="status">
        <Icon name="check" size={14} />
        Đã gửi lời mời kết bạn
      </span>
    );

  const incoming = relation === 'incoming';
  const run = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      await (incoming ? accept(peerId) : request(peerId));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="strip-btn" disabled={busy} onClick={() => void run()}>
        <Icon name="userPlus" size={14} />
        {incoming ? 'Chấp nhận lời mời kết bạn' : 'Kết bạn'}
      </button>
      {err && <span className="field-error">{err}</span>}
    </>
  );
}
