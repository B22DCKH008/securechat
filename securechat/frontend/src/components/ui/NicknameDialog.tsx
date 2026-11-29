import { useId, useState, type FormEvent } from 'react';
import { MAX_NICKNAME } from '../../features/contacts/nicknames';
import { shortId } from './peer';

interface Props {
  peerId: string;
  /** Cách gọi người này trong nhãn (vd. @username); mặc định là ID rút gọn. */
  peerLabel?: string;
  current?: string;
  onSave(name: string): void;
  onClose(): void;
}

/** Đặt hoặc đổi tên gợi nhớ cho một người. Tên chỉ lưu trên máy này, người kia không thấy. */
export function NicknameDialog({ peerId, peerLabel, current, onSave, onClose }: Props) {
  const [name, setName] = useState(current ?? '');
  const inputId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(name);
    onClose();
  };
  return (
    <div
      className="overlay"
      role="presentation"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${inputId}-title`}
        onSubmit={submit}
      >
        <h2 id={`${inputId}-title`}>{current ? 'Đổi tên gợi nhớ' : 'Đặt tên gợi nhớ'}</h2>
        <div className="field">
          <label htmlFor={inputId}>Tên gợi nhớ cho {peerLabel ?? shortId(peerId)}</label>
          <input
            id={inputId}
            value={name}
            maxLength={MAX_NICKNAME}
            autoFocus
            placeholder="Ví dụ: Minh Anh lớp D22"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <p className="dialog-hint">
          Chỉ bạn thấy tên này. Tên được lưu theo tài khoản nên đăng nhập ở thiết bị khác vẫn thấy.
        </p>
        {current && (
          <button
            type="button"
            className="link danger-link"
            onClick={() => {
              onSave('');
              onClose();
            }}
          >
            Xóa tên gợi nhớ
          </button>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="primary">
            Lưu
          </button>
        </div>
      </form>
    </div>
  );
}
