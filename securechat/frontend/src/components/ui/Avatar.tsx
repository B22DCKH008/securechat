import { useAvatarUrl, useGroupAvatarUrl } from '../../features/contacts/avatars';
import { Icon } from './Icon';
import { avatarClass, avatarText } from './peer';

interface Props {
  userId: string | undefined;
  /** Tên dùng cho chữ cái đầu khi chưa có ảnh. */
  name?: string;
  size?: 'sm' | 'lg';
  /** Chấm xanh "đang trực tuyến". */
  online?: boolean;
}

/** Ảnh đại diện của một người; chưa có ảnh thì hiện chữ cái đầu trên nền màu cố định theo người. */
export function Avatar({ userId, name, size, online }: Props) {
  const url = useAvatarUrl(userId);
  return (
    <span
      className={`avatar${size ? ` ${size}` : ''} ${avatarClass(userId)}${url ? ' has-photo' : ''}`}
      aria-hidden="true"
    >
      {url ? <img src={url} alt="" draggable={false} /> : avatarText(userId, name)}
      {online && <span className="avatar-online" />}
    </span>
  );
}

const GROUP_ICON = { sm: 22, lg: 34 } as const;

/** Ảnh nhóm (hình vuông bo góc); chưa có ảnh thì hiện biểu tượng nhóm. */
export function GroupAvatar({
  conversationId,
  size,
  online,
}: {
  conversationId: string;
  size?: 'sm' | 'lg';
  online?: boolean;
}) {
  const url = useGroupAvatarUrl(conversationId);
  return (
    <span
      className={`avatar avatar-group${size ? ` ${size}` : ''} ${avatarClass(conversationId)}${url ? ' has-photo' : ''}`}
      aria-hidden="true"
    >
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <Icon name="users" size={size ? GROUP_ICON[size] : 26} />
      )}
      {online && <span className="avatar-online" />}
    </span>
  );
}
