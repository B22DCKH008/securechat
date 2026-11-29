import { useCallback, useEffect, useState } from 'react';
import { Avatar } from '../ui/Avatar';
import type { Conversation, GroupMember, UserRef } from '../../transport/types';
import { Icon } from '../ui/Icon';
import { avatarClass } from '../ui/peer';
import { MAX_GROUP_TITLE } from './CreateGroupDialog';
import { UserPicker, type PickedUser } from './UserPicker';
import type { SearchApi } from '../contacts/UserSearch';
import { groupTitle } from '../../features/messages/groupName';

export interface GroupChat {
  groupMembers(conversationId: string): Promise<GroupMember[]>;
  addGroupMembers(conversationId: string, users: PickedUser[]): Promise<void>;
  removeGroupMember(conversationId: string, userId: string): Promise<void>;
  leaveGroup(conversationId: string): Promise<void>;
  renameGroup(conversationId: string, title: string): Promise<void>;
}

interface Props {
  conv: Conversation;
  me: string;
  chat: GroupChat;
  lookup(username: string): Promise<UserRef>;
  api: SearchApi;
  /** Tên hiển thị một người (tên gợi nhớ > tên đăng nhập > ID rút gọn). */
  nameOf(userId: string): string;
  online: Set<string>;
  onClose(): void;
  onLeft(): void;
}

/** Thông tin nhóm: đổi tên, danh sách thành viên, thêm/xóa (chủ nhóm), rời nhóm. */
export function GroupPanel({
  conv,
  me,
  chat,
  lookup,
  api,
  nameOf,
  online,
  onClose,
  onLeft,
}: Props) {
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<PickedUser[]>([]);
  const [title, setTitle] = useState(conv.title ?? '');
  const [editing, setEditing] = useState(false);

  const load = useCallback(
    () => chat.groupMembers(conv.id).then(setMembers, (e: Error) => setErr(e.message)),
    [chat, conv.id],
  );
  useEffect(() => {
    if (!conv.left) void load();
  }, [load, conv.left, conv.members.length]);

  const isOwner = members.some((m) => m.userId === me && m.role === 'owner');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="gallery group-panel" aria-label="Thông tin nhóm">
      <header className="gallery-head">
        <button type="button" className="icon-btn ghost" aria-label="Đóng" onClick={onClose}>
          <Icon name="close" />
        </button>
        <h2>Thông tin nhóm</h2>
      </header>
      <div className="gallery-body">
        <div className="group-hero">
          <span className={`avatar lg ${avatarClass(conv.id)}`} aria-hidden="true">
            <Icon name="users" size={34} />
          </span>
          {editing ? (
            <form
              className="picker-row"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await chat.renameGroup(conv.id, title.trim());
                  setEditing(false);
                });
              }}
            >
              <input
                value={title}
                maxLength={MAX_GROUP_TITLE}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Tên nhóm mới"
                autoFocus
              />
              <button type="submit" className="primary" disabled={busy || !title.trim()}>
                Lưu
              </button>
            </form>
          ) : (
            <h3>
              <span className="group-name">{groupTitle(conv, me, nameOf)}</span>
              {isOwner && !conv.left && (
                <button
                  type="button"
                  className="icon-btn ghost"
                  aria-label="Đổi tên nhóm"
                  onClick={() => setEditing(true)}
                >
                  <Icon name="edit" size={16} />
                </button>
              )}
            </h3>
          )}
          <p className="muted small">
            {conv.left ? 'Bạn không còn ở trong nhóm này' : `Nhóm · ${members.length} thành viên`}
          </p>
        </div>

        {err && <p className="field-error">{err}</p>}

        {isOwner && !conv.left && (
          <section className="group-section">
            <h4>Thêm thành viên</h4>
            <UserPicker
              me={me}
              api={api}
              lookup={lookup}
              picked={adding}
              onChange={setAdding}
              exclude={members.map((m) => m.userId)}
              max={Math.max(0, 31 - (members.length - 1))}
            />
            {adding.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await chat.addGroupMembers(conv.id, adding);
                    setAdding([]);
                    await load();
                  })
                }
              >
                Thêm {adding.length} người vào nhóm
              </button>
            )}
          </section>
        )}

        {!conv.left && (
          <section className="group-section">
            <h4>{members.length} thành viên</h4>
            <ul className="member-list">
              {members.map((m) => (
                <li key={m.userId}>
                  <Avatar
                    userId={m.userId}
                    name={nameOf(m.userId)}
                    size="sm"
                    online={online.has(m.userId)}
                  />
                  <span className="member-main">
                    <span className="member-name">
                      {m.userId === me ? 'Bạn' : nameOf(m.userId)}
                    </span>
                    <span className="muted small">
                      {m.role === 'owner' ? 'Chủ nhóm' : 'Thành viên'}
                      {m.username && m.userId !== me ? ` · @${m.username}` : ''}
                    </span>
                  </span>
                  {isOwner && m.userId !== me && (
                    <button
                      type="button"
                      className="link danger-link"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Xóa ${nameOf(m.userId)} khỏi nhóm?`))
                          void run(async () => {
                            await chat.removeGroupMember(conv.id, m.userId);
                            await load();
                          });
                      }}
                    >
                      Xóa
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {!conv.left && (
          <button
            type="button"
            className="menu-item leave-btn"
            disabled={busy}
            onClick={() => {
              const warn = isOwner ? ' Quyền chủ nhóm sẽ chuyển cho người vào sớm nhất.' : '';
              if (window.confirm(`Rời khỏi nhóm "${groupTitle(conv, me, nameOf)}"?${warn}`))
                void run(async () => {
                  await chat.leaveGroup(conv.id);
                  onLeft();
                });
            }}
          >
            <Icon name="logout" />
            Rời nhóm
          </button>
        )}
      </div>
    </aside>
  );
}
