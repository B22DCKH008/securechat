import { useEffect, useState } from 'react';

interface PresenceApi {
  presence(conversationId: string): Promise<string[]>;
}

const POLL_MS = 8000;

/**
 * Người nào đang online, hỏi server (Redis presence) mỗi vài giây khi tab đang hiển thị.
 * Không suy ra từ trạng thái WebSocket của CHÍNH MÌNH: ai chưa đăng nhập thì không có kết nối nào.
 * Trả Set rỗng khi lỗi => hiển thị ngoại tuyến.
 */
export function useOnlinePeers(
  api: PresenceApi,
  conversationIds: string[],
  /** Server trả 403: mình không còn là thành viên (vừa bị xóa/rời). Dừng hỏi hội thoại đó và báo lên. */
  onForbidden?: (conversationId: string) => void,
): Set<string> {
  const [online, setOnline] = useState<Set<string>>(new Set());
  const key = conversationIds.join(',');
  useEffect(() => {
    if (conversationIds.length === 0) {
      setOnline(new Set());
      return;
    }
    let alive = true;
    // Hội thoại server đã từ chối (403): không hỏi lại, nếu không mỗi 8 giây lại thêm một yêu cầu lỗi
    // trong lúc máy chưa kịp biết mình đã bị xóa khỏi nhóm.
    const forbidden = new Set<string>();
    const tick = async () => {
      if (document.visibilityState === 'hidden') return;
      const all = new Set<string>();
      await Promise.all(
        conversationIds
          .filter((id) => !forbidden.has(id))
          .map((id) =>
            api.presence(id).then(
              (ids) => ids.forEach((u) => all.add(u)),
              (e: unknown) => {
                if ((e as { status?: number } | null)?.status === 403) {
                  forbidden.add(id);
                  onForbidden?.(id);
                }
              },
            ),
          ),
      );
      if (alive) setOnline(all);
    };
    void tick();
    const t = setInterval(() => void tick(), POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);
  return online;
}
