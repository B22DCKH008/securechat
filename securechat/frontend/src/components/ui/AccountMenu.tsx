import { useEffect, useId, useRef, useState } from 'react';
import { useSettings, type ChatBg, type ListSide, type ThemeChoice } from '../../app/settings';
import { ChangePasswordDialog, type ChangePasswordApi } from '../account/ChangePasswordDialog';
import { RecoveryCodeDialog, type RecoveryCodeApi } from '../account/RecoveryCodeDialog';
import { Icon, type IconName } from './Icon';
import { Avatar } from './Avatar';
import { confirmDialog } from './confirm';
import { changeMyAvatar, removeMyAvatar, useAvatarUrl } from '../../features/contacts/avatars';
import { squareImage } from '../../lib/image';
import { BackupDialog } from '../backup/BackupDialog';
import type { BackupService } from '../../features/backup/backupService';

const THEMES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: 'system', label: 'Theo máy', icon: 'monitor' },
  { value: 'light', label: 'Sáng', icon: 'sun' },
  { value: 'dark', label: 'Tối', icon: 'moon' },
];

const LIST_SIDES: { value: ListSide; label: string }[] = [
  { value: 'left', label: 'Bên trái' },
  { value: 'right', label: 'Bên phải' },
];

const CHAT_BG_OPTIONS: { value: ChatBg; label: string }[] = [
  { value: 'default', label: 'Mặc định' },
  { value: 'stars', label: 'Bầu trời sao' },
  { value: 'ocean', label: 'Đáy biển' },
  { value: 'sunset', label: 'Hoàng hôn' },
  { value: 'sunrise', label: 'Bình minh' },
  { value: 'meadow', label: 'Đồng cỏ' },
];

interface Props {
  api: ChangePasswordApi & RecoveryCodeApi;
  username?: string;
  onLogout(wipe: boolean): void;
  /** id của chính mình (ảnh đại diện). */
  me?: string;
  /** null: không dùng Signal thật, ẩn mục sao lưu. */
  backup?: BackupService | null;
}

