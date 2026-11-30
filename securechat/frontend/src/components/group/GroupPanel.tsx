import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Avatar } from '../ui/Avatar';
import type {
  Conversation,
  GroupMember,
  JoinApproval,
  JoinRequest,
  UserRef,
} from '../../transport/types';
import { Icon } from '../ui/Icon';
import { MAX_GROUP_TITLE } from './CreateGroupDialog';
import { UserPicker, type PickedUser } from './UserPicker';
import type { SearchApi } from '../contacts/UserSearch';
import { groupTitle } from '../../features/messages/groupName';
import { confirmDialog } from '../ui/confirm';
import { GroupAvatar } from '../ui/Avatar';
import { squareImage } from '../../lib/image';
import {
  changeGroupAvatar,
  removeGroupAvatar,
  useGroupAvatarUrl,
} from '../../features/contacts/avatars';

/** Khoảng gộp các lần tải lại thành viên khi có sự kiện liên tục. */
const RELOAD_DEBOUNCE_MS = 1500;

export interface GroupChat {
  groupMembers(conversationId: string): Promise<GroupMember[]>;
  /** Trả id người đang chờ chủ nhóm duyệt (rỗng = tất cả đã vào nhóm). */
  addGroupMembers(conversationId: string, users: PickedUser[]): Promise<string[]>;
  removeGroupMember(conversationId: string, userId: string): Promise<void>;
  leaveGroup(conversationId: string): Promise<void>;
  renameGroup(conversationId: string, title: string): Promise<void>;
  joinRequests(conversationId: string): Promise<JoinRequest[]>;
  approveJoin(conversationId: string, userId: string): Promise<void>;
  declineJoin(conversationId: string, userId: string): Promise<void>;
  setJoinApproval(conversationId: string, mode: JoinApproval): Promise<void>;
  /** Có tin mới (kể cả tin hệ thống) trong hội thoại: dùng để tải lại thành viên/yêu cầu. */
  on(event: 'changed', cb: (v: { conversationId: string }) => void): () => void;
  /** Trạng thái mới nhất (props `conv` có thể chưa kịp cập nhật khi sự kiện tới). */
  hasLeft(conversationId: string): boolean;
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

/** Giống backend (domain.MaxGroupMembers): giới hạn fan-out từng cặp. */
const MAX_GROUP_MEMBERS = 32;

const APPROVAL_OPTIONS: { value: JoinApproval; label: string; hint: string }[] = [
  { value: 'auto', label: 'Tự động', hint: 'Thành viên thêm ai thì người đó vào nhóm ngay.' },
  {
    value: 'manual',
    label: 'Chủ nhóm duyệt',
    hint: 'Thành viên thêm ai thì phải chờ bạn duyệt. Bạn thêm thì vào ngay.',
  },
];

/**
 * Thông tin nhóm: đổi tên, thành viên, thêm người (mọi thành viên), duyệt thành viên mới (chủ nhóm),
 * xóa (chủ nhóm), rời nhóm.
 */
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
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [err, setErr] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<PickedUser[]>([]);
  const [title, setTitle] = useState(conv.title ?? '');
  const [editing, setEditing] = useState(false);
  const approvalLabel = useId();

