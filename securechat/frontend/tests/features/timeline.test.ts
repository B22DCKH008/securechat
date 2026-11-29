import { describe, expect, it } from 'vitest';
import { encodeReaction } from '../../src/features/messages/content';
import { buildTimeline } from '../../src/features/messages/timeline';
import type { LocalMessage } from '../../src/storage';

let n = 0;
const msg = (over: Partial<LocalMessage>): LocalMessage => ({
  id: `l${++n}`,
  clientMessageId: `c${n}`,
  messageId: `m${n}`,
  conversationId: 'c1',
  seq: n,
  senderId: 'peer',
  direction: 'in',
  text: 'chữ',
  status: 'received',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});
const react = (target: string, emoji: string, over: Partial<LocalMessage> = {}, op = 'add') =>
  msg({ text: encodeReaction(target, emoji, op as 'add'), ...over });

describe('buildTimeline', () => {
  it('gộp theo emoji, ẩn tin reaction, đánh dấu của mình', () => {
    const base = msg({ messageId: 'T' });
    const [item, ...rest] = buildTimeline([
      base,
      react('T', '👍'),
      react('T', '👍', { senderId: 'me', direction: 'out' }),
      react('T', '❤️', { senderId: 'other' }),
    ]);
    expect(rest).toEqual([]);
    expect(item!.reactions).toEqual([
      { emoji: '👍', count: 2, mine: true },
      { emoji: '❤️', count: 1, mine: false },
    ]);
  });

  it('mỗi người một reaction: cái mới nhất thắng; remove đúng emoji mới gỡ', () => {
    const base = msg({ messageId: 'T' });
    const list = [base, react('T', '👍'), react('T', '😂')];
    expect(buildTimeline(list)[0]!.reactions).toEqual([{ emoji: '😂', count: 1, mine: false }]);
    expect(buildTimeline([...list, react('T', '👍', {}, 'remove')])[0]!.reactions).toHaveLength(1);
    expect(buildTimeline([...list, react('T', '😂', {}, 'remove')])[0]!.reactions).toEqual([]);
  });

  it('tin bị lặp trong danh sách không làm tăng số đếm', () => {
    const base = msg({ messageId: 'T' });
    const r = react('T', '👍');
    expect(buildTimeline([base, r, r])[0]!.reactions[0]!.count).toBe(1);
  });

  it('reaction đến trước tin gốc vẫn gắn đúng; gửi lỗi thì không tính', () => {
    const early = react('T', '👍');
    expect(buildTimeline([early])).toEqual([]);
    const items = buildTimeline([
      early,
      msg({ messageId: 'T' }),
      react('T', '🙏', { senderId: 'me', direction: 'out', status: 'failed' }),
    ]);
    expect(items[0]!.reactions).toEqual([{ emoji: '👍', count: 1, mine: false }]);
  });

  it('không gắn reaction vào tin không có trong hội thoại này', () => {
    const items = buildTimeline([msg({ messageId: 'A' }), react('KHAC', '👍')]);
    expect(items).toHaveLength(1);
    expect(items[0]!.reactions).toEqual([]);
  });

  it('tin không giải mã được vẫn hiển thị', () => {
    expect(buildTimeline([msg({ text: null, status: 'undecryptable' })])).toHaveLength(1);
  });
});
