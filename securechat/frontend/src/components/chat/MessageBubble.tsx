import { parseContent, type ReactionOp } from '../../features/messages/content';
import type { ReactionSummary } from '../../features/messages/timeline';
import type { LocalMessage, MessageStatus } from '../../storage';
import { MediaAttachment, type LoadMedia } from './MediaAttachment';
import { Reactions } from './Reactions';
import { RiskBanner } from '../warnings/RiskBanner';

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

const fmt = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
function time(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : fmt.format(d);
}

interface Props {
  m: LocalMessage;
  onRetry?(id: string): void;
  /** Thử giải mã lại các tin còn giữ ciphertext (sau lỗi tạm thời). */
  onRetryDecrypt?(): void;
  reactions?: ReactionSummary[];
  onReact?(messageId: string, emoji: string, op: ReactionOp): void;
  loadMedia?: LoadMedia;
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
  onRetryDecrypt,
  reactions = [],
  onReact,
  loadMedia,
}: Props) {
  const mine = m.direction === 'out';
  return (
    <li className={`bubble-row ${mine ? 'mine' : 'theirs'}`}>
      <div className="bubble-stack">
        <div className={`bubble ${m.status === 'undecryptable' ? 'bubble-broken' : ''}`}>
          <div className="bubble-content">
            {m.text !== null ? (
              <Body text={m.text} loadMedia={loadMedia} />
            ) : (
              <p className="bubble-text muted">{m.error ?? 'Không giải mã được tin này'}</p>
            )}
            {!mine && m.status === 'undecryptable' && m.sealed && onRetryDecrypt && (
              <button type="button" className="link" onClick={onRetryDecrypt}>
                Thử giải mã lại
              </button>
            )}
          </div>
          {!mine && <RiskBanner risk={m.risk} />}
        </div>
        <div className="bubble-foot">
          <div className="bubble-meta">
            <span>{time(m.createdAt)}</span>
            {mine && <span className={`st st-${m.status}`}>{statusLabel(m)}</span>}
            {mine && m.status === 'failed' && !m.pending?.permanentFailure && (
              <button type="button" className="link" onClick={() => onRetry?.(m.id)}>
                Thử lại
              </button>
            )}
          </div>
          <Reactions
            reactions={reactions}
            onReact={
              onReact && m.messageId && m.text !== null
                ? (emoji, op) => onReact(m.messageId!, emoji, op)
                : undefined
            }
          />
        </div>
        {mine && m.status === 'failed' && m.error && <div className="bubble-error">{m.error}</div>}
      </div>
    </li>
  );
}
