// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddFriendButton } from '../../src/components/contacts/AddFriendButton';
import { useFriends } from '../../src/features/contacts/friends';

const PEER = 'peer-1';
const entry = (userId: string) => ({ userId, username: 'u', since: '' });

function setup(over: Partial<ReturnType<typeof useFriends.getState>> = {}) {
  const request = vi.fn(async () => {});
  const accept = vi.fn(async () => {});
  useFriends.setState({
    friends: [],
    incoming: [],
    outgoing: [],
    loaded: true,
    request,
    accept,
    ...over,
  });
  return { request, accept };
}

beforeEach(() => setup());
afterEach(cleanup);

describe('nút kết bạn trong phòng chat', () => {
  it('chưa là bạn: hiện "Kết bạn", bấm thì gửi lời mời', async () => {
    const { request } = setup();
    render(<AddFriendButton peerId={PEER} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(PEER));
  });

  it('mình đã gửi lời mời: hiện trạng thái, không có nút bấm', () => {
    setup({ outgoing: [entry(PEER)] });
    render(<AddFriendButton peerId={PEER} />);
    expect(screen.getByText('Đã gửi lời mời kết bạn')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('người kia đã gửi lời mời: hiện "Chấp nhận lời mời kết bạn"', async () => {
    const { accept, request } = setup({ incoming: [entry(PEER)] });
    render(<AddFriendButton peerId={PEER} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận lời mời kết bạn' }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith(PEER));
    expect(request).not.toHaveBeenCalled();
  });

  it('đã là bạn, hoặc danh sách bạn chưa tải xong: không hiện gì (tránh nhảy nút)', () => {
    setup({ friends: [entry(PEER)] });
    const { container, rerender } = render(<AddFriendButton peerId={PEER} />);
    expect(container.textContent).toBe('');
    setup({ loaded: false });
    rerender(<AddFriendButton peerId={PEER} />);
    expect(container.textContent).toBe('');
  });

  it('gửi lời mời lỗi: báo lỗi, nút vẫn bấm lại được', async () => {
    setup({
      request: vi.fn(async () => {
        throw new Error('mạng lỗi');
      }),
    });
    render(<AddFriendButton peerId={PEER} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect(await screen.findByText('mạng lỗi')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Kết bạn' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});
