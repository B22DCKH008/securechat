// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyState } from '../../src/app/session';
import { KeyStateBanner } from '../../src/components/warnings/KeyStateBanner';

afterEach(cleanup);

function fakeSession(initial: KeyState) {
  let state = initial;
  const listeners = new Set<(s: KeyState) => void>();
  return {
    keyState: () => state,
    onKeyState: (l: (s: KeyState) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    reclaimKeys: vi.fn(async () => {
      state = 'ok';
      for (const l of listeners) l('ok');
    }),
  };
}

describe('dải "khóa đang ở nơi khác"', () => {
  it('không hiện khi khóa là của máy này', () => {
    const { container } = render(<KeyStateBanner session={fakeSession('ok')} />);
    expect(container.textContent).toBe('');
  });

  it('không còn khuyên "đăng xuất rồi đăng nhập lại" (đăng xuất giữ khóa nên vô ích)', () => {
    render(<KeyStateBanner session={fakeSession('replaced')} />);
    expect(screen.getByRole('alert').textContent).not.toMatch(/đăng nhập lại/i);
  });

  it('phải xác nhận; hủy thì không làm gì, đồng ý thì đăng ký lại khóa và ẩn dải', async () => {
    const session = fakeSession('replaced');
    const confirm = vi.spyOn(window, 'confirm');
    render(<KeyStateBanner session={session} />);
    const btn = screen.getByRole('button', { name: 'Dùng tài khoản trên máy này' });

    confirm.mockReturnValueOnce(false);
    fireEvent.click(btn);
    expect(session.reclaimKeys).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    fireEvent.click(btn);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(session.reclaimKeys).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });

  it('đăng ký lại lỗi: báo lỗi, vẫn giữ dải', async () => {
    const session = fakeSession('replaced');
    session.reclaimKeys.mockRejectedValueOnce(new Error('mạng'));
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    render(<KeyStateBanner session={session} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dùng tài khoản trên máy này' }));
    expect(await screen.findByText(/Chưa chuyển sang máy này được: mạng/)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