  const load = useCallback(
    () =>
      Promise.all([chat.groupMembers(conv.id), chat.joinRequests(conv.id)]).then(
        ([m, r]) => {
          setMembers(m);
          setRequests(r);
        },
        (e: Error) => setErr(e.message),
      ),
    [chat, conv.id],
  );
  useEffect(() => {
    if (!conv.left) void load();
  }, [load, conv.left, conv.members.length]);
  // Tin hệ thống (đề xuất, duyệt, từ chối…) đến từ người khác: tải lại cho khớp.
  // Sự kiện 'changed' đến theo từng tin/biên nhận/reaction: gộp lại, tối đa một lần tải mỗi 1,5 giây
  // (mỗi lần tải là 2 request; không gộp thì dễ vượt giới hạn tần suất của server).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = chat.on('changed', ({ conversationId }) => {
      // Vừa rời / bị xóa: không tải nữa (server trả 403).
      if (conversationId !== conv.id || chat.hasLeft(conv.id) || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!chat.hasLeft(conv.id)) void load();
      }, RELOAD_DEBOUNCE_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [chat, conv.id, load]);

  const isOwner = members.some((m) => m.userId === me && m.role === 'owner');
  const photoInput = useRef<HTMLInputElement>(null);
  const groupPhoto = useGroupAvatarUrl(conv.id);
  const mode: JoinApproval = conv.joinApproval ?? 'auto';
  const needsApproval = mode === 'manual' && !isOwner;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    setNote(undefined);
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
          <GroupAvatar conversationId={conv.id} size="lg" />
          {isOwner && !conv.left && (
            <div className="group-photo-actions">
              <input
                ref={photoInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                aria-label="Chọn ảnh nhóm"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file)
                    void run(async () => changeGroupAvatar(conv.id, await squareImage(file)));
                }}
              />
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => photoInput.current?.click()}
              >
                Đổi ảnh nhóm
              </button>
              {groupPhoto && (
                <button
                  type="button"
                  className="link-btn"
                  disabled={busy}
                  onClick={() => void run(() => removeGroupAvatar(conv.id))}
                >
                  Xóa ảnh
                </button>
              )}
            </div>
          )}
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
        {note && (
          <p className="group-note" role="status">
            {note}
          </p>
        )}

        {isOwner && !conv.left && (
          <section className="group-section">
            <h4 id={approvalLabel}>Duyệt thành viên mới</h4>
            <div className="segmented two" role="radiogroup" aria-labelledby={approvalLabel}>
              {APPROVAL_OPTIONS.map((o) => (
                <label key={o.value}>
                  <input
                    type="radio"
                    name={`join-approval-${conv.id}`}
                    value={o.value}
                    checked={mode === o.value}
                    disabled={busy}
                    onChange={() => void run(() => chat.setJoinApproval(conv.id, o.value))}
                  />
                  {o.label}
                </label>
              ))}
            </div>
            <p className="muted small">{APPROVAL_OPTIONS.find((o) => o.value === mode)!.hint}</p>
          </section>
        )}

        {!conv.left && (
          <section className="group-section">
            <h4>Thêm thành viên</h4>
            {needsApproval && (
              <p className="muted small">
                Nhóm đang bật duyệt: người bạn thêm sẽ chờ chủ nhóm duyệt.
              </p>
            )}
            <UserPicker
              me={me}
              api={api}
              lookup={lookup}
              picked={adding}
              onChange={setAdding}
              exclude={[...members.map((m) => m.userId), ...requests.map((r) => r.userId)]}
              max={Math.max(0, MAX_GROUP_MEMBERS - members.length - requests.length)}
            />
            {adding.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const pending = await chat.addGroupMembers(conv.id, adding);
                    setAdding([]);
                    await load();
                    if (pending.length > 0)
                      setNote(
                        `Đã gửi đề xuất thêm ${pending.length} người. Họ sẽ vào nhóm khi chủ nhóm duyệt.`,
                      );
                  })
                }
              >
                {needsApproval
                  ? `Đề xuất thêm ${adding.length} người`
                  : `Thêm ${adding.length} người vào nhóm`}
              </button>
            )}
          </section>
        )}

        {!conv.left && requests.length > 0 && (
          <section className="group-section">
            <h4>Chờ duyệt ({requests.length})</h4>
            <ul className="member-list">
              {requests.map((r) => (
                <li key={r.userId}>
                  <Avatar userId={r.userId} name={nameOf(r.userId)} size="sm" />
                  <span className="member-main">
                    <span className="member-name">{nameOf(r.userId)}</span>
                    <span className="muted small">
                      Đề xuất bởi {r.requestedBy === me ? 'bạn' : nameOf(r.requestedBy)}
                    </span>
                  </span>
                  {isOwner && (
                    <span className="request-actions">
                      <button
                        type="button"
                        className="link"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await chat.approveJoin(conv.id, r.userId);
                            await load();
                          })
                        }
                      >
                        Duyệt
                      </button>
                      <button
                        type="button"
                        className="link danger-link"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await chat.declineJoin(conv.id, r.userId);
                            await load();
                          })
                        }
                      >
                        Từ chối
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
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
                        void confirmDialog({
                          title: `Xóa ${nameOf(m.userId)} khỏi nhóm?`,
                          message: 'Người này sẽ không còn nhận tin mới của nhóm.',
                          confirmLabel: 'Xóa khỏi nhóm',
                          danger: true,
                        }).then(
                          (ok) =>
                            ok &&
                            void run(async () => {
                              await chat.removeGroupMember(conv.id, m.userId);
                              await load();
                            }),
                        );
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
              void confirmDialog({
                title: `Rời khỏi nhóm "${groupTitle(conv, me, nameOf)}"?`,
                message: isOwner
                  ? 'Quyền chủ nhóm sẽ chuyển cho người vào nhóm sớm nhất.'
                  : 'Bạn sẽ không nhận tin mới của nhóm nữa. Lịch sử cũ vẫn được giữ trên máy.',
                confirmLabel: 'Rời nhóm',
                danger: true,
              }).then(
                (ok) =>
                  ok &&
                  void run(async () => {
                    await chat.leaveGroup(conv.id);
                    onLeft();
                  }),
              );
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
