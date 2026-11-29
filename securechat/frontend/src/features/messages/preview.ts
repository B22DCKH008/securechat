import type { LocalMessage } from '../../storage';
import { parseContent } from './content';
import { systemText } from './systemText';

/**
 * Một dòng xem trước cho danh sách chat (kiểu WhatsApp). Chỉ dùng bản rõ đã giải mã trên máy.
 * Nhóm: thêm tên người gửi; tin của mình: "Bạn: ".
 */
export function previewText(
  m: LocalMessage,
  ctx: { me: string; isGroup: boolean; nameOf(userId: string): string },
): string {
  if (m.system) return systemText(m.system, ctx.me, ctx.nameOf);
  const mine = m.direction === 'out';
  let body: string;
  if (m.text === null) body = mine ? 'Tin đã gửi từ thiết bị khác' : 'Không đọc được tin này';
  else {
    const c = parseContent(m.text);
    if (c.type === 'text') body = c.text.replace(/\s+/g, ' ').trim();
    else if (c.type === 'media')
      body =
        c.media.kind === 'image'
          ? '📷 Ảnh'
          : c.media.kind === 'video'
            ? '🎬 Video'
            : `📎 ${c.media.name ?? 'Tệp'}`;
    else body = 'Tin nhắn';
  }
  if (mine && m.status === 'failed') body = `⚠ Gửi lỗi: ${body}`;
  const prefix = mine ? 'Bạn: ' : ctx.isGroup ? `${ctx.nameOf(m.senderId)}: ` : '';
  return prefix + body;
}
