// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmHost, confirmDialog } from '../../src/components/ui/confirm';

afterEach(cleanup);

/** Mở hộp thoại và trả về promise kết quả (để kiểm tra sau khi người dùng chọn). */
function ask(opts: Parameters<typeof confirmDialog>[0]) {
  let p!: Promise<boolean>;
  act(() => {
    p = confirmDialog(opts);
  });
  return p;
}

describe('hộp thoại xác nhận dùng chung', () => {
  it('hiện tiêu đề, nội dung, nhãn nút; bấm xác nhận thì trả true và đóng', async () => {
    render(<ConfirmHost />);
    const p = ask({
      title: 'Xóa tin này?',
      message: 'Người kia vẫn thấy tin này.',
      confirmLabel: 'Xóa ở phía tôi',
      danger: true,
    });
    expect(screen.getByRole('alertdialog', { name: 'Xóa tin này?' })).toBeTruthy();
    expect(screen.getByText('Người kia vẫn thấy tin này.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa ở phía tôi' }));
    await expect(p).resolves.toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Hủy, Esc và bấm ra ngoài đều trả false', async () => {
    render(<ConfirmHost />);
    let p = ask({ title: 'A?' });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await expect(p).resolves.toBe(false);

    p = ask({ title: 'B?' });
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await expect(p).resolves.toBe(false);

    p = ask({ title: 'C?' });
    fireEvent.mouseDown(document.querySelector('.overlay')!);
    await expect(p).resolves.toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('thao tác nguy hiểm: chọn sẵn nút Hủy; thao tác thường: chọn sẵn nút xác nhận', async () => {
    render(<ConfirmHost />);
    const p1 = ask({ title: 'Xóa?', danger: true });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hủy' })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await p1;

    const p2 = ask({ title: 'Dùng?', confirmLabel: 'Đồng ý dùng' });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Đồng ý dùng' })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý dùng' }));
    await p2;
  });

  it('nội dung nhiều đoạn được tách thành các đoạn riêng', () => {
    render(<ConfirmHost />);
    void ask({ title: 'T', message: 'Đoạn một.\n\nĐoạn hai.' });
    expect(screen.getByText('Đoạn một.')).toBeTruthy();
    expect(screen.getByText('Đoạn hai.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
  });

  it('mở hộp thoại mới khi đang có hộp thoại khác: hộp cũ coi như Hủy', async () => {
    render(<ConfirmHost />);
    const first = ask({ title: 'Một' });
    const second = ask({ title: 'Hai' });
    await expect(first).resolves.toBe(false);
    expect(screen.getByRole('alertdialog', { name: 'Hai' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý' }));
    await expect(second).resolves.toBe(true);
  });

  it('chưa có nơi hiển thị (không gắn ConfirmHost): dùng hộp thoại gốc của trình duyệt', async () => {
    const native = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await expect(confirmDialog({ title: 'Tiêu đề', message: 'Nội dung' })).resolves.toBe(true);
    expect(native).toHaveBeenCalledWith('Tiêu đề\n\nNội dung');
    native.mockRestore();
  });

  it('gỡ ConfirmHost khi đang mở: hộp thoại đang chờ trả false, không treo', async () => {
    const { unmount } = render(<ConfirmHost />);
    const p = ask({ title: 'Đang chờ' });
    unmount();
    await expect(p).resolves.toBe(false);
  });
});
