// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PinnedBar } from '../../src/components/chat/PinnedBar';
import { MessageBubble } from '../../src/components/chat/MessageBubble';
import type { LocalMessage } from '../../src/storage';

afterEach(cleanup);

describe('thanh tin đã ghim', () => {
  it('không có tin ghim thì không hiện gì', () => {
    const { container } = render(<PinnedBar items={[]} onJump={() => {}} onUnpin={() => {}} />);
    expect(container.textContent).toBe('');
  });

  it('hiện tin ghim gần nhất; bấm thì nhảy tới và chuyển sang tin kế tiếp theo vòng', () => {
    const onJump = vi.fn();
    render(
      <PinnedBar
        items={[
          { id: 'a', preview: 'tin cũ' },
          { id: 'b', preview: 'tin mới ghim' },
        ]}
        onJump={onJump}
        onUnpin={() => {}}
      />,
    );
    expect(screen.getByText('tin mới ghim')).toBeTruthy();
    expect(screen.getByText('Tin đã ghim (1/2)')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Nhảy tới tin đã ghim'));
    expect(onJump).toHaveBeenLastCalledWith('b');
    expect(screen.getByText('tin cũ')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Nhảy tới tin đã ghim'));
    expect(onJump).toHaveBeenLastCalledWith('a');
    expect(screen.getByText('tin mới ghim')).toBeTruthy();
  });

  it('nút x bỏ ghim đúng tin đang hiện', () => {
    const onUnpin = vi.fn();
    render(<PinnedBar items={[{ id: 'a', preview: 'x' }]} onJump={() => {}} onUnpin={onUnpin} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ghim tin này' }));
    expect(onUnpin).toHaveBeenCalledWith('a');
  });
});

describe('menu trên từng tin', () => {
  const base: LocalMessage = {
    id: 'm1',
    clientMessageId: 'm1',
    conversationId: 'c',
    senderId: 'u',
    direction: 'in',
    text: 'xin chào',
    status: 'received',
    createdAt: '2026-01-01T10:00:00Z',
  };
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn tin nhắn' }));

  it('không truyền hàm xử lý thì menu chỉ có Sao chép (tin chữ)', () => {
    render(
      <ul>
        <MessageBubble m={base} />
      </ul>,
    );
    open();
    expect(screen.getByRole('menuitem', { name: 'Sao chép' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Ghim tin|Xóa/ })).toBeNull();
  });

  it('Sao chép đưa đúng nội dung tin vào bộ nhớ tạm', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(
      <ul>
        <MessageBubble m={base} />
      </ul>,
    );
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sao chép' }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(base.text));
    expect(await screen.findByText('Đã sao chép')).toBeTruthy();
  });

  it('tin không đọc được thì không có mục Sao chép', () => {
    render(
      <ul>
        <MessageBubble
          m={{ ...base, text: null, status: 'undecryptable', error: 'lỗi' }}
          onDelete={() => {}}
        />
      </ul>,
    );
    open();
    expect(screen.queryByRole('menuitem', { name: 'Sao chép' })).toBeNull();
  });

  it('Ghim tin và Xóa ở phía tôi gọi đúng hàm với id của tin', () => {
    const onTogglePin = vi.fn();
    const onDelete = vi.fn();
    render(
      <ul>
        <MessageBubble m={base} onTogglePin={onTogglePin} onDelete={onDelete} />
      </ul>,
    );
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ghim tin' }));
    expect(onTogglePin).toHaveBeenCalledWith('m1', true);
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xóa ở phía tôi' }));
    expect(onDelete).toHaveBeenCalledWith('m1');
  });

  it('tin đã ghim thì mục là "Bỏ ghim tin"', () => {
    const onTogglePin = vi.fn();
    render(
      <ul>
        <MessageBubble m={base} pinned onTogglePin={onTogglePin} />
      </ul>,
    );
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bỏ ghim tin' }));
    expect(onTogglePin).toHaveBeenCalledWith('m1', false);
  });

  it('tin không đọc được vẫn xóa được nhưng không ghim được', () => {
    render(
      <ul>
        <MessageBubble
          m={{ ...base, text: null, status: 'undecryptable', error: 'lỗi' }}
          onTogglePin={() => {}}
          onDelete={() => {}}
        />
      </ul>,
    );
    open();
    expect(screen.queryByRole('menuitem', { name: /Ghim tin/ })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Xóa ở phía tôi' })).toBeTruthy();
  });

  it('mỗi tin có id để cuộn tới', () => {
    const { container } = render(
      <ul>
        <MessageBubble m={base} />
      </ul>,
    );
    expect(container.querySelector('#msg-m1')).toBeTruthy();
  });
});
