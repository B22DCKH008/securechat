import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, GroupAvatar } from '../components/ui/Avatar';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSettings } from '../app/settings';
import type { Session } from '../app/session';
import { Composer } from '../components/chat/Composer';
import { MessageList, type GroupContext } from '../components/chat/MessageList';
import { E2eeBanner } from '../components/warnings/E2eeBanner';
import { KeyStateBanner } from '../components/warnings/KeyStateBanner';
import { SecurityPanel } from '../components/warnings/SecurityPanel';
import { ModePill } from '../components/warnings/AiStatus';
import { Icon } from '../components/ui/Icon';
import { peerTitle } from '../components/ui/peer';
import { NicknameDialog } from '../components/ui/NicknameDialog';
import { AddFriendButton } from '../components/contacts/AddFriendButton';
import { GroupPanel } from '../components/group/GroupPanel';
import { CreateGroupDialog } from '../components/group/CreateGroupDialog';
import { groupTitle } from '../features/messages/groupName';
import { useNickname, useNicknames } from '../features/contacts/nicknames';
import { peerOf } from '../features/messages/model';
import type { MediaRef } from '../features/messages/content';
import { toStoredRisk } from '../features/messages/model';
import { useConversations, useMessages, useWsStatus } from '../features/messages/hooks';
import { useOnlinePeers } from '../features/messages/presence';
import { MediaGallery } from '../components/chat/MediaGallery';
import { PinnedBar } from '../components/chat/PinnedBar';
import { confirmDialog } from '../components/ui/confirm';
import { previewText } from '../features/messages/preview';
import { api } from '../app/services';

export function ChatRoomPage({ session }: { session: Session }) {
  const { id = '' } = useParams();
  // Đổi cuộc trò chuyện => dựng lại phòng (ô soạn tin, hộp thoại, tập tin đã đọc không lẫn sang phòng khác).
  return <ChatRoom key={id} id={id} session={session} />;
}

