import type { SystemEvent } from '../../transport/protocol';

/** Câu hiển thị cho một sự kiện nhóm. `nameOf` trả tên đã biết; người hiện tại là "Bạn". */
export function systemText(ev: SystemEvent, me: string, nameOf: (id: string) => string): string {
  const who = (id: string) => (id === me ? 'Bạn' : nameOf(id));
  const list = (ids: string[] = []) => ids.map(who).join(', ');
  const actor = who(ev.actorId);
  switch (ev.type) {
    case 'group_created':
      return ev.title ? `${actor} đã tạo nhóm "${ev.title}"` : `${actor} đã tạo nhóm`;
    case 'members_added':
      return `${actor} đã thêm ${list(ev.userIds)} vào nhóm`;
    case 'member_removed': {
      const base = `${actor} đã xóa ${list(ev.userIds)} khỏi nhóm`;
      return ev.newOwnerId ? `${base}. ${who(ev.newOwnerId)} là chủ nhóm mới` : base;
    }
    case 'member_left': {
      const base = `${list(ev.userIds?.length ? ev.userIds : [ev.actorId])} đã rời nhóm`;
      return ev.newOwnerId ? `${base}. ${who(ev.newOwnerId)} là chủ nhóm mới` : base;
    }
    case 'title_changed':
      return ev.title ? `${actor} đã đổi tên nhóm thành "${ev.title}"` : `${actor} đã xóa tên nhóm`;
    default:
      return 'Nhóm vừa thay đổi';
  }
}
