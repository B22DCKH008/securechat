import { useId, useState } from 'react';
import type { UserRef } from '../../transport/types';
import { Modal } from '../account/Modal';
import type { SearchApi } from '../contacts/UserSearch';
import { UserPicker, type PickedUser } from './UserPicker';

export const MAX_GROUP_TITLE = 64;

interface Props {
  me: string;
  api: SearchApi;
  lookup(username: string): Promise<UserRef>;
  /** Người được chọn sẵn (vd. tạo nhóm từ một cuộc trò chuyện 1:1). */
  initial?: PickedUser[];
  onCreate(title: string, members: PickedUser[]): Promise<void>;
  onClose(): void;
}

/** Tạo nhóm: chọn ít nhất một người; tên nhóm không bắt buộc (để trống = hiện tên các thành viên). */
export function CreateGroupDialog({ me, api, lookup, initial = [], onCreate, onClose }: Props) {
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState<PickedUser[]>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const titleId = useId();

  const submit = async () => {
    if (members.length === 0) return setErr('Hãy thêm ít nhất một người');
    setBusy(true);
    setErr(undefined);
    try {
      await onCreate(title.trim(), members);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Tạo nhóm mới" onClose={onClose} onSubmit={() => void submit()}>
      <div className="field">
        <label htmlFor={titleId}>Tên nhóm (không bắt buộc)</label>
        <input
          id={titleId}
          value={title}
          maxLength={MAX_GROUP_TITLE}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Để trống sẽ hiện tên các thành viên"
          autoFocus={initial.length === 0}
        />
      </div>
      <div className="field">
        <span className="field-label">Thành viên</span>
        <UserPicker me={me} api={api} lookup={lookup} picked={members} onChange={setMembers} />
      </div>
      {err && <p className="field-error">{err}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          Hủy
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Đang tạo…' : 'Tạo nhóm'}
        </button>
      </div>
    </Modal>
  );
}
