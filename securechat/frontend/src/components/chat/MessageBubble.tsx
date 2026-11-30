import { useEffect, useState } from 'react';
import { analyzableText, parseContent, type ReactionOp } from '../../features/messages/content';
import type { ReactionSummary } from '../../features/messages/timeline';
import type { LocalMessage, MessageStatus } from '../../storage';
import { MediaAttachment, type LoadMedia } from './MediaAttachment';
import { Reactions } from './Reactions';
import { RiskBanner, RiskFlag, SentRiskNote, useReceivedNotes } from '../warnings/RiskBanner';
import { Icon } from '../ui/Icon';
import { ActionMenu } from '../ui/ActionMenu';
import { avatarClass } from '../ui/peer';
import { clockTime, fullDateTime } from '../../lib/dates';
import { copyText } from '../../lib/clipboard';

const STATUS_VI: Partial<Record<MessageStatus, string>> = {
  sending: 'Đang gửi…',
  failed: 'Gửi lỗi',
  sent: 'Đã gửi',
  delivered: 'Đã nhận',
  read: 'Đã xem',
};

export function statusLabel(m: Pick<LocalMessage, 'direction' | 'status'>): string {
  return m.direction === 'out' ? (STATUS_VI[m.status] ?? '') : '';
}

const time = clockTime;

/** Dấu trạng thái kiểu WhatsApp: đồng hồ, một tick, hai tick, hai tick tô màu khi đã xem. */
function StatusMark({ m }: { m: Pick<LocalMessage, 'direction' | 'status'> }) {
  const label = statusLabel(m);
  if (!label) return null;
  if (m.status === 'failed') return <span className="st st-failed">{label}</span>;
  const icon = m.status === 'sending' ? 'clock' : m.status === 'sent' ? 'tick' : ('ticks' as const);
  return (
    <span className={`st st-${m.status}`} role="img" aria-label={label} title={label}>
      <Icon name={icon} size={15} />
    </span>
  );
}

interface Props {
  m: LocalMessage;
  onRetry?(id: string): void;
  /** Không còn dùng trong bong bóng: ChatService tự thử giải mã lại khi kết nối/tin cậy khóa mới. */
  onRetryDecrypt?(): void;
  reactions?: ReactionSummary[];
  onReact?(messageId: string, emoji: string, op: ReactionOp): void;
  loadMedia?: LoadMedia;
  /** Nhóm: tên người gửi, hiện ở đầu bong bóng (chỉ tin đầu của một chuỗi). */
  senderName?: string;
  /** Tin này đang được ghim (chỉ ở máy mình). */
  pinned?: boolean;
  /** Có thì hiện mục "Ghim tin" / "Bỏ ghim" trong menu của tin. */
  onTogglePin?(id: string, pin: boolean): void;
  /** Có thì hiện mục "Xóa ở phía tôi" trong menu của tin. */
  onDelete?(id: string): void;
}

function Body({ text, loadMedia }: { text: string; loadMedia?: LoadMedia }) {
  const c = parseContent(text);
  if (c.type === 'text') return <p className="bubble-text">{c.text}</p>;
  if (c.type === 'media') return <MediaAttachment media={c.media} load={loadMedia} />;
  return <p className="bubble-text muted">Phiên bản ứng dụng này chưa hỗ trợ loại tin này</p>;
}

