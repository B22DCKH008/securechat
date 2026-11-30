// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MessageBubble, statusLabel } from '../../src/components/chat/MessageBubble';
import type { LocalMessage } from '../../src/storage';

afterEach(cleanup);
const base: LocalMessage = {
  id: '1',
  clientMessageId: '1',
  conversationId: 'c',
  senderId: 'u',
  direction: 'in',
  text: 'xin chào',
  status: 'received',
  createdAt: '2026-01-01T10:00:00Z',
};

describe('MessageBubble', () => {
  it('tin nhận có cảnh báo scam', () => {
    render(
      <ul>
        <MessageBubble m={{ ...base, risk: { level: 'warn', label: 'scam' } }} />
      </ul>,
    );
    expect(screen.getByText('xin chào')).toBeTruthy();
    // Cảnh báo của model hiện sẵn, không thu gọn.
    expect(screen.getByText(/lừa đảo/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /cảnh báo/i })).toBeNull();
  });
  it('cảnh báo ngữ cảnh thu gọn thành dấu nhỏ; bấm mới thấy câu đầy đủ, bấm lại thì ẩn', () => {
    render(
      <ul>
        <MessageBubble m={{ ...base, risk: { level: 'warn', context: ['key_changed_request'] } }} />
      </ul>,
    );
    expect(screen.queryByText(/vừa chuyển sang thiết bị mới/)).toBeNull();
    const flag = screen.getByRole('button', { name: 'Có cảnh báo, bấm để xem' });
    expect(flag.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(flag);
    expect(screen.getByText(/vừa chuyển sang thiết bị mới/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn cảnh báo' }));
    expect(screen.queryByText(/vừa chuyển sang thiết bị mới/)).toBeNull();
  });
  it('model cảnh báo lừa đảo cộng cờ ngữ cảnh: câu của model hiện sẵn, câu ngữ cảnh chỉ hiện khi bấm', () => {
    render(
      <ul>
        <MessageBubble
          m={{
            ...base,
            risk: { level: 'warn', label: 'scam', context: ['unknown_sender_request'] },
          }}
        />
      </ul>,
    );
    expect(screen.getByText(/lừa đảo/)).toBeTruthy();
    expect(screen.queryByText(/chưa phải bạn của bạn/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Có cảnh báo, bấm để xem' }));
    expect(screen.getByText(/chưa phải bạn của bạn/)).toBeTruthy();
    expect(screen.getByText(/lừa đảo/)).toBeTruthy();
  });
  it('dòng xám "chưa kiểm tra được" hiện sẵn và không tạo dấu cảnh báo', () => {
    render(
      <ul>
        <MessageBubble m={{ ...base, risk: { level: 'unknown' } }} />
      </ul>,
    );
    expect(screen.getByText('Chưa kiểm tra được tin này')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /cảnh báo/i })).toBeNull();
  });
  it('tin nhận sạch: không hiện bất kỳ nhãn an toàn/cảnh báo nào', () => {
    render(
      <ul>
        <MessageBubble m={{ ...base, risk: { level: 'none', label: 'benign' } }} />
      </ul>,
    );
    expect(screen.queryByLabelText('Cảnh báo an toàn')).toBeNull();
    expect(screen.queryByText(/an toàn/i)).toBeNull();
  });
  it('tin không giải mã được hiển thị lý do, không để trống', () => {
    render(
      <ul>
        <MessageBubble
          m={{ ...base, text: null, status: 'undecryptable', error: 'Không đọc được' }}
        />
      </ul>,
    );
    expect(screen.getByText('Không đọc được')).toBeTruthy();
  });
  it('tin gửi lỗi có nút Thử lại; lỗi vĩnh viễn thì không', () => {
    const onRetry = vi.fn();
    const out: LocalMessage = {
      ...base,
      direction: 'out',
      status: 'failed',
      error: 'mạng',
      pending: { ciphertext: 'AA==', protocolMeta: {} },
    };
    const { rerender } = render(
      <ul>
        <MessageBubble m={out} onRetry={onRetry} />
      </ul>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledWith('1');
    rerender(
      <ul>
        <MessageBubble
          m={{ ...out, pending: { ...out.pending!, permanentFailure: true } }}
          onRetry={onRetry}
        />
      </ul>,
    );
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  });
  it('tin không giải mã được: không còn nút thử lại thủ công, giải thích lý do khóa cũ', () => {
    render(
      <ul>
        <MessageBubble
          m={{
            ...base,
            text: null,
            status: 'undecryptable',
            error: 'không giải mã được: Bad MAC',
            sealed: { ciphertext: 'AA==', protocolMeta: {} },
          }}
          onRetryDecrypt={vi.fn()}
        />
      </ul>,
    );
    expect(screen.queryByRole('button', { name: 'Thử giải mã lại' })).toBeNull();
    expect(screen.getByText(/một bộ khóa khác của tài khoản bạn/)).toBeTruthy();
  });
  it('nhãn trạng thái', () => {
    expect(statusLabel({ direction: 'out', status: 'read' })).toBe('Đã xem');
    expect(statusLabel({ direction: 'in', status: 'received' })).toBe('');
  });
});
