import type { Conversation } from '../../transport/types';

/**
 * Tên hiển thị của nhóm: tên đã đặt, hoặc (chưa đặt) tên các thành viên khác ghép lại. Chuỗi dài được
 * cắt bằng CSS (text-overflow: ellipsis) nên ở đây không tự cắt.
 */
export function groupTitle(
  conv: Pick<Conversation, 'title' | 'members'>,
  me: string,
  nameOf: (userId: string) => string,
): string {
  const t = conv.title?.trim();
  if (t) return t;
  const others = conv.members.filter((u) => u !== me).map(nameOf);
  return others.length ? others.join(', ') : 'Nhóm chỉ có bạn';
}
