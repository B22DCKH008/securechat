import { Fragment, useEffect, useMemo, useRef } from 'react';
import type { ReactionOp } from '../../features/messages/content';
import { buildTimeline } from '../../features/messages/timeline';
import type { LocalMessage } from '../../storage';
import type { LoadMedia } from './MediaAttachment';
import { MessageBubble } from './MessageBubble';
import { dayKey, dayLabel } from '../../lib/dates';
import { systemText } from '../../features/messages/systemText';

/** Chỉ có ở hội thoại nhóm: hiện tên người gửi và câu cho tin hệ thống. */
export interface GroupContext {
  me: string;
  nameOf(userId: string): string;
}

interface Props {
  messages: LocalMessage[];
  onRetry(id: string): void;
  onRetryDecrypt?(): void;
  onReact?(messageId: string, emoji: string, op: ReactionOp): void;
  loadMedia?: LoadMedia;
  group?: GroupContext;
  /** Id cục bộ của các tin đã ghim. */
  pinnedIds?: string[];
  onTogglePin?(id: string, pin: boolean): void;
  onDelete?(id: string): void;
}

export function MessageList({
  messages,
  onRetry,
  onRetryDecrypt,
  onReact,
  loadMedia,
  group,
  pinnedIds,
  onTogglePin,
  onDelete,
}: Props) {
  const items = useMemo(() => buildTimeline(messages), [messages]);
  const endRef = useRef<HTMLLIElement>(null);
  // Theo số tin HIỂN THỊ: một reaction mới không kéo màn hình xuống cuối. Xóa tin (số tin giảm) cũng không
  // kéo xuống cuối, để người dùng ở yên chỗ đang đọc.
  const prevCount = useRef(0);
  useEffect(() => {
    if (items.length > prevCount.current) endRef.current?.scrollIntoView?.({ block: 'end' });
    prevCount.current = items.length;
  }, [items.length]);

  if (items.length === 0)
    return <p className="empty">Chưa có tin nhắn. Hãy gửi lời chào đầu tiên.</p>;
  return (
    <ul className="messages" aria-live="polite">
      {items.map(({ message, reactions }, i) => {
        const key = dayKey(message.createdAt);
        const newDay = key !== '' && (i === 0 || key !== dayKey(items[i - 1]!.message.createdAt));
        return (
          <Fragment key={message.id}>
            {newDay && (
              <li className="day-sep" aria-label={dayLabel(message.createdAt)}>
                <span>{dayLabel(message.createdAt)}</span>
              </li>
            )}
            {message.system ? (
              <li className="system-msg">
                <span>
                  {group ? systemText(message.system, group.me, group.nameOf) : 'Nhóm vừa thay đổi'}
                </span>
              </li>
            ) : (
              <MessageBubble
                senderName={
                  group &&
                  message.direction === 'in' &&
                  (i === 0 ||
                    newDay ||
                    items[i - 1]!.message.senderId !== message.senderId ||
                    items[i - 1]!.message.system !== undefined)
                    ? group.nameOf(message.senderId)
                    : undefined
                }
                m={message}
                reactions={reactions}
                onRetry={onRetry}
                onRetryDecrypt={onRetryDecrypt}
                onReact={onReact}
                loadMedia={loadMedia}
                pinned={pinnedIds?.includes(message.id)}
                onTogglePin={onTogglePin}
                onDelete={onDelete}
              />
            )}
          </Fragment>
        );
      })}
      <li ref={endRef} aria-hidden="true" />
    </ul>
  );
}
