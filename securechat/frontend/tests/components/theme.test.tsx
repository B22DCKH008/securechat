// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, useSettings } from '../../src/app/settings';
import { AccountMenu } from '../../src/components/ui/AccountMenu';
import { MODE_TEXT } from '../../src/components/warnings/AiStatus';

const fakeApi = { changePassword: vi.fn(), newRecoveryCode: vi.fn() };

describe('giao diện sáng/tối', () => {
  beforeEach(() => {
    localStorage.clear();
    useSettings.setState({
      theme: 'system',
      aiEnabled: true,
      chatBg: 'default',
      listSide: 'right',
    });
    applyTheme('system');
  });
  afterEach(cleanup);

  it('applyTheme: system bỏ data-theme để CSS theo hệ điều hành; light/dark ghi đè', () => {
    const root = document.documentElement;
    applyTheme('dark');
    expect(root.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(root.dataset.theme).toBe('light');
    applyTheme('system');
    expect(root.dataset.theme).toBeUndefined();
  });

  it('chọn trong menu tài khoản thì lưu lại, giữ nguyên cài đặt cảnh báo', () => {
    render(<AccountMenu api={fakeApi} onLogout={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    fireEvent.click(screen.getByRole('radio', { name: /Tối/ }));
    expect(useSettings.getState().theme).toBe('dark');
    expect(JSON.parse(localStorage.getItem('securechat.settings')!)).toEqual({
      aiEnabled: true,
      theme: 'dark',
      chatBg: 'default',
      listSide: 'right',
    });
  });

  it('chọn hình nền khung chat thì lưu lại, không đổi sáng/tối', () => {
    render(<AccountMenu api={fakeApi} onLogout={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    fireEvent.click(screen.getByRole('radio', { name: /Bầu trời sao/ }));
    expect(useSettings.getState().chatBg).toBe('stars');
    expect(JSON.parse(localStorage.getItem('securechat.settings')!)).toEqual({
      aiEnabled: true,
      theme: 'system',
      chatBg: 'stars',
      listSide: 'right',
    });
  });

  it('vị trí danh sách chat: mặc định bên phải; chọn bên trái thì lưu lại', () => {
    expect(useSettings.getState().listSide).toBe('right');
    render(<AccountMenu api={fakeApi} onLogout={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    expect((screen.getByRole('radio', { name: 'Bên phải' }) as HTMLInputElement).checked).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Bên trái' }));
    expect(useSettings.getState().listSide).toBe('left');
    expect(JSON.parse(localStorage.getItem('securechat.settings')!).listSide).toBe('left');
  });

  it('cài đặt cũ chưa có listSide (hoặc giá trị lạ) thì dùng mặc định bên phải', async () => {
    localStorage.setItem(
      'securechat.settings',
      JSON.stringify({ aiEnabled: true, theme: 'dark', chatBg: 'stars', listSide: 'giữa' }),
    );
    vi.resetModules();
    const fresh = await import('../../src/app/settings');
    expect(fresh.useSettings.getState().listSide).toBe('right');
    expect(fresh.useSettings.getState().theme).toBe('dark');
    localStorage.setItem('securechat.settings', JSON.stringify({ aiEnabled: true, theme: 'dark' }));
    vi.resetModules();
    expect((await import('../../src/app/settings')).useSettings.getState().listSide).toBe('right');
  });

  it('đăng xuất thường GIỮ khóa và lịch sử trên máy (wipe = false)', () => {
    const onLogout = vi.fn();
    render(<AccountMenu api={fakeApi} onLogout={onLogout} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(onLogout).toHaveBeenCalledOnce();
    expect(onLogout).toHaveBeenCalledWith(false);
  });

  it('"Đăng xuất và xóa dữ liệu" phải xác nhận; từ chối thì không làm gì', async () => {
    const onLogout = vi.fn();
    const confirm = vi.spyOn(window, 'confirm');
    render(<AccountMenu api={fakeApi} onLogout={onLogout} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    const wipe = screen.getByRole('button', { name: /Đăng xuất và xóa dữ liệu/ });

    confirm.mockReturnValueOnce(false);
    fireEvent.click(wipe);
    await new Promise((r) => setTimeout(r, 0));
    expect(onLogout).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    fireEvent.click(wipe);
    await waitFor(() => expect(onLogout).toHaveBeenCalledWith(true));
    confirm.mockRestore();
  });
});

describe('chữ của chế độ cảnh báo', () => {
  it('không bao giờ nói "an toàn"; lỗi thì nói rõ là không hoạt động', () => {
    for (const t of Object.values(MODE_TEXT)) expect(t.toLowerCase()).not.toContain('an toàn');
    expect(MODE_TEXT.failed).toMatch(/không hoạt động/);
    expect(MODE_TEXT.disabled).toMatch(/tắt/);
  });
});
