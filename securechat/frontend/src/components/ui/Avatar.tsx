import { useAvatarUrl } from '../../features/contacts/avatars';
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
