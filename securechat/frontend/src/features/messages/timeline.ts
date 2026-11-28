/**
 * Dựng dòng thời gian hiển thị từ các tin đã lưu: reaction không thành bong bóng riêng mà gắn vào tin gốc.
 *
 * Quy tắc:
 *  - Mỗi người có tối đa MỘT reaction trên một tin; thao tác mới nhất (theo seq) thắng.
 *    Tin đang gửi (chưa có seq) đứng cuối nên là mới nhất.
 *  - Người thả là senderId do SERVER gán, không lấy từ nội dung.
 *  - Chỉ gắn vào tin gốc có trong CÙNG danh sách (cùng hội thoại). Chưa có tin gốc thì giữ lại, tự gắn
 *    khi tin gốc xuất hiện vì mỗi lần vẽ đều tính lại từ đầu.
 *  - Reaction gửi lỗi không được tính.
 */
import type { LocalMessage } from '../../storage';
import { parseContent } from './content';

export interface ReactionSummary {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface TimelineItem {
  message: LocalMessage;
  reactions: ReactionSummary[];
}

/** `messages` phải đã sắp xếp theo thứ tự của `sortMessages`. */
export function buildTimeline(messages: LocalMessage[]): TimelineItem[] {
  const latest = new Map<string, Map<string, { emoji: string | null; mine: boolean }>>();
  const visible: LocalMessage[] = [];
  for (const m of messages) {
    const c = m.text === null ? null : parseContent(m.text);
    if (c?.type !== 'reaction') {
      visible.push(m);
      continue;
    }
    if (m.status === 'failed') continue;
    let bySender = latest.get(c.target);
    if (!bySender) latest.set(c.target, (bySender = new Map()));
    const mine = m.direction === 'out';
    if (c.op === 'add') bySender.set(m.senderId, { emoji: c.emoji, mine });
    else if (bySender.get(m.senderId)?.emoji === c.emoji)
      bySender.set(m.senderId, { emoji: null, mine });
  }
  return visible.map((message) => {
    const summary = new Map<string, ReactionSummary>();
    for (const r of (message.messageId ? latest.get(message.messageId) : undefined)?.values() ??
      []) {
      if (r.emoji === null) continue;
      const s = summary.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
      s.count += 1;
      s.mine ||= r.mine;
      summary.set(r.emoji, s);
    }
    return { message, reactions: [...summary.values()] };
  });
}
