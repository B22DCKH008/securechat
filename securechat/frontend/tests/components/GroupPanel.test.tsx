// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupPanel, type GroupChat } from '../../src/components/group/GroupPanel';
import { systemText } from '../../src/features/messages/systemText';
import type {
  Conversation,
  GroupMember,
  JoinApproval,
  JoinRequest,
} from '../../src/transport/types';

afterEach(cleanup);

const OWNER = 'owner-0000-4000-8000-000000000001';
const MEMBER = 'member-000-4000-8000-000000000002';
const NEWBIE = 'newbie-000-4000-8000-000000000003';
const names: Record<string, string> = { [OWNER]: 'chu', [MEMBER]: 'tv', [NEWBIE]: 'moi' };
const nameOf = (id: string) => names[id] ?? id.slice(0, 8);

function setup(me: string, joinApproval: JoinApproval, requests: JoinRequest[] = []) {
  const members: GroupMember[] = [
    { userId: OWNER, role: 'owner', joinedSeq: 0, joinedAt: '' },
    { userId: MEMBER, role: 'member', joinedSeq: 0, joinedAt: '' },
  ];
  const chat: GroupChat = {
    groupMembers: vi.fn(async () => members),
    addGroupMembers: vi.fn(async () => []),
    removeGroupMember: vi.fn(async () => {}),
    leaveGroup: vi.fn(async () => {}),
    renameGroup: vi.fn(async () => {}),
    joinRequests: vi.fn(async () => requests),
    approveJoin: vi.fn(async () => {}),
    declineJoin: vi.fn(async () => {}),
    setJoinApproval: vi.fn(async () => {}),
    on: () => () => {},
    hasLeft: () => false,
  };
  const conv: Conversation = {
    id: 'g1',
    kind: 'group',
    lastSeq: 1,
    members: [OWNER, MEMBER],
    createdAt: '',
    title: 'Nhóm',
    joinApproval,
  };
  render(
    <GroupPanel
      conv={conv}
      me={me}
      chat={chat}
      lookup={vi.fn()}
      api={{ searchUsers: vi.fn(async () => []) } as never}
      nameOf={nameOf}
      online={new Set()}
      onClose={() => {}}
      onLeft={() => {}}
    />,
  );
  return chat;
}

const pending: JoinRequest = {
  userId: NEWBIE,
  username: 'moi',
  requestedBy: MEMBER,
  createdAt: '',
};

describe('nhóm: thêm thành viên và duyệt', () => {
  it('thành viên thường cũng thấy mục "Thêm thành viên" (không chỉ chủ nhóm)', async () => {
    setup(MEMBER, 'auto');
    expect(await screen.findByRole('heading', { name: 'Thêm thành viên' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Duyệt thành viên mới' })).toBeNull();
  });

  it('nhóm bật duyệt: thành viên thường được báo là người họ thêm phải chờ duyệt', async () => {
    setup(MEMBER, 'manual');
    expect(await screen.findByText(/người bạn thêm sẽ chờ chủ nhóm duyệt/)).toBeTruthy();
  });

  it('chủ nhóm chuyển chế độ duyệt', async () => {
    const chat = setup(OWNER, 'auto');
    fireEvent.click(await screen.findByRole('radio', { name: 'Chủ nhóm duyệt' }));
    await waitFor(() => expect(chat.setJoinApproval).toHaveBeenCalledWith('g1', 'manual'));
  });

  it('danh sách chờ: ai cũng thấy, chỉ chủ nhóm có nút Duyệt / Từ chối', async () => {
    setup(MEMBER, 'manual', [pending]);
    expect(await screen.findByText('Chờ duyệt (1)')).toBeTruthy();
    expect(screen.getByText('Đề xuất bởi bạn')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    cleanup();

    const chat = setup(OWNER, 'manual', [pending]);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(chat.approveJoin).toHaveBeenCalledWith('g1', NEWBIE));
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(chat.declineJoin).toHaveBeenCalledWith('g1', NEWBIE));
  });
});

describe('tin hệ thống của việc duyệt thành viên', () => {
  it('đề xuất / từ chối / đổi chế độ', () => {
    expect(
      systemText({ type: 'join_requested', actorId: MEMBER, userIds: [NEWBIE] }, OWNER, nameOf),
    ).toBe('tv đề xuất thêm moi · chờ chủ nhóm duyệt');
    expect(
      systemText(
        { type: 'join_request_declined', actorId: OWNER, userIds: [NEWBIE] },
        OWNER,
        nameOf,
      ),
    ).toBe('Bạn đã từ chối thêm moi');
    expect(
      systemText(
        { type: 'join_approval_changed', actorId: OWNER, joinApproval: 'manual' },
        MEMBER,
        nameOf,
      ),
    ).toMatch(/^chu đã bật duyệt thành viên mới/);
    expect(
      systemText(
        { type: 'join_approval_changed', actorId: OWNER, joinApproval: 'auto' },
        MEMBER,
        nameOf,
      ),
    ).toMatch(/^chu đã tắt duyệt thành viên mới/);
  });
});
