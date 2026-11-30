import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../components/ui/Avatar';
import { Link, Outlet, useMatch, useNavigate } from 'react-router-dom';
import { api } from '../app/services';
import { useSettings } from '../app/settings';
import { useAuth } from '../features/auth/authStore';
import { parsePeerQuery } from '../features/auth/validation';
import { knownUsername } from '../features/auth/account';
import { ApiError } from '../transport/rest';
import { peerOf } from '../features/messages/model';
import {
  useConversationSummaries,
  useConversations,
  useWsStatus,
} from '../features/messages/hooks';
import { previewText } from '../features/messages/preview';
import { listTime } from '../lib/dates';
import { useOnlinePeers } from '../features/messages/presence';
import { AiStatus } from '../components/warnings/AiStatus';
import { AccountMenu } from '../components/ui/AccountMenu';
import { Icon } from '../components/ui/Icon';
import { ActionMenu } from '../components/ui/ActionMenu';
import { confirmDialog } from '../components/ui/confirm';
import { TrashPanel } from '../components/chat/TrashPanel';
import { GroupsPanel } from '../components/chat/GroupsPanel';
import { trashTimeLeft } from '../lib/trash';
import { TRASH_DAYS, TRASH_MS } from '../features/messages/chatService';
import { LogoMark, Wordmark } from '../components/ui/Logo';
import { avatarClass, peerTitle, shortId } from '../components/ui/peer';
import { useNicknames } from '../features/contacts/nicknames';
import { E2eeBanner } from '../components/warnings/E2eeBanner';
import type { Session } from '../app/session';
import { CreateGroupDialog } from '../components/group/CreateGroupDialog';
import { FriendButton, UserSearch } from '../components/contacts/UserSearch';
import { FriendsPanel } from '../components/contacts/FriendsPanel';
import { useFriends, useFriendsSync } from '../features/contacts/friends';
import { groupTitle } from '../features/messages/groupName';
import type { Conversation } from '../transport/types';
import { BackupDialog, useBackupStatus } from '../components/backup/BackupDialog';

const WS_VI = {
  idle: 'Chưa kết nối',
  connecting: 'Đang kết nối…',
  open: 'Đã kết nối',
  reconnecting: 'Đang kết nối lại…',
  auth_failed: 'Cần đăng nhập lại',
  stopped: 'Đã dừng',
} as const;

/**
 * Bố cục hai cột kiểu WhatsApp: cột trái là danh sách cuộc trò chuyện, cột phải là phòng chat đang mở
 * (route con qua <Outlet/>). Màn hình hẹp chỉ hiện một cột tùy route.
 */
