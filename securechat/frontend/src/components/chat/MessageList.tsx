import { useEffect, useMemo, useRef } from 'react';
import type { ReactionOp } from '../../features/messages/content';
import { buildTimeline } from '../../features/messages/timeline';
import type { LocalMessage } from '../../storage';
import type { LoadMedia } from './MediaAttachment';
import { MessageBubble } from './MessageBubble';

interface Props {
  messages: LocalMessage[];
  onRetry(id: string): void;
  onRetryDecrypt?(): void;
  onReact?(messageId: string, emoji: string, op: ReactionOp): void;
  loadMedia?: LoadMedia;
}

export function MessageList({ messages, onRetry, onRetryDecrypt, onReact, loadMedia }: Props) {
  const items = useMemo(() => buildTimeline(messages), [messages]);
  const endRef = useRef<HTMLLIElement>(null);
  // Theo số tin HIỂN THỊ: một reaction mới không kéo màn hình xuống cuối.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [items.length]);

  if (items.length === 0)
    return <p className="empty">Chưa có tin nhắn. Hãy gửi lời chào đầu tiên.</p>;
  return (
    <ul className="messages" aria-live="polite">
      {items.map(({ message, reactions }) => (
        <MessageBubble
          key={message.id}
          m={message}
          reactions={reactions}
          onRetry={onRetry}
          onRetryDecrypt={onRetryDecrypt}
          onReact={onReact}
          loadMedia={loadMedia}
        />
      ))}
      <li ref={endRef} aria-hidden="true" />
    </ul>
  );
}
