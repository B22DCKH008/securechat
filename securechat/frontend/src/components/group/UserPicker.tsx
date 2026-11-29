import { useState } from 'react';
import type { UserRef } from '../../transport/types';
import { Icon } from '../ui/Icon';
import { UserSearch, type SearchApi } from '../contacts/UserSearch';
import { useNicknames } from '../../features/contacts/nicknames';

export interface PickedUser {
  userId: string;
  username?: string;
}

interface Props {
  me: string;
  api: SearchApi;
  /** Tìm chính xác theo tên (dự phòng khi dán tên đầy đủ). */
  lookup(username: string): Promise<UserRef>;
  picked: PickedUser[];
  onChange(next: PickedUser[]): void;
  /** Người đã có trong nhóm: không cho chọn lại. */
  exclude?: string[];
  max?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chọn thành viên: gõ một phần tên để hiện danh sách gợi ý (không bắt buộc là bạn bè), hoặc dán ID. */
export function UserPicker({ me, api, lookup, picked, onChange, exclude = [], max = 31 }: Props) {
  const [err, setErr] = useState<string>();
  const names = useNicknames((s) => s.names);

  const add = (u: PickedUser) => {
    setErr(undefined);
    if (u.userId === me) return setErr('Bạn đã ở trong nhóm');
    if (exclude.includes(u.userId)) return setErr('Người này đã ở trong nhóm');
    if (picked.some((p) => p.userId === u.userId)) return;
    if (picked.length >= max) return setErr(`Nhóm tối đa ${max + 1} người`);
    onChange([...picked, u]);
  };

  return (
    <div className="user-picker">
      <UserSearch
        api={api}
        className="in-dialog"
        placeholder="Gõ tên để tìm và thêm người"
        ariaLabel="Tìm người muốn thêm"
        exclude={[me, ...exclude, ...picked.map((p) => p.userId)]}
        onPick={(u) => add(u)}
        onSubmitRaw={(text) => {
          const t = text.replace(/^@/, '');
          if (UUID.test(t)) return add({ userId: t.toLowerCase() });
          lookup(t).then(
            (u) => add(u),
            () => setErr('Không tìm thấy người dùng này'),
          );
        }}
      />
      {err && <p className="field-error">{err}</p>}
      {picked.length > 0 && (
        <ul className="picked-list">
          {picked.map((p) => (
            <li key={p.userId}>
              <span>
                {names[p.userId] ?? (p.username ? `@${p.username}` : `${p.userId.slice(0, 8)}…`)}
              </span>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`Bỏ ${p.username ?? p.userId}`}
                onClick={() => onChange(picked.filter((x) => x.userId !== p.userId))}
              >
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