export function ChatListPage({ session }: { session: Session }) {
  const nav = useNavigate();
  const logout = useAuth((s) => s.logout);
  // Đoạn chat đã xóa (hiddenAt) hoặc đang ở thùng rác (trashedAt) không hiện trong danh sách.
  const allConvs = useConversations(session.chat);
  const convs = allConvs.filter((c) => !c.hiddenAt && !c.trashedAt);
  const trashed = allConvs
    .filter((c) => c.trashedAt && !c.hiddenAt)
    .sort((x, y) => x.trashedAt!.localeCompare(y.trashedAt!));
  const wsStatus = useWsStatus(session.ws);
  const { aiEnabled, setAiEnabled, chatBg, listSide } = useSettings();
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<'chats' | 'friends' | 'groups' | 'trash'>('chats');
  useFriendsSync(api);
  const incomingCount = useFriends((s) => s.incoming.length);
  const names = useNicknames((st) => st.names);
  const search = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const backupStatus = useBackupStatus(session.backup);
  const online = useOnlinePeers(
    api,
    convs.filter((c) => !c.left).map((c) => c.id),
  );
  const summaries = useConversationSummaries(
    session.chat,
    convs.map((c) => c.id),
  );
  // Cuộc trò chuyện có tin mới nhất lên đầu (như WhatsApp).
  const sorted = [...convs].sort((x, y) => {
    // Đoạn chat đã ghim lên đầu (ghim sau nằm trên), còn lại theo tin mới nhất.
    if (x.pinnedAt || y.pinnedAt) {
      if (!x.pinnedAt) return 1;
      if (!y.pinnedAt) return -1;
      return y.pinnedAt.localeCompare(x.pinnedAt);
    }
    const tx = summaries[x.id]?.last?.createdAt ?? x.createdAt;
    const ty = summaries[y.id]?.last?.createdAt ?? y.createdAt;
    return ty.localeCompare(tx);
  });
  const activeId = useMatch('/c/:id')?.params.id;

  const togglePin = (c: { id: string; pinnedAt?: string }) =>
    void session.chat.pinChat(c.id, !c.pinnedAt).then(
      () => setErr(null),
      (e: Error) => setErr(e.message),
    );
  const removeChat = async (c: { id: string }, title: string) => {
    const ok = await confirmDialog({
      title: `Chuyển đoạn chat với "${title}" vào thùng rác?`,
      message:
        `Sau ${TRASH_DAYS} ngày đoạn chat tự xóa vĩnh viễn ở phía bạn; trước đó bạn có thể khôi phục.\n\n` +
        'Người kia vẫn giữ tin nhắn, và nếu họ nhắn tiếp thì đoạn chat sẽ tự quay lại.',
      confirmLabel: 'Chuyển vào thùng rác',
      danger: true,
    });
    if (!ok) return;
    void session.chat.trashChat(c.id).then(
      () => {
        setErr(null);
        if (c.id === activeId) nav('/');
      },
      (e: Error) => setErr(e.message),
    );
  };
  const rowMenu = (c: { id: string; pinnedAt?: string }, title: string) => (
    <ActionMenu
      className="conv-action"
      label="Tùy chọn đoạn chat"
      items={[
        {
          label: c.pinnedAt ? 'Bỏ ghim' : 'Ghim lên đầu',
          icon: 'pin',
          onSelect: () => togglePin(c),
        },
        {
          label: 'Chuyển vào thùng rác',
          icon: 'trash',
          danger: true,
          onSelect: () => removeChat(c, title),
        },
      ]}
    />
  );

  useEffect(() => {
    void session.chat.refreshConversations().catch(() => undefined);
  }, [session]);

  const me = session.user.userId;
  const nameOf = (c: Conversation) => (id: string) =>
    peerTitle(id, names[id], c.memberUsernames?.[id]);
  /** Tên hiển thị của một đoạn chat (cho thùng rác). */
  const convTitle = (c: Conversation) => {
    if (c.kind === 'group') return groupTitle(c, me, nameOf(c));
    const peer = peerOf(c.members, me);
    return peerTitle(
      peer,
      peer ? names[peer] : undefined,
      peer ? c.memberUsernames?.[peer] : undefined,
    );
  };
  const myName =
    knownUsername(me) ?? convs.map((c) => c.memberUsernames?.[me]).find((n) => n !== undefined);

  const openChat = async (peer: { userId: string; username?: string }) => {
    if (peer.userId === me) return setErr('Không thể trò chuyện với chính mình');
    setErr(null);
    try {
      const c = await session.chat.openWith(peer.userId, peer.username);
      setView('chats');
      nav(`/c/${c.id}`);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };

  /** Enter mà không chọn dòng nào: thử khớp chính xác tên đăng nhập hoặc ID dán vào. */
  const openRaw = async (text: string) => {
    const q = parsePeerQuery(text);
    if (typeof q === 'string') return setErr(q);
    try {
      const peer =
        q.kind === 'id' ? { userId: q.id, username: undefined } : await api.lookupUser(q.username);
      await openChat(peer);
    } catch (e2) {
      if (e2 instanceof ApiError && e2.status === 404)
        setErr(q.kind === 'username' ? 'Không tìm thấy người dùng này' : 'Không tìm thấy ID này');
      else setErr((e2 as Error).message);
    }
  };

  return (
    <div className={`app-shell${activeId ? ' has-chat' : ''}`} data-list-side={listSide}>
      <aside className="sidebar" aria-label="Danh sách cuộc trò chuyện">
        <header className="side-head">
          <span className="side-brand">
            <LogoMark size={30} />
            <span className="side-title">
              <h1>Tin nhắn</h1>
              <span className="conn">
                <span className={`status-dot ${wsStatus === 'open' ? 'on' : ''}`} />
                {WS_VI[wsStatus]}
              </span>
            </span>
          </span>
          <span className="side-actions">
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Cuộc trò chuyện mới"
              title="Cuộc trò chuyện mới"
              onClick={() => {
                setView('chats');
                setTimeout(() => search.current?.focus());
              }}
            >
              <Icon name="newChat" />
            </button>
            <button
              type="button"
              className={`icon-btn ghost badge-host${view === 'friends' ? ' on' : ''}`}
              aria-label={incomingCount ? `Bạn bè (${incomingCount} lời mời)` : 'Bạn bè'}
              title="Bạn bè"
              aria-pressed={view === 'friends'}
              onClick={() => setView((v) => (v === 'friends' ? 'chats' : 'friends'))}
            >
              <Icon name="userPlus" />
              {incomingCount > 0 && <span className="badge">{incomingCount}</span>}
            </button>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Danh sách nhóm"
              title="Danh sách nhóm"
              aria-pressed={view === 'groups'}
              onClick={() => setView((v) => (v === 'groups' ? 'chats' : 'groups'))}
            >
              <Icon name="users" />
            </button>
            <AccountMenu
              api={api}
              username={myName}
              onLogout={(wipe) => void logout({ wipe })}
              backup={session.backup}
              me={me}
            />
          </span>
        </header>

        {view === 'chats' && (
          <UserSearch
            api={api}
            className="side-search"
            inputRef={search}
            placeholder="Tìm người theo tên để bắt đầu chat"
            ariaLabel="Tên đăng nhập hoặc ID người nhận"
            exclude={[me]}
            onPick={(u) => void openChat(u)}
            onSubmitRaw={(t) => void openRaw(t)}
            action={(u) => <FriendButton userId={u.userId} />}
          />
        )}
        {err && <p className="field-error side-error">{err}</p>}

        <div className="side-notices">
          <E2eeBanner crypto={session.crypto} />
          {session.restored && (
            <div className="banner">Đã khôi phục khóa và lịch sử chat từ bản sao lưu.</div>
          )}
          {session.backup && backupStatus && !backupStatus.enabled && (
            <div className="banner backup-nudge">
              <span>
                <strong>Bật sao lưu</strong> để không mất lịch sử khi đổi trình duyệt.
              </span>
              <button type="button" className="primary" onClick={() => setBackupOpen(true)}>
                Bật
              </button>
            </div>
          )}
          {session.backup && backupStatus?.enabled && backupStatus.conflict && (
            <div className="banner banner-danger backup-nudge" role="alert">
              <span>
                <strong>Sao lưu đang tạm dừng:</strong> máy khác vừa sao lưu bản mới hơn.
              </span>
              <button type="button" className="primary" onClick={() => setBackupOpen(true)}>
                Xem
              </button>
            </div>
          )}
          {!session.persistentStorage && (
            <div className="banner">
              Trình duyệt không cho lưu dữ liệu: lịch sử sẽ mất khi đóng tab.
            </div>
          )}
        </div>

        <section className="warn-row" title="Cảnh báo lừa đảo, spam và link xấu ngay trên máy.">
          <span className="tile">
            <Icon name={aiEnabled ? 'shield' : 'shieldOff'} size={20} />
          </span>
          <div className="body">
            <span className="title" id="warn-mode-label">
              Chế độ cảnh báo
            </span>
            <span className="desc">Cảnh báo lừa đảo, spam và link xấu ngay trên máy.</span>
            {aiEnabled && <AiStatus analyzer={session.analyzer} />}
          </div>
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={aiEnabled}
            aria-labelledby="warn-mode-label"
            onClick={() => setAiEnabled(!aiEnabled)}
          >
            <span />
          </button>
        </section>

        {view === 'groups' ? (
          <GroupsPanel
            activeId={activeId}
            onBack={() => setView('chats')}
            onCreate={() => setCreating(true)}
            items={sorted
              .filter((c) => c.kind === 'group')
              .map((c) => {
                const sum = summaries[c.id];
                return {
                  id: c.id,
                  title: convTitle(c),
                  memberCount: c.members.length,
                  preview: sum?.last
                    ? previewText(sum.last, { me, isGroup: true, nameOf: nameOf(c) })
                    : undefined,
                  time: sum?.last ? listTime(sum.last.createdAt) : undefined,
                  unread: sum?.unread ?? 0,
                  pinned: !!c.pinnedAt,
                  left: c.left,
                };
              })}
          />
        ) : view === 'trash' ? (
          <TrashPanel
            items={trashed.map((c) => ({
              id: c.id,
              title: convTitle(c),
              timeLeft: trashTimeLeft(c.trashedAt!, TRASH_MS),
            }))}
            days={TRASH_DAYS}
            onBack={() => setView('chats')}
            onRestore={(id) =>
              void session.chat.restoreChat(id).then(
                () => setErr(null),
                (e: Error) => setErr(e.message),
              )
            }
            onDeleteForever={(id, title) => {
              void confirmDialog({
                title: `Xóa vĩnh viễn đoạn chat với "${title}"?`,
                message: 'Không thể khôi phục sau đó. Người kia vẫn giữ tin nhắn.',
                confirmLabel: 'Xóa vĩnh viễn',
                danger: true,
              }).then(
                (ok) =>
                  ok &&
                  void session.chat.deleteChatForever(id).then(
                    () => setErr(null),
                    (e: Error) => setErr(e.message),
                  ),
              );
            }}
          />
        ) : view === 'friends' ? (
          <FriendsPanel api={api} me={me} online={online} onOpenChat={(u) => void openChat(u)} />
        ) : (
          <ul className="conv-list">
            {sorted.map((c) => {
              const sum = summaries[c.id];
              const isGroup = c.kind === 'group';
              const unread = sum?.unread ?? 0;
              const preview = sum?.last
                ? previewText(sum.last, { me, isGroup, nameOf: nameOf(c) })
                : undefined;
              const right = (
                <span className={`conv-time${unread ? ' unread' : ''}`}>
                  {c.pinnedAt && (
                    <span className="pin-mark" title="Đã ghim" aria-label="Đã ghim">
                      <Icon name="pin" size={12} />
                    </span>
                  )}
                  {sum?.last ? listTime(sum.last.createdAt) : ''}
                </span>
              );
              const badge = unread > 0 && (
                <span className="unread-badge" aria-label={`${unread} tin chưa đọc`}>
                  {unread > 99 ? '99+' : unread}
                </span>
              );
              if (isGroup) {
                const others = c.members.filter((u) => u !== me);
                const anyOnline = !c.left && others.some((u) => online.has(u));
                return (
                  <li key={c.id} className="conv-li">
                    <Link
                      to={`/c/${c.id}`}
                      className={`${c.id === activeId ? 'active' : ''}${unread ? ' has-unread' : ''}`}
                      aria-current={c.id === activeId ? 'page' : undefined}
                    >
                      <span
                        className={`avatar avatar-group ${avatarClass(c.id)}`}
                        aria-hidden="true"
                      >
                        <Icon name="users" size={26} />
                        {anyOnline && <span className="avatar-online" />}
                      </span>
                      <span className="conv-main">
                        <span className="conv-top">
                          <span className="conv-name named">
                            <span className="group-mark" title="Nhóm" aria-label="Nhóm">
                              <Icon name="users" size={14} />
                            </span>
                            {groupTitle(c, me, nameOf(c))}
                          </span>
                          {right}
                        </span>
                        <span className="conv-bottom">
                          <span className="conv-sub">
                            {c.left
                              ? 'Bạn đã rời nhóm'
                              : (preview ?? `Nhóm · ${c.members.length} thành viên`)}
                          </span>
                          {badge}
                        </span>
                      </span>
                    </Link>
                    {rowMenu(c, groupTitle(c, me, nameOf(c)))}
                  </li>
                );
              }
              const peer = peerOf(c.members, me);
              const name = peer ? names[peer] : undefined;
              const username = peer ? c.memberUsernames?.[peer] : undefined;
              const sub =
                preview ??
                (name
                  ? username
                    ? `@${username}`
                    : shortId(peer)
                  : username
                    ? 'Chưa có tin nhắn'
                    : 'Chưa đặt tên');
              return (
                <li key={c.id} className="conv-li">
                  <Link
                    to={`/c/${c.id}`}
                    className={`${c.id === activeId ? 'active' : ''}${unread ? ' has-unread' : ''}`}
                    aria-current={c.id === activeId ? 'page' : undefined}
                  >
                    <Avatar
                      userId={peer}
                      name={name ?? username}
                      online={peer !== undefined && online.has(peer)}
                    />
                    <span className="conv-main">
                      <span className="conv-top">
                        <span className={`conv-name${name || username ? ' named' : ''}`}>
                          {peerTitle(peer, name, username)}
                        </span>
                        {right}
                      </span>
                      <span className="conv-bottom">
                        <span className="conv-sub">{sub}</span>
                        {badge}
                      </span>
                    </span>
                  </Link>
                  {rowMenu(c, peerTitle(peer, name, username))}
                </li>
              );
            })}
            {trashed.length > 0 && (
              <li className="trash-link-row">
                <button type="button" className="link" onClick={() => setView('trash')}>
                  <Icon name="trash" size={15} />
                  Thùng rác ({trashed.length})
                </button>
              </li>
            )}
            {convs.length === 0 && (
              <li className="empty">
                Chưa có cuộc trò chuyện nào.
                <br />
                Nhập tên đăng nhập ở ô tìm kiếm để bắt đầu.
              </li>
            )}
          </ul>
        )}
      </aside>

      <section className="chat-pane" data-bg={chatBg}>
        <Outlet />
      </section>
      {backupOpen && session.backup && (
        <BackupDialog backup={session.backup} onClose={() => setBackupOpen(false)} />
      )}
      {creating && (
        <CreateGroupDialog
          me={me}
          lookup={(u) => api.lookupUser(u)}
          onClose={() => setCreating(false)}
          api={api}
          onCreate={async (title, members) => {
            const c = await session.chat.createGroup(title, members);
            setView('chats');
            nav(`/c/${c.id}`);
          }}
        />
      )}
    </div>
  );
}

/** Cột phải khi chưa chọn cuộc trò chuyện nào. */
export function EmptyChatPane() {
  return (
    <div className="pane-empty">
      <LogoMark size={88} />
      <h2>
        <Wordmark />
      </h2>
      <p>Chọn một cuộc trò chuyện bên trái, hoặc tìm tên đăng nhập để bắt đầu trò chuyện mới.</p>
    </div>
  );
}