/** Nút tài khoản: giao diện sáng/tối, đổi mật khẩu, mã khôi phục, đăng xuất. */
export function AccountMenu({ api, username, onLogout, backup, me }: Props) {
  const myPhoto = useAvatarUrl(me);
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string>();
  const changePhoto = async (file: File) => {
    if (!me) return;
    setPhotoBusy(true);
    setPhotoErr(undefined);
    try {
      await changeMyAvatar(me, await squareImage(file));
    } catch (e) {
      setPhotoErr((e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  };
  const { theme, setTheme, chatBg, setChatBg, listSide, setListSide } = useSettings();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'password' | 'recovery' | 'backup' | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const bgLabelId = useId();
  const sideLabelId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div
      className="menu-wrap"
      ref={wrap}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        className={`icon-btn${myPhoto ? ' photo-btn' : ''}`}
        aria-label="Tài khoản và giao diện"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {myPhoto ? <Avatar userId={me} size="sm" /> : <Icon name="user" />}
      </button>
      {open && (
        <div className="menu">
          {username && (
            <p className="menu-user">
              Đang đăng nhập: <strong>@{username}</strong>
            </p>
          )}
          <p className="menu-label" id={labelId}>
            Giao diện
          </p>
          <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
            {THEMES.map((t) => (
              <label key={t.value}>
                <input
                  type="radio"
                  name="theme"
                  value={t.value}
                  checked={theme === t.value}
                  onChange={() => setTheme(t.value)}
                />
                <Icon name={t.icon} size={18} />
                {t.label}
              </label>
            ))}
          </div>
          <p className="menu-label" id={sideLabelId}>
            Vị trí danh sách chat
          </p>
          <div className="segmented two" role="radiogroup" aria-labelledby={sideLabelId}>
            {LIST_SIDES.map((o) => (
              <label key={o.value}>
                <input
                  type="radio"
                  name="list-side"
                  value={o.value}
                  checked={listSide === o.value}
                  onChange={() => setListSide(o.value)}
                />
                {o.label}
              </label>
            ))}
          </div>
          <p className="menu-label" id={bgLabelId}>
            Hình nền khung chat
          </p>
          <div className="wall-picker" role="radiogroup" aria-labelledby={bgLabelId}>
            {CHAT_BG_OPTIONS.map((b) => (
              <label key={b.value} title={b.label}>
                <input
                  type="radio"
                  name="chat-bg"
                  value={b.value}
                  checked={chatBg === b.value}
                  onChange={() => setChatBg(b.value)}
                />
                <span className="wall-swatch" data-bg={b.value} aria-hidden="true" />
                <span className="wall-name">{b.label}</span>
              </label>
            ))}
          </div>
          {me && (
            <div className="menu-photo">
              <Avatar userId={me} name={username} size="lg" />
              <input
                ref={photoInput}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp,image/gif"
                aria-label="Chọn ảnh đại diện"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void changePhoto(f);
                }}
              />
              <span className="menu-photo-actions">
                <button
                  type="button"
                  className="link"
                  disabled={photoBusy}
                  onClick={() => photoInput.current?.click()}
                >
                  {photoBusy ? 'Đang tải ảnh…' : myPhoto ? 'Đổi ảnh đại diện' : 'Thêm ảnh đại diện'}
                </button>
                {myPhoto && (
                  <button
                    type="button"
                    className="link danger-link"
                    disabled={photoBusy}
                    onClick={() =>
                      void removeMyAvatar(me).catch((e: Error) => setPhotoErr(e.message))
                    }
                  >
                    Xóa ảnh
                  </button>
                )}
              </span>
              {photoErr && <p className="field-error">{photoErr}</p>}
            </div>
          )}
          <p className="menu-label">Tài khoản</p>
          <button
            type="button"
            className="menu-item neutral"
            onClick={() => {
              setOpen(false);
              setDialog('password');
            }}
          >
            <Icon name="lock" />
            Đổi mật khẩu
          </button>
          <button
            type="button"
            className="menu-item neutral"
            onClick={() => {
              setOpen(false);
              setDialog('recovery');
            }}
          >
            <Icon name="key" />
            Tạo mã khôi phục mới
          </button>
          {backup && (
            <button
              type="button"
              className="menu-item neutral"
              onClick={() => {
                setOpen(false);
                setDialog('backup');
              }}
            >
              <Icon name="shield" />
              Sao lưu tin nhắn
            </button>
          )}
          <button type="button" className="menu-item" onClick={() => onLogout(false)}>
            <Icon name="logout" />
            Đăng xuất
          </button>
          <button
            type="button"
            className="menu-item"
            title="Dùng khi đây là máy dùng chung. Lần đăng nhập sau sẽ tạo khóa mới và không đọc lại được tin cũ."
            onClick={() => {
              void confirmDialog({
                title: 'Đăng xuất và xóa dữ liệu trên máy này?',
                message:
                  'Khóa mã hóa và lịch sử chat trên máy này sẽ bị xóa. Tin cũ sẽ không đọc lại được ở đây (trừ khi bạn đã bật sao lưu), và người khác sẽ thấy mã an toàn của bạn thay đổi.',
                confirmLabel: 'Xóa và đăng xuất',
                danger: true,
              }).then((ok) => ok && onLogout(true));
            }}
          >
            <Icon name="close" />
            Đăng xuất và xóa dữ liệu trên máy này
          </button>
        </div>
      )}
      {dialog === 'password' && <ChangePasswordDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'backup' && backup && (
        <BackupDialog backup={backup} onClose={() => setDialog(null)} />
      )}
      {dialog === 'recovery' && <RecoveryCodeDialog api={api} onClose={() => setDialog(null)} />}
    </div>
  );
}
