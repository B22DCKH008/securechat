// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupsPanel, type GroupItem } from '../../src/components/chat/GroupsPanel';

afterEach(cleanup);

const g = (id: string, title: string, over: Partial<GroupItem> = {}): GroupItem => ({
  id,
  title,
  memberCount: 3,
  unread: 0,
  ...over,
});

function setup(items: GroupItem[], activeId?: string) {
  const onCreate = vi.fn();
  const onBack = vi.fn();
  render(
    <MemoryRouter>
      <GroupsPanel items={items} activeId={activeId} onCreate={onCreate} onBack={onBack} />
    </MemoryRouter>,
  );
  return { onCreate, onBack };
}

describe('danh sách nhóm', () => {
  it('luôn có nút "Tạo nhóm mới"; bấm thì gọi tạo nhóm', () => {
    const { onCreate } = setup([]);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm mới' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('chưa có nhóm nào: báo trống và gợi ý tạo', () => {
    setup([]);
    expect(screen.getByText(/Bạn chưa có nhóm nào/)).toBeTruthy();
    expect(screen.getByText('Nhóm (0)')).toBeTruthy();
  });

  it('mỗi nhóm hiện tên, số thành viên, tin cuối, số chưa đọc và liên kết tới cuộc trò chuyện', () => {
    setup(
      [g('g1', 'Đồ án', { memberCount: 5, preview: 'Bạn: ok nhé', unread: 2, time: '10:20' })],
      'g1',
    );
    const link = screen.getByRole('link', { name: /Đồ án/ });
    expect(link.getAttribute('href')).toBe('/c/g1');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('5 thành viên · Bạn: ok nhé')).toBeTruthy();
    expect(screen.getByLabelText('2 tin chưa đọc')).toBeTruthy();
  });

  it('nhóm đã rời: ghi "Bạn đã rời nhóm", không hiện số thành viên', () => {
    setup([g('g1', 'Cũ', { left: true, preview: 'tin cũ' })]);
    expect(screen.getByText('Bạn đã rời nhóm')).toBeTruthy();
    expect(screen.queryByText(/thành viên/)).toBeNull();
  });

  it('ô lọc chỉ hiện khi có hơn 3 nhóm và lọc theo tên không phân biệt hoa thường', () => {
    setup([g('1', 'A'), g('2', 'B'), g('3', 'C')]);
    expect(screen.queryByLabelText('Lọc nhóm theo tên')).toBeNull();
    cleanup();
    setup([g('1', 'Đồ án'), g('2', 'Gia đình'), g('3', 'Lớp'), g('4', 'Bóng đá')]);
    fireEvent.change(screen.getByLabelText('Lọc nhóm theo tên'), { target: { value: 'ĐỒ' } });
    expect(screen.getByRole('link', { name: /Đồ án/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Gia đình/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Lọc nhóm theo tên'), { target: { value: 'zzz' } });
    expect(screen.getByText('Không có nhóm nào khớp.')).toBeTruthy();
  });

  it('nút quay lại', () => {
    const { onBack } = setup([]);
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh sách chat' }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