export function MessageBubble({
  m,
  onRetry,
  reactions = [],
  onReact,
  loadMedia,
  senderName,
  pinned = false,
  onTogglePin,
  onDelete,
}: Props) {
  const mine = m.direction === 'out';
  const received = useReceivedNotes(
    mine ? undefined : m.risk,
    m.text === null ? null : analyzableText(m.text),
  );
  const [riskOpen, setRiskOpen] = useState(false);
  // Chỉ tin chữ mới sao chép được (tin file/ảnh và tin chưa đọc được thì không).
  const parsed = m.text !== null ? parseContent(m.text) : null;
  const copyable = parsed?.type === 'text' ? parsed.text : null;
  // Dòng nhỏ "Đã sao chép" hiện 1,5 giây sau khi bấm.
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  // Tin đang bị giữ vì khóa của người gửi đổi: thử lại vô ích cho đến khi bấm "tin cậy khóa mới".
  const held = !mine && m.status === 'undecryptable' && /Mã an toàn.*thay đổi/.test(m.error ?? '');
  // Tin mã hóa cho một bộ khóa khác của chính mình: bộ khóa trước khi xóa dữ liệu, hoặc bộ khóa của
  // bản cài đặt khác đang giữ tài khoản (trình duyệt/địa chỉ khác). Ở máy này không mở được, thử lại vô ích.
  const staleKeys =
    !mine &&
    m.status === 'undecryptable' &&
    /Bad MAC|No record|No session|Invalid/.test(m.error ?? '');
  return (
    <li id={`msg-${m.id}`} className={`bubble-row ${mine ? 'mine' : 'theirs'}`}>
      <div className="bubble-stack">
        {copied && (
          <span className="copied-tip" role="status">
            {copied === 'ok' ? 'Đã sao chép' : 'Không sao chép được'}
          </span>
        )}
        <div className={`bubble ${m.status === 'undecryptable' ? 'bubble-broken' : ''}`}>
          <div className="bubble-content">
            {senderName && (
              <span className={`sender-name ${avatarClass(m.senderId)}`}>{senderName}</span>
            )}
            {m.text !== null ? (
              <Body text={m.text} loadMedia={loadMedia} />
            ) : (
              <p className="bubble-text muted">
                {held
                  ? 'Tin này đang được giữ lại vì người gửi vừa đổi thiết bị. Bấm “Đúng rồi, nhận tin mới” ở khung đỏ phía trên để đọc.'
                  : staleKeys
                    ? 'Tin này được gửi cho một lần đăng nhập cũ của bạn (trước khi xóa dữ liệu, hoặc ở trình duyệt khác) nên không đọc được ở máy này.'
                    : (m.error ?? 'Không đọc được tin này')}
              </p>
            )}

            <span className="bubble-meta">
              <span title={fullDateTime(m.createdAt)}>{time(m.createdAt)}</span>
              {mine && <StatusMark m={m} />}
            </span>
          </div>
          {!mine && <RiskBanner {...received} open={riskOpen} />}
        </div>
        {!mine && (
          <RiskFlag
            alerts={received.alerts}
            open={riskOpen}
            onToggle={() => setRiskOpen((v) => !v)}
          />
        )}
        {(onTogglePin || onDelete || copyable !== null) && (
          <ActionMenu
            className="msg-action"
            label="Tùy chọn tin nhắn"
            items={[
              ...(copyable !== null
                ? [
                    {
                      label: 'Sao chép',
                      icon: 'copy' as const,
                      onSelect: () =>
                        void copyText(copyable).then((ok) => setCopied(ok ? 'ok' : 'fail')),
                    },
                  ]
                : []),
              ...(onTogglePin && m.text !== null
                ? [
                    {
                      label: pinned ? 'Bỏ ghim tin' : 'Ghim tin',
                      icon: 'pin' as const,
                      onSelect: () => onTogglePin(m.id, !pinned),
                    },
                  ]
                : []),
              ...(onDelete
                ? [
                    {
                      label: 'Xóa ở phía tôi',
                      icon: 'trash' as const,
                      danger: true,
                      onSelect: () => onDelete(m.id),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {/* Chip cảm xúc ngay dưới (đè mép) bong bóng; nút "+cảm xúc" nằm cạnh bong bóng (CSS) */}
        <div className="bubble-foot">
          {mine && m.status === 'failed' && !m.pending?.permanentFailure && (
            <button type="button" className="link retry" onClick={() => onRetry?.(m.id)}>
              Thử lại
            </button>
          )}
          <Reactions
            reactions={reactions}
            onReact={
              onReact && m.messageId && m.text !== null
                ? (emoji, op) => onReact(m.messageId!, emoji, op)
                : undefined
            }
          />
        </div>
        {mine && (
          <SentRiskNote risk={m.risk} text={m.text === null ? null : analyzableText(m.text)} />
        )}
        {mine && m.status === 'failed' && m.error && <div className="bubble-error">{m.error}</div>}
      </div>
    </li>
  );
}

/* Dòng nhỏ báo đã sao chép tin */
.bubble-stack {
  position: relative;
}
.copied-tip {
  position: absolute;
  top: -22px;
  left: 50%;
  transform: translateX(-50%);
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--text);
  color: var(--bg);
  font-size: 0.72rem;
  white-space: nowrap;
  pointer-events: none;
  z-index: 5;
}
