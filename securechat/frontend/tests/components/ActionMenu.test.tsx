// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionMenu } from '../../src/components/ui/ActionMenu';

afterEach(cleanup);

describe('menu "⋯"', () => {
  const setup = () => {
    const onPin = vi.fn();
    const onDelete = vi.fn();
    const onOuter = vi.fn();
    render(
      <div onClick={onOuter}>
        <ActionMenu
          label="Tùy chọn đoạn chat"
          items={[
            { label: 'Ghim lên đầu', icon: 'pin', onSelect: onPin },
            { label: 'Xóa đoạn chat', icon: 'trash', danger: true, onSelect: onDelete },
          ]}
        />
      </div>,
    );
    return { onPin, onDelete, onOuter };
  };

  it('chưa bấm thì menu đóng; bấm mở ra, chọn mục thì gọi hàm và đóng', () => {
    const { onPin } = setup();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn đoạn chat' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ghim lên đầu' }));
    expect(onPin).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Escape và bấm ra ngoài đều đóng menu', () => {
    setup();
    const btn = screen.getByRole('button', { name: 'Tùy chọn đoạn chat' });
    fireEvent.click(btn);
    fireEvent.keyDown(btn, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(btn);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('bấm trong menu không lan ra phần tử cha (tránh mở nhầm cuộc trò chuyện)', () => {
    const { onOuter } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn đoạn chat' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xóa đoạn chat' }));
    expect(onOuter).not.toHaveBeenCalled();
  });
});
