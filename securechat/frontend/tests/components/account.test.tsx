// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChangePasswordDialog } from '../../src/components/account/ChangePasswordDialog';
import { RecoverForm } from '../../src/components/account/RecoverForm';
import { RecoveryCodeDialog } from '../../src/components/account/RecoveryCodeDialog';
import { AccountMenu } from '../../src/components/ui/AccountMenu';
import { ApiError } from '../../src/transport/rest';

afterEach(cleanup);

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('đổi mật khẩu', () => {
  it('kiểm tra nhập lại trước khi gọi máy chủ', () => {
    const api = { changePassword: vi.fn() };
    render(<ChangePasswordDialog api={api} onClose={() => {}} />);
    type('Mật khẩu hiện tại', 'old-password-123');
    type('Mật khẩu mới', 'new-password-123');
    type('Nhập lại mật khẩu mới', 'new-password-124');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(screen.getByText('Mật khẩu nhập lại không khớp')).toBeTruthy();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('sai mật khẩu hiện tại thì báo rõ; đúng thì báo các thiết bị khác bị đăng xuất', async () => {
    const api = {
      changePassword: vi
        .fn()
        .mockRejectedValueOnce(new ApiError(403, 'wrong_password', 'wrong_password'))
        .mockResolvedValueOnce(undefined),
    };
    render(<ChangePasswordDialog api={api} onClose={() => {}} />);
    type('Mật khẩu hiện tại', 'old-password-123');
    type('Mật khẩu mới', 'new-password-123');
    type('Nhập lại mật khẩu mới', 'new-password-123');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Mật khẩu hiện tại không đúng');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText(/Các thiết bị khác đã bị đăng xuất/)).toBeTruthy();
    expect(api.changePassword).toHaveBeenLastCalledWith('old-password-123', 'new-password-123');
  });
});

describe('mã khôi phục', () => {
  it('tạo mã mới sau khi nhập mật khẩu, hiện mã dạng "123 456"', async () => {
    const api = { newRecoveryCode: vi.fn(async () => '123456') };
    render(<RecoveryCodeDialog api={api} onClose={() => {}} />);
    type('Mật khẩu hiện tại', 'current-password-1');
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mã' }));
    expect((await screen.findByLabelText('Mã khôi phục')).textContent).toBe('123 456');
    expect(api.newRecoveryCode).toHaveBeenCalledWith('current-password-1');
  });

  it('menu tài khoản mở hộp thoại đổi mật khẩu và hiện tên đăng nhập', () => {
    const api = { changePassword: vi.fn(), newRecoveryCode: vi.fn() };
    render(<AccountMenu api={api} username="alice" onLogout={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tài khoản và giao diện' }));
    expect(screen.getByText('@alice')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Đổi mật khẩu/ }));
    expect(screen.getByRole('dialog', { name: 'Đổi mật khẩu' })).toBeTruthy();
  });
});

describe('quên mật khẩu', () => {
  const fill = (code: string) => {
    type('Tên đăng nhập', 'dave');
    type('Mã khôi phục', code);
    type('Mật khẩu mới', 'recovered-password-1');
    type('Nhập lại mật khẩu mới', 'recovered-password-1');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu' }));
  };

  it('báo số lần thử còn lại, rồi thời gian khóa', async () => {
    const api = {
      recover: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiError(401, 'x', 'wrong_recovery_code', { attemptsBeforeLock: 1 }),
        )
        .mockRejectedValueOnce(
          new ApiError(429, 'x', 'recovery_locked', { retryAfterSeconds: 900 }),
        ),
    };
    render(<RecoverForm api={api} onBack={() => {}} onDone={() => {}} />);
    fill('111 111');
    expect((await screen.findByRole('alert')).textContent).toContain('Còn 1 lần thử');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('15 phút'));
    expect(api.recover).toHaveBeenCalledWith({
      username: 'dave',
      recoveryCode: '111111',
      newPassword: 'recovered-password-1',
    });
  });

  it('thành công: hiện mã MỚI rồi quay về đăng nhập', async () => {
    const onDone = vi.fn();
    const api = { recover: vi.fn(async () => '654321') };
    render(<RecoverForm api={api} onBack={() => {}} onDone={onDone} />);
    fill('123456');
    expect(await screen.findByText('654 321')).toBeTruthy();
    expect(screen.getByText(/mã mới/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /đăng nhập/ }));
    expect(onDone).toHaveBeenCalledWith('dave');
  });

  it('mã sai định dạng thì không gọi máy chủ', () => {
    const api = { recover: vi.fn() };
    render(<RecoverForm api={api} onBack={() => {}} onDone={() => {}} />);
    fill('12345');
    expect(screen.getByText('Mã khôi phục gồm 6 chữ số')).toBeTruthy();
    expect(api.recover).not.toHaveBeenCalled();
  });
});
