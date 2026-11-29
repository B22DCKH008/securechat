// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SecurityPanel, groupDigits } from '../../src/components/warnings/SecurityPanel';

afterEach(cleanup);
const current = '1'.repeat(60);
const pending = '2'.repeat(60);

function chat(info: { current: string | null; pending: string | null } | null) {
  return {
    safetyInfo: vi.fn(async () => info),
    trustPeer: vi.fn(async () => {}),
    on: () => () => {},
  };
}

describe('SecurityPanel', () => {
  it('bình thường: không hiện gì (nút Mã an toàn đã bỏ khỏi giao diện)', async () => {
    const c = chat({ current, pending: null });
    const { container } = render(<SecurityPanel chat={c} conversationId="c" />);
    await vi.waitFor(() => expect(c.safetyInfo).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('khóa đổi: cảnh báo, hiện mã MỚI, chỉ tin cậy khi người dùng bấm, đúng mã đã hiển thị', async () => {
    const c = chat({ current, pending });
    render(<SecurityPanel chat={c} conversationId="c" />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(groupDigits(pending));
    expect(c.trustPeer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /tin cậy khóa mới/ }));
    await waitFor(() => expect(c.trustPeer).toHaveBeenCalledWith('c', pending));
  });

  it('mô-đun mock: không hiện gì', async () => {
    const c = chat(null);
    const view = render(<SecurityPanel chat={c} conversationId="c" />);
    await waitFor(() => expect(c.safetyInfo).toHaveBeenCalled());
    expect(view.container.textContent).toBe('');
  });
});
