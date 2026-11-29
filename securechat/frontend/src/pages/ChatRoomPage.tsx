import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSettings } from '../app/settings';
import type { Session } from '../app/session';
import { Composer } from '../components/chat/Composer';
import { MessageList } from '../components/chat/MessageList';
import { E2eeBanner } from '../components/warnings/E2eeBanner';
import { KeyStateBanner } from '../components/warnings/KeyStateBanner';
import { SecurityPanel } from '../components/warnings/SecurityPanel';
import { ModePill } from '../components/warnings/AiStatus';
import { Icon } from '../components/ui/Icon';
import { avatarClass, avatarText, peerTitle } from '../components/ui/peer';
import { NicknameDialog } from '../components/ui/NicknameDialog';
import { useNickname, useNicknames } from '../features/contacts/nicknames';
import { peerOf } from '../features/messages/model';
import type { MediaRef } from '../features/messages/content';
import { toStoredRisk } from '../features/messages/model';
import { useConversations, useMessages, useWsStatus } from '../features/messages/hooks';

export function ChatRoomPage({ session }: { session: Session }) {
  const { id = '' } = useParams();
  const { aiEnabled } = useSettings();
  const messages = useMessages(session.chat, id);
  const wsStatus = useWsStatus(session.ws);
  const conv = useConversations(session.chat).find((c) => c.id === id);
  const peer = conv ? peerOf(conv.members, session.user.userId) : undefined;
  const name = useNickname(peer);
  const username = peer ? conv?.memberUsernames?.[peer] : undefined;
  const setName = useNicknames((st) => st.setName);
  const [naming, setNaming] = useState(false);
  const readIds = useRef(new Set<string>());

  const loadMedia = useCallback((ref: MediaRef) => session.media.download(ref), [session]);

  // Đánh dấu đã đọc khi đang xem tab này.
  useEffect(() => {
    if (document.visibilityState !== 'visible') return;
    void session.chat.markRead(id, readIds.current);
  }, [session, id, messages.length]);

  return (
    <main className="page room">
      <header className="card room-head">
        <Link to="/" aria-label="Quay lại">
          <Icon name="back" size={22} />
        </Link>
        <span className={`avatar sm ${avatarClass(peer)}`} aria-hidden="true">
          {avatarText(peer, name ?? username)}
        </span>
        <div className="room-title">
          <h1 title={peer} className={name || username ? 'named' : undefined}>
            {peer ? peerTitle(peer, name, username) : 'Cuộc trò chuyện'}
          </h1>
          <span className="room-sub">
            <span className="online">
              <span className={`status-dot ${wsStatus === 'open' ? 'on' : ''}`} />
              {wsStatus === 'open' ? 'Trực tuyến' : 'Ngoại tuyến'}
            </span>
            {name && username && <span className="handle">@{username}</span>}
            {session.crypto.isRealE2EE && (
              <span className="e2ee">
                <Icon name="lock" size={12} />
                Mã hóa đầu-cuối
              </span>
            )}
          </span>
        </div>
        {peer && (
          <button
            type="button"
            className="icon-btn"
            aria-label={name ? 'Đổi tên gợi nhớ' : 'Đặt tên gợi nhớ'}
            onClick={() => setNaming(true)}
          >
            <Icon name="edit" />
          </button>
        )}
      </header>
      <E2eeBanner crypto={session.crypto} />
      <KeyStateBanner session={session} />
      <div className="room-strip">
        {peer && !name && !username && (
          <button type="button" className="strip-btn" onClick={() => setNaming(true)}>
            <Icon name="edit" size={14} />
            Đặt tên cho người này
          </button>
        )}
        <ModePill analyzer={session.analyzer} />
        <SecurityPanel chat={session.chat} conversationId={id} />
      </div>
      <div className="room-body">
        <MessageList
          messages={messages}
          onRetry={(mid) => void session.chat.retry(mid)}
          onRetryDecrypt={() => void session.chat.retryDecrypt(id)}
          onReact={(mid, emoji, op) => void session.chat.sendReaction(id, mid, emoji, op)}
          loadMedia={loadMedia}
        />
      </div>
      <div className="room-foot">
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
      </div>
      {naming && peer && (
        <NicknameDialog
          peerId={peer}
          peerLabel={username ? `@${username}` : undefined}
          current={name}
          onSave={(n) => setName(peer, n)}
          onClose={() => setNaming(false)}
        />
      )}
    </main>
  );
}
