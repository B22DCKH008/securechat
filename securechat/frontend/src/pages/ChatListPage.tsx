import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../app/services';
import { useSettings } from '../app/settings';
import { useAuth } from '../features/auth/authStore';
import { copyText } from '../lib/clipboard';
import { parsePeerQuery } from '../features/auth/validation';
import { knownUsername } from '../features/auth/account';
import { ApiError } from '../transport/rest';
import { peerOf } from '../features/messages/model';
import { useConversations, useWsStatus } from '../features/messages/hooks';
import { AiStatus } from '../components/warnings/AiStatus';
import { AccountMenu } from '../components/ui/AccountMenu';
import { Icon } from '../components/ui/Icon';
import { avatarClass, avatarText, peerTitle, shortId } from '../components/ui/peer';
import { useNicknames } from '../features/contacts/nicknames';
import { E2eeBanner } from '../components/warnings/E2eeBanner';
import type { Session } from '../app/session';

const WS_VI = {
  idle: 'Chưa kết nối',
  connecting: 'Đang kết nối…',
  open: 'Đã kết nối',
  reconnecting: 'Đang kết nối lại…',
  auth_failed: 'Cần đăng nhập lại',
  stopped: 'Đã dừng',
} as const;

export function ChatListPage({ session }: { session: Session }) {
  const nav = useNavigate();
  const logout = useAuth((s) => s.logout);
  const convs = useConversations(session.chat);
  const wsStatus = useWsStatus(session.ws);
  const { aiEnabled, setAiEnabled } = useSettings();
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const names = useNicknames((st) => st.names);

  useEffect(() => {
    void session.chat.refreshConversations().catch(() => undefined);
  }, [session]);

  const me = session.user.userId;
  const myName =
    knownUsername(me) ?? convs.map((c) => c.memberUsernames?.[me]).find((n) => n !== undefined);

  const open = async (e: FormEvent) => {
    e.preventDefault();
    const q = parsePeerQuery(query);
    if (typeof q === 'string') return setErr(q);
    setErr(null);
    setOpening(true);
    try {
      const peer =
        q.kind === 'id' ? { userId: q.id, username: undefined } : await api.lookupUser(q.username);
      if (peer.userId === me) return setErr('Không thể trò chuyện với chính mình');
      const c = await session.chat.openWith(peer.userId, peer.username);
      nav(`/c/${c.id}`);
    } catch (e2) {
      if (e2 instanceof ApiError && e2.status === 404)
        setErr(
          q.kind === 'username'
            ? `Không tìm thấy người dùng "${q.username}" (tên phân biệt chữ hoa, chữ thường)`
            : 'Không tìm thấy người dùng có ID này',
        );
      else setErr((e2 as Error).message);
    } finally {
      setOpening(false);
    }
  };

  return (
    <main className="page">
      <header className="topbar list-head">
        <div>
          <h1>Tin nhắn</h1>
          <span className="conn">
            <span className={`status-dot ${wsStatus === 'open' ? 'on' : ''}`} />
            {WS_VI[wsStatus]}
          </span>
        </div>
        <AccountMenu api={api} username={myName} onLogout={() => void logout()} />
      </header>
      <E2eeBanner crypto={session.crypto} />
      {!session.persistentStorage && (
        <div className="banner">
          Trình duyệt không cho lưu dữ liệu: lịch sử sẽ mất khi đóng tab.
        </div>
      )}

      <section className="card warn-card">
        <span className="tile">
          <Icon name={aiEnabled ? 'shield' : 'shieldOff'} size={22} />
        </span>
        <div className="body">
          <span className="title" id="warn-mode-label">
            Chế độ cảnh báo
          </span>
          <span className="desc">Cảnh báo lừa đảo, spam và link xấu. Chạy ngay trên máy.</span>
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

      <section>
        <form onSubmit={open} className="open-form">
          <Icon name="plus" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tên đăng nhập hoặc ID người nhận"
            aria-label="Tên đăng nhập hoặc ID người nhận"
            autoCapitalize="none"
            autoComplete="off"
          />
          <button type="submit" className="primary" disabled={opening}>
            {opening ? 'Đang tìm…' : 'Mở'}
          </button>
        </form>
        {err && (
          <p className="field-error" style={{ padding: '8px 16px 0' }}>
            {err}
          </p>
        )}
        <div className="my-id">
          <span>
            {myName && (
              <>
                Tên của bạn: <strong>@{myName}</strong> ·{' '}
              </>
            )}
            ID:{' '}
            <code title={session.user.userId}>
              {session.user.userId.slice(0, 8)}…{session.user.userId.slice(-4)}
            </code>
          </span>
          <button
            type="button"
            className="link"
            onClick={() => void copyText(session.user.userId).then(setCopied)}
          >
            <Icon name="copy" size={15} />
            {copied ? 'Đã chép' : 'Chép'}
          </button>
        </div>
      </section>

      <section>
        <h2 className="section-title">Gần đây</h2>
        <ul className="conv-list card">
          {convs.map((c) => {
            const peer = peerOf(c.members, me);
            const name = peer ? names[peer] : undefined;
            const username = peer ? c.memberUsernames?.[peer] : undefined;
            const sub = [
              name ? (username ? `@${username}` : shortId(peer)) : username ? null : 'Chưa đặt tên',
              `${c.lastSeq} tin`,
            ].filter(Boolean);
            return (
              <li key={c.id}>
                <Link to={`/c/${c.id}`}>
                  <span className={`avatar ${avatarClass(peer)}`} aria-hidden="true">
                    {avatarText(peer, name ?? username)}
                  </span>
                  <span className="conv-main">
                    <span className={`conv-name${name || username ? ' named' : ''}`}>
                      {peerTitle(peer, name, username)}
                    </span>
                    <span className="conv-sub">{sub.join(' · ')}</span>
                  </span>
                </Link>
              </li>
            );
          })}
          {convs.length === 0 && <li className="empty">Chưa có cuộc trò chuyện nào.</li>}
        </ul>
      </section>
    </main>
  );
}
