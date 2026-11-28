// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { avatarText } from '../../src/components/ui/peer';
import { NicknameDialog } from '../../src/components/ui/NicknameDialog';
import { cleanNickname, MAX_NICKNAME, useNicknames } from '../../src/features/contacts/nicknames';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const PEER = '3f9a2c1e-1111-4a2b-8c3d-000000000001';

describe('tên gợi nhớ', () => {
  beforeEach(() => {
    localStorage.clear();
    useNicknames.setState({ me: null, names: {} });
  });
  afterEach(cleanup);

  it('chuẩn hóa: bỏ khoảng trắng thừa, cắt độ dài, giữ dấu tiếng Việt', () => {
    expect(cleanNickname('  Minh   Anh  ')).toBe('Minh Anh');
    expect([...cleanNickname('Đ'.repeat(100))]).toHaveLength(MAX_NICKNAME);
  });

  it('lưu theo từng tài khoản trên máy, tên rỗng thì xóa', () => {
    const s = useNicknames.getState();
    s.load(A);
    s.setName(PEER, 'Minh Anh');
    expect(useNicknames.getState().names[PEER]).toBe('Minh Anh');
    useNicknames.getState().load(B); // tài khoản khác: không thấy tên của A
    expect(useNicknames.getState().names[PEER]).toBeUndefined();
    useNicknames.getState().load(A);
    expect(useNicknames.getState().names[PEER]).toBe('Minh Anh');
    useNicknames.getState().setName(PEER, '   ');
    expect(useNicknames.getState().names).toEqual({});
  });

  it('đăng xuất xóa tên của tài khoản đó', () => {
    useNicknames.getState().load(A);
    useNicknames.getState().setName(PEER, 'Mẹ');
    useNicknames.getState().clear(A);
    expect(useNicknames.getState().names).toEqual({});
    expect(localStorage.getItem(`securechat.nicknames.${A}`)).toBeNull();
  });

  it('dữ liệu hỏng trong localStorage không làm lỗi app', () => {
    localStorage.setItem(`securechat.nicknames.${A}`, '{"x": 5, "y": "Lan"');
    useNicknames.getState().load(A);
    expect(useNicknames.getState().names).toEqual({});
    localStorage.setItem(`securechat.nicknames.${B}`, '{"x": 5, "y": "Lan"}');
    useNicknames.getState().load(B);
    expect(useNicknames.getState().names).toEqual({ y: 'Lan' });
  });

  it('ảnh đại diện lấy chữ đầu của tên, chưa có tên thì lấy từ ID', () => {
    expect(avatarText(PEER, 'Minh Anh')).toBe('MA');
    expect(avatarText(PEER, 'đức')).toBe('Đ');
    expect(avatarText(PEER, 'Nguyễn Văn Trường Phúc')).toBe('NP');
    expect(avatarText(PEER)).toBe('3F');
  });

  it('hộp thoại: lưu tên mới, hoặc xóa tên đang có', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<NicknameDialog peerId={PEER} onSave={onSave} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText(/Tên gợi nhớ/), { target: { value: 'Minh Anh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(onSave).toHaveBeenCalledWith('Minh Anh');
    expect(onClose).toHaveBeenCalled();
    cleanup();
    render(<NicknameDialog peerId={PEER} current="Minh Anh" onSave={onSave} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tên gợi nhớ' }));
    expect(onSave).toHaveBeenLastCalledWith('');
  });
});
