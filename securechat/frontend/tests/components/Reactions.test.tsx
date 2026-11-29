// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessageList } from '../../src/components/chat/MessageList';
import { Reactions, pickShownReactions } from '../../src/components/chat/Reactions';
import { encodeMedia, encodeReaction } from '../../src/features/messages/content';
import type { LocalMessage } from '../../src/storage';

afterEach(cleanup);
const base: LocalMessage = {
  id: '1',
  clientMessageId: '1',
  messageId: 'T',
  conversationId: 'c',
  seq: 1,
  senderId: 'peer',
  direction: 'in',
  text: 'xin chào',
  status: 'received',
  createdAt: '2026-01-01T10:00:00Z',
};
const mine: LocalMessage = {
  ...base,
  id: '2',
  messageId: 'R',
  seq: 2,
  senderId: 'me',
  direction: 'out',
  status: 'sent',
  text: encodeReaction('T', '👍', 'add'),
};

describe('reaction trong khung chat', () => {
  it('hiện chip trên tin gốc, không tạo bong bóng riêng; bấm chip của mình để gỡ', () => {
    const onReact = vi.fn();
    const { container } = render(
      <MessageList messages={[base, mine]} onRetry={() => {}} onReact={onReact} />,
    );
    // Có vạch ngăn ngày nên không đếm mọi listitem: chỉ được có MỘT bong bóng (tin gốc).
    expect(container.querySelectorAll('.bubble-row')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '👍 1' }));
    expect(onReact).toHaveBeenCalledWith('T', '👍', 'remove');
  });

  it('chọn emoji khác từ bảng chọn', () => {
    const onReact = vi.fn();
    render(<MessageList messages={[base]} onRetry={() => {}} onReact={onReact} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thả cảm xúc' }));
    fireEvent.click(screen.getByRole('button', { name: '😂' }));
    expect(onReact).toHaveBeenCalledWith('T', '😂', 'add');
  });

  it('tin chưa được server nhận thì chưa thả được', () => {
    render(
      <MessageList
        messages={[{ ...base, messageId: undefined, direction: 'out', status: 'sending' }]}
        onRetry={() => {}}
        onReact={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Thả cảm xúc' })).toBeNull();
  });
});

describe('gộp cảm xúc trên góc tin', () => {
  const r = (emoji: string, count: number, mine = false) => ({ emoji, count, mine });

  it('nhiều loại: chỉ hiện 3 loại nhiều lượt nhất', () => {
    const shown = pickShownReactions([r('👍', 1), r('❤️', 3), r('😂', 2), r('😮', 1), r('😢', 1)]);
    expect(shown.map((x) => x.emoji)).toEqual(['❤️', '😂', '👍']);
  });

  it('emoji của mình luôn có mặt (để còn gỡ được), dù ít lượt', () => {
    const shown = pickShownReactions([r('❤️', 3), r('😂', 2), r('👍', 2), r('🙏', 1, true)]);
    expect(shown.map((x) => x.emoji)).toEqual(['❤️', '😂', '🙏']);
  });

  it('hiện số tổng khi > 1 lượt; rê chuột thấy đủ từng loại', () => {
    const { container } = render(
      <Reactions
        reactions={[r('👍', 1), r('❤️', 3), r('😂', 2), r('😮', 1)]}
        onReact={() => {}}
      />,
    );
    expect(container.querySelectorAll('.reaction-chips .chip')).toHaveLength(3);
    expect(screen.getByLabelText('7 lượt thả cảm xúc').textContent).toBe('7');
    expect(container.querySelector('.reaction-chips')?.getAttribute('title')).toBe(
      '👍 1 · ❤️ 3 · 😂 2 · 😮 1',
    );
  });

  it('chỉ 1 lượt: không hiện số', () => {
    const { container } = render(<Reactions reactions={[r('👍', 1)]} onReact={() => {}} />);
    expect(container.querySelector('.chip-count')).toBeNull();
  });
});

describe('ảnh trong khung chat', () => {
  const photo: LocalMessage = {
    ...base,
    text: encodeMedia({
      kind: 'image',
      mime: 'image/png',
      attachmentId: '11111111-2222-3333-4444-555555555555',
      key: btoa('k'.repeat(32)),
      iv: btoa('i'.repeat(12)),
      sha256: btoa('h'.repeat(32)),
      size: 10,
    }),
  };

  it('tải một lần dù danh sách vẽ lại, và thu hồi object URL khi gỡ', async () => {
    const create = vi.fn(() => 'blob:1');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const load = vi.fn(async () => new Blob(['x'], { type: 'image/png' }));
    const view = render(<MessageList messages={[photo]} onRetry={() => {}} loadMedia={load} />);
    await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).toBe('blob:1'));
    view.rerender(<MessageList messages={[{ ...photo }]} onRetry={() => {}} loadMedia={load} />);
    expect(load).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });

  it('lỗi tải hiện nút tải lại', async () => {
    const load = vi.fn(async () => {
      throw new Error('hết hạn');
    });
    render(<MessageList messages={[photo]} onRetry={() => {}} loadMedia={load} />);
    await waitFor(() => screen.getByRole('button', { name: 'Tải lại' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});
