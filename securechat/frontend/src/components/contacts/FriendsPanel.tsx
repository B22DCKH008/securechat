import { useState } from 'react';
import { Avatar } from '../ui/Avatar';
import type { FriendEntry, UserRef } from '../../transport/types';
import { useFriends } from '../../features/contacts/friends';
import { confirmDialog } from '../ui/confirm';
import { useNicknames } from '../../features/contacts/nicknames';
import { Icon } from '../ui/Icon';
import { FriendButton, UserSearch, type SearchApi } from './UserSearch';

interface Props {
  api: SearchApi;
  me: string;
  /** Mở chat 1:1 với người này. */
  onOpenChat(u: UserRef): void;
  online: Set<string>;
}

/** Cột "Bạn bè": tìm và kết bạn, lời mời nhận được / đã gửi, danh sách bạn bè. */
export function FriendsPanel({ api, me, onOpenChat, online }: Props) {
  const { friends, incoming, outgoing, accept, remove, loaded, error } = useFriends();
  const names = useNicknames((s) => s.names);
  const [busy, setBusy] = useState<string>();
  const run = (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    void fn().finally(() => setBusy(undefined));
  };

  const row = (f: FriendEntry, actions: React.ReactNode, sub?: string) => (
    <li key={f.userId} className="friend-row">
      <button type="button" className="result-main" onClick={() => onOpenChat(f)}>
        <Avatar
          userId={f.userId}
          name={names[f.userId] ?? f.username}
          size="sm"
          online={online.has(f.userId)}
        />
        <span className="result-text">
          <span className="result-name">{names[f.userId] ?? f.username}</span>
          <span className="result-sub">
            @{f.username}
            {sub ? ` · ${sub}` : ''}
          </span>
        </span>
      </button>
      <span className="friend-actions">{actions}</span>
    </li>
  );

  return (
    <div className="friends-panel">
      <UserSearch
        api={api}
        className="side-search"
        placeholder="Tìm người để kết bạn"
        ariaLabel="Tìm người để kết bạn"
        exclude={[me]}
        onPick={onOpenChat}
        action={(u) => <FriendButton userId={u.userId} />}
      />
      {error && <p className="field-error side-error">{error}</p>}

      {incoming.length > 0 && (
        <section>
          <h3 className="friends-heading">Lời mời kết bạn ({incoming.length})</h3>
          <ul className="friend-list">
            {incoming.map((f) =>
              row(
                f,
                <>
                  <button
                    type="button"
                    className="friend-btn"
                    disabled={busy === f.userId}
                    onClick={() => run(f.userId, () => accept(f.userId))}
                  >
                    Đồng ý
                  </button>
                  <button
                    type="button"
                    className="link danger-link"
                    disabled={busy === f.userId}
                    onClick={() => run(f.userId, () => remove(f.userId))}
                  >
                    Từ chối
                  </button>
                </>,
              ),
            )}
          </ul>
        </section>
      )}

      <section>
        <h3 className="friends-heading">Bạn bè ({friends.length})</h3>
        <ul className="friend-list">
          {friends.map((f) =>
            row(
              f,
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`Hủy kết bạn với ${f.username}`}
                title="Hủy kết bạn"
                disabled={busy === f.userId}
                onClick={() => {
                  void confirmDialog({
                    title: `Hủy kết bạn với @${f.username}?`,
                    message:
                      'Hai bạn vẫn nhắn tin được, nhưng người này sẽ không còn được tính là bạn (cảnh báo sẽ chặt hơn khi họ nhắc tới tiền hoặc mã).',
                    confirmLabel: 'Hủy kết bạn',
                    danger: true,
                  }).then((ok) => ok && run(f.userId, () => remove(f.userId)));
                }}
              >
                <Icon name="close" size={16} />
              </button>,
              online.has(f.userId) ? 'Đang trực tuyến' : undefined,
            ),
          )}
          {loaded && friends.length === 0 && (
            <li className="empty">Chưa có bạn bè. Tìm tên ở ô phía trên để kết bạn.</li>
          )}
        </ul>
      </section>

      {outgoing.length > 0 && (
        <section>
          <h3 className="friends-heading">Đã gửi lời mời ({outgoing.length})</h3>
          <ul className="friend-list">
            {outgoing.map((f) =>
              row(
                f,
                <button
                  type="button"
                  className="link"
                  disabled={busy === f.userId}
                  onClick={() => run(f.userId, () => remove(f.userId))}
                >
                  Hủy lời mời
                </button>,
                'đang chờ đồng ý',
              ),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
