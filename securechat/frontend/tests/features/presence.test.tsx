// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useOnlinePeers } from '../../src/features/messages/presence';

describe('useOnlinePeers', () => {
  it('trả về người đang trực tuyến của mọi hội thoại', async () => {
    const api = { presence: vi.fn(async (id: string) => (id === 'a' ? ['u1'] : ['u2'])) };
    const { result } = renderHook(() => useOnlinePeers(api, ['a', 'b']));
    await waitFor(() => expect([...result.current].sort()).toEqual(['u1', 'u2']));
  });

  it('403: báo lên một lần và dừng hỏi hội thoại đó, hội thoại khác vẫn hỏi', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const forbidden = Object.assign(new Error('forbidden'), { status: 403 });
      const api = {
        presence: vi.fn(async (id: string) => {
          if (id === 'gone') throw forbidden;
          return ['u1'];
        }),
      };
      const onForbidden = vi.fn();
      renderHook(() => useOnlinePeers(api, ['gone', 'ok'], onForbidden));
      await waitFor(() => expect(onForbidden).toHaveBeenCalledWith('gone'));
      await vi.advanceTimersByTimeAsync(8000 * 2 + 100); // hai vòng hỏi nữa
      expect(api.presence.mock.calls.filter(([id]) => id === 'gone')).toHaveLength(1);
      expect(api.presence.mock.calls.filter(([id]) => id === 'ok').length).toBeGreaterThanOrEqual(
        3,
      );
      expect(onForbidden).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lỗi khác (mạng) không đánh dấu là bị cấm: vẫn hỏi lại lần sau', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = { presence: vi.fn(async () => Promise.reject(new Error('mạng'))) };
      const onForbidden = vi.fn();
      renderHook(() => useOnlinePeers(api, ['a'], onForbidden));
      await waitFor(() => expect(api.presence).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(8000 + 100);
      expect(api.presence.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(onForbidden).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
