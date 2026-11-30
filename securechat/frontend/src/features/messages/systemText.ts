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
    case 'avatar_changed':
      return `${actor} đã đổi ảnh nhóm`;
    case 'join_requested':
      return `${actor} đề xuất thêm ${list(ev.userIds)} · chờ chủ nhóm duyệt`;
    case 'join_request_declined':
      return `${actor} đã từ chối thêm ${list(ev.userIds)}`;
    case 'join_approval_changed':
      return ev.joinApproval === 'manual'
        ? `${actor} đã bật duyệt thành viên mới: người được thêm phải chờ chủ nhóm duyệt`
        : `${actor} đã tắt duyệt thành viên mới: thành viên thêm ai thì người đó vào nhóm ngay`;
    default:
      return 'Nhóm vừa thay đổi';
  }
}
