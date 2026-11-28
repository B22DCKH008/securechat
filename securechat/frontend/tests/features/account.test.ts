import { describe, expect, it } from 'vitest';
import {
  formatRecoveryCode,
  formatWait,
  normalizeRecoveryCode,
  passwordErrorText,
  recoverErrorText,
  validateRecoveryCode,
} from '../../src/features/auth/account';
import { parsePeerQuery } from '../../src/features/auth/validation';
import { ApiError } from '../../src/transport/rest';

describe('mã khôi phục', () => {
  it('nhận "123 456", "123-456"; hiển thị thành "123 456"', () => {
    expect(normalizeRecoveryCode(' 123 - 456 ')).toBe('123456');
    expect(validateRecoveryCode('123 456')).toBeNull();
    expect(validateRecoveryCode('12345')).not.toBeNull();
    expect(validateRecoveryCode('12a456')).not.toBeNull();
    expect(formatRecoveryCode('012345')).toBe('012 345');
  });

  it('thời gian chờ làm tròn lên', () => {
    expect(formatWait(900)).toBe('15 phút');
    expect(formatWait(61)).toBe('2 phút');
    expect(formatWait(3600)).toBe('1 giờ');
    expect(formatWait(86400)).toBe('24 giờ');
    expect(formatWait(5)).toBe('5 giây');
  });

  it('thông báo lỗi khôi phục dùng số liệu máy chủ trả về', () => {
    expect(
      recoverErrorText(new ApiError(401, 'x', 'wrong_recovery_code', { attemptsBeforeLock: 2 })),
    ).toContain('Còn 2 lần thử');
    expect(
      recoverErrorText(new ApiError(429, 'x', 'recovery_locked', { retryAfterSeconds: 900 })),
    ).toContain('15 phút');
    expect(recoverErrorText(new ApiError(401, 'x', 'recovery_disabled'))).toContain(
      'không còn dùng được',
    );
    expect(recoverErrorText(new ApiError(429, 'x', 'rate_limited'))).toContain('bận');
  });

  it('sai mật khẩu hiện tại (403) không bị hiểu là hết phiên', () => {
    expect(passwordErrorText(new ApiError(403, 'x', 'wrong_password'))).toBe(
      'Mật khẩu hiện tại không đúng',
    );
  });
});

describe('ô mở chat', () => {
  it('nhận tên đăng nhập (bỏ @ ở đầu) hoặc UUID', () => {
    expect(parsePeerQuery(' @bob_2 ')).toEqual({ kind: 'username', username: 'bob_2' });
    expect(parsePeerQuery('3F9A2C1E-1111-4A2B-8C3D-000000000001')).toEqual({
      kind: 'id',
      id: '3f9a2c1e-1111-4a2b-8c3d-000000000001',
    });
    expect(typeof parsePeerQuery('a b')).toBe('string');
    expect(typeof parsePeerQuery('ab')).toBe('string');
  });
});
