import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSettings } from '../app/settings';
import { useAuth } from '../features/auth/authStore';
import { copyText } from '../lib/clipboard';
import { validatePeerId } from '../features/auth/validation';
import { peerOf } from '../features/messages/model';
import { useConversations, useWsStatus } from '../features/messages/hooks';
import { AiStatus } from '../components/warnings/AiStatus';
import { AccountMenu } from '../components/ui/AccountMenu';
import { Icon } from '../components/ui/Icon';
import { avatarClass, avatarText, shortId } from '../components/ui/peer';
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
  const [peerId, setPeerId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const names = useNicknames((st) => st.names);

  useEffect(() => {
    void session.chat.refreshConversations().catch(() => undefined);
  }, [session]);

  const open = async (e: FormEvent) => {
    e.preventDefault();
    const bad = validatePeerId(peerId);
    if (bad) return setErr(bad);
    if (peerId.trim() === session.user.userId) return setErr('Không thể trò chuyện với chính mình');
    try {
      const c = await session.chat.openWith(peerId.trim().toLowerCase());
      nav(`/c/${c.id}`);
    } catch (e2) {
      setErr((e2 as Error).message);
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
        <AccountMenu onLogout={() => void logout()} />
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
            value={peerId}
            onChange={(e) => setPeerId(e.target.value)}
            placeholder="Vui lòng nhập ID người nhận"
            aria-label="ID người nhận"
          />
          <button type="submit" className="primary">
            Mở
          </button>
        </form>
        {err && (
          <p className="field-error" style={{ padding: '8px 16px 0' }}>
            {err}
          </p>
        )}
        <div className="my-id">
          <span>
            ID của bạn:{' '}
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
            const peer = peerOf(c.members, session.user.userId);
            const name = peer ? names[peer] : undefined;
            return (
              <li key={c.id}>
                <Link to={`/c/${c.id}`}>
                  <span className={`avatar ${avatarClass(peer)}`} aria-hidden="true">
                    {avatarText(peer, name)}
                  </span>
                  <span className="conv-main">
                    {name ? (
                      <span className="conv-name named">{name}</span>
                    ) : (
                      <span className="conv-name">{shortId(peer)}</span>
                    )}
                    <span className="conv-sub">
                      {name ? `${shortId(peer)} · ` : 'Chưa đặt tên · '}
                      {c.lastSeq} tin
                    </span>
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
