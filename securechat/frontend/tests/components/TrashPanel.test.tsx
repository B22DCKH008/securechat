// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrashPanel } from '../../src/components/chat/TrashPanel';
import { trashTimeLeft } from '../../src/lib/trash';

afterEach(cleanup);

describe('thùng rác trong danh sách chat', () => {
  it('trống thì báo trống; có đoạn chat thì hiện tên, thời gian còn lại và hai nút', () => {
    const onRestore = vi.fn();
    const onDeleteForever = vi.fn();
    const { rerender } = render(
      <TrashPanel
        items={[]}
        days={2}
        onRestore={onRestore}
        onDeleteForever={onDeleteForever}
        onBack={() => {}}
      />,
    );
    expect(screen.getByText('Thùng rác trống.')).toBeTruthy();

    rerender(
      <TrashPanel
        items={[{ id: 'c1', title: 'Tuấn', timeLeft: 'Còn 1 ngày 20 giờ' }]}
        days={2}
        onRestore={onRestore}
        onDeleteForever={onDeleteForever}
        onBack={() => {}}
      />,
    );
    expect(screen.getByText('Tuấn')).toBeTruthy();
    expect(screen.getByText('Còn 1 ngày 20 giờ')).toBeTruthy();
    expect(screen.getByText(/tự xóa vĩnh viễn sau 2 ngày/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục' }));
    expect(onRestore).toHaveBeenCalledWith('c1');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa ngay' }));
    expect(onDeleteForever).toHaveBeenCalledWith('c1', 'Tuấn');
  });

  it('nút quay lại', () => {
    const onBack = vi.fn();
    render(
      <TrashPanel
        items={[]}
        days={2}
        onRestore={() => {}}
        onDeleteForever={() => {}}
        onBack={onBack}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh sách chat' }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe('nhãn thời gian còn lại', () => {
  const H = 3_600_000;
  const total = 48 * H;
  const t0 = '2026-12-01T00:00:00Z';
  const at = (hoursAfter: number) => Date.parse(t0) + hoursAfter * H;

  it('đổi theo ngày, giờ và báo sắp xóa khi hết hạn', () => {
    expect(trashTimeLeft(t0, total, at(0))).toBe('Còn 2 ngày');
    expect(trashTimeLeft(t0, total, at(4))).toBe('Còn 1 ngày 20 giờ');
    expect(trashTimeLeft(t0, total, at(30))).toBe('Còn 18 giờ');
    expect(trashTimeLeft(t0, total, at(47.5))).toBe('Còn dưới 1 giờ');
    expect(trashTimeLeft(t0, total, at(48))).toBe('Sắp xóa vĩnh viễn');
    expect(trashTimeLeft(t0, total, at(100))).toBe('Sắp xóa vĩnh viễn');
  });
});