function ChatRoom({ id, session }: { id: string; session: Session }) {
  const nav = useNavigate();
  const { aiEnabled } = useSettings();
  const messages = useMessages(session.chat, id);
  const wsStatus = useWsStatus(session.ws);
  const conv = useConversations(session.chat).find((c) => c.id === id);
  const me = session.user.userId;
  const isGroup = conv?.kind === 'group';
  const peer = conv && !isGroup ? peerOf(conv.members, me) : undefined;
  const name = useNickname(peer);
  const username = peer ? conv?.memberUsernames?.[peer] : undefined;
  const nicknames = useNicknames((st) => st.names);
  const setName = useNicknames((st) => st.setName);
  const [naming, setNaming] = useState(false);
  const [newGroup, setNewGroup] = useState(false);
  const [panel, setPanel] = useState<'gallery' | 'group' | null>(null);
  const online = useOnlinePeers(api, conv?.left ? [] : [id], () => {
    void session.chat.refreshConversations().catch(() => undefined);
  });
  const peerOnline = peer !== undefined && online.has(peer);
  const readIds = useRef(new Set<string>());

  const loadMedia = useCallback((ref: MediaRef) => session.media.download(ref), [session]);

  const nameOf = useCallback(
    (userId: string) => peerTitle(userId, nicknames[userId], conv?.memberUsernames?.[userId]),
    [nicknames, conv?.memberUsernames],
  );
  // Ghim và xóa tin: chỉ ở máy mình, không ảnh hưởng người kia.
  const [actionErr, setActionErr] = useState<string>();
  const pinnedIds = conv?.pinnedMessageIds;
  const pinnedItems = useMemo(() => {
    if (!pinnedIds?.length) return [];
    const byId = new Map(messages.map((m) => [m.id, m]));
    return pinnedIds.flatMap((pid) => {
      const m = byId.get(pid);
      return m ? [{ id: pid, preview: previewText(m, { me, isGroup, nameOf }) }] : [];
    });
  }, [pinnedIds, messages, me, isGroup, nameOf]);
  const togglePin = (mid: string, pin: boolean) =>
    void session.chat.pinMessage(id, mid, pin).then(
      () => setActionErr(undefined),
      (e: Error) => setActionErr(e.message),
    );
  const deleteMsg = async (mid: string) => {
    const ok = await confirmDialog({
      title: 'Xóa tin này ở phía bạn?',
      message: 'Người kia vẫn thấy tin này.',
      confirmLabel: 'Xóa ở phía tôi',
      danger: true,
    });
    if (!ok) return;
    void session.chat.deleteMessage(id, mid).then(
      () => setActionErr(undefined),
      (e: Error) => setActionErr(e.message),
    );
  };
  const jumpTo = (mid: string) => {
    const el = document.getElementById(`msg-${mid}`);
    if (!el) return;
    el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1600);
  };
  const group: GroupContext | undefined = useMemo(
    () => (isGroup ? { me, nameOf } : undefined),
    [isGroup, me, nameOf],
  );

  // Đánh dấu đã đọc khi đang xem tab này.
  useEffect(() => {
    if (document.visibilityState !== 'visible' || conv?.left) return;
    void session.chat.markRead(id, readIds.current);
  }, [session, id, messages.length, conv?.left]);

  const others = conv ? conv.members.filter((u) => u !== me) : [];
  const onlineCount = others.filter((u) => online.has(u)).length;

  return (
    <div className={`room${panel ? ' with-gallery' : ''}`}>
      <div className="room-main">
        <header className="room-head">
          <Link to="/" aria-label="Quay lại" className="room-back">
            <Icon name="back" size={22} />
          </Link>
          {isGroup ? (
            <button
              type="button"
              className="room-head-main"
              aria-label="Thông tin nhóm"
              onClick={() => setPanel((p) => (p === 'group' ? null : 'group'))}
            >
              <GroupAvatar conversationId={id} size="sm" />
              <span className="room-title">
                <h1 className="named" title={conv ? groupTitle(conv, me, nameOf) : undefined}>
                  {conv ? groupTitle(conv, me, nameOf) : 'Nhóm'}
                </h1>
                <span className="room-sub">
                  {conv?.left ? (
                    'Bạn không còn ở trong nhóm này'
                  ) : (
                    <span className="online">
                      {conv?.members.length ?? 0} thành viên
                      {onlineCount > 0 && ` · ${onlineCount} đang trực tuyến`}
                      {wsStatus !== 'open' && ' · bạn đang mất kết nối'}
                    </span>
                  )}
                </span>
              </span>
            </button>
          ) : (
            <>
              <Avatar userId={peer} name={name ?? username} size="sm" />
              <div className="room-title">
                <h1 title={peer} className={name || username ? 'named' : undefined}>
                  {peer ? peerTitle(peer, name, username) : 'Cuộc trò chuyện'}
                </h1>
                <span className="room-sub">
                  <span className="online">
                    <span className={`status-dot ${peerOnline ? 'on' : ''}`} />
                    {peerOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                    {wsStatus !== 'open' && ' · bạn đang mất kết nối'}
                  </span>
                  {name && username && <span className="handle">@{username}</span>}
                </span>
              </div>
            </>
          )}
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Ảnh, video và tệp đã gửi"
            title="Ảnh, video và tệp đã gửi"
            aria-pressed={panel === 'gallery'}
            onClick={() => setPanel((p) => (p === 'gallery' ? null : 'gallery'))}
          >
            <Icon name="image" />
          </button>
          {isGroup && (
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Thành viên nhóm"
              title="Thành viên nhóm"
              aria-pressed={panel === 'group'}
              onClick={() => setPanel((p) => (p === 'group' ? null : 'group'))}
            >
              <Icon name="users" />
            </button>
          )}
          {peer && (
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Tạo nhóm với người này"
              title="Tạo nhóm với người này"
              onClick={() => setNewGroup(true)}
            >
              <Icon name="users" />
            </button>
          )}
          {peer && (
            <button
              type="button"
              className="icon-btn ghost"
              aria-label={name ? 'Đổi tên gợi nhớ' : 'Đặt tên gợi nhớ'}
              title={name ? 'Đổi tên gợi nhớ' : 'Đặt tên gợi nhớ'}
              onClick={() => setNaming(true)}
            >
              <Icon name="edit" />
            </button>
          )}
        </header>
        <div className="room-alerts">
          <div className="mobile-only">
            <E2eeBanner crypto={session.crypto} />
          </div>
          <KeyStateBanner session={session} />
          {actionErr && (
            <div className="banner banner-danger" role="alert">
              {actionErr}
              <button type="button" onClick={() => setActionErr(undefined)}>
                Đóng
              </button>
            </div>
          )}
          <div className="room-strip">
            {peer && !conv?.left && <AddFriendButton peerId={peer} />}
            {peer && !name && !username && (
              <button type="button" className="strip-btn" onClick={() => setNaming(true)}>
                <Icon name="edit" size={14} />
                Đặt tên cho người này
              </button>
            )}
            <ModePill analyzer={session.analyzer} />
            {!conv?.left && <SecurityPanel chat={session.chat} conversationId={id} />}
          </div>
        </div>
        <PinnedBar items={pinnedItems} onJump={jumpTo} onUnpin={(mid) => togglePin(mid, false)} />
        <div className="room-body">
          <MessageList
            messages={messages}
            pinnedIds={pinnedIds}
            onTogglePin={togglePin}
            onDelete={deleteMsg}
            onRetry={(mid) => void session.chat.retry(mid)}
            onRetryDecrypt={() => void session.chat.retryDecrypt(id)}
            onReact={
              conv?.left
                ? undefined
                : (mid, emoji, op) => void session.chat.sendReaction(id, mid, emoji, op)
            }
            loadMedia={loadMedia}
            group={group}
          />
        </div>
        <div className="room-foot">
          {conv?.left ? (
            <p className="left-note">
              Bạn không còn ở trong nhóm này nên không thể gửi tin. Lịch sử cũ vẫn được giữ trên
              máy.
            </p>
          ) : (
            <Composer
              analyzer={session.analyzer}
              aiEnabled={aiEnabled}
              onAttach={async (file) => {
                await session.chat.sendMedia(id, await session.media.upload(id, file));
              }}
              onSend={(text, a) =>
                void session.chat.sendText(id, text, a ? toStoredRisk(a) : undefined)
              }
            />
          )}
        </div>
      </div>
      {panel === 'gallery' && (
        <MediaGallery messages={messages} load={loadMedia} onClose={() => setPanel(null)} />
      )}
      {panel === 'group' && conv && isGroup && (
        <GroupPanel
          conv={conv}
          me={me}
          chat={session.chat}
          lookup={(u) => api.lookupUser(u)}
          api={api}
          nameOf={nameOf}
          online={online}
          onClose={() => setPanel(null)}
          onLeft={() => {
            setPanel(null);
            nav('/');
          }}
        />
      )}
      {newGroup && peer && (
        <CreateGroupDialog
          me={me}
          api={api}
          lookup={(u) => api.lookupUser(u)}
          initial={[{ userId: peer, username }]}
          onClose={() => setNewGroup(false)}
          onCreate={async (title, members) => {
            const c = await session.chat.createGroup(title, members);
            nav(`/c/${c.id}`);
          }}
        />
      )}
      {naming && peer && (
        <NicknameDialog
          peerId={peer}
          peerLabel={username ? `@${username}` : undefined}
          current={name}
          onSave={(n) => setName(peer, n)}
          onClose={() => setNaming(false)}
        />
      )}
    </div>
  );
}
