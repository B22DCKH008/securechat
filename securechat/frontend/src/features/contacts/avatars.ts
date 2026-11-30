/**
 * Ảnh đại diện: tải theo yêu cầu, giữ object URL trong bộ nhớ, hỏi lại server sau một lúc (ETag => 304
 * rẻ) để thấy ảnh mới của người khác. Ảnh đại diện là dữ liệu hồ sơ công khai, không mã hóa đầu-cuối.
 */
import { useEffect } from 'react';
import { create } from 'zustand';

export interface AvatarApi {
  getAvatar(
    userId: string,
    etag?: string,
  ): Promise<'none' | 'same' | { blob: Blob; etag: string | null }>;
  putAvatar(image: Blob): Promise<void>;
  deleteAvatar(): Promise<void>;
  putGroupAvatar?(conversationId: string, image: Blob): Promise<void>;
  deleteGroupAvatar?(conversationId: string): Promise<void>;
}

const REFRESH_MS = 5 * 60_000;
const MAX_PARALLEL = 4; // không vượt rate limit mỗi người dùng khi danh sách dài

interface Entry {
  url: string | null;
  etag?: string;
  checkedAt: number;
}

interface AvatarState {
  urls: Record<string, string | null>;
}

export const useAvatars = create<AvatarState>(() => ({ urls: {} }));

let api: AvatarApi | null = null;
const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<void>>();
const queue: (() => void)[] = [];
let running = 0;

function slot<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running++;
      job()
        .then(resolve, reject)
        .finally(() => {
          running--;
          queue.shift()?.();
        });
    };
    if (running < MAX_PARALLEL) run();
    else queue.push(run);
  });
}

function publish(userId: string, url: string | null) {
  useAvatars.setState((s) => ({ urls: { ...s.urls, [userId]: url } }));
}

/** Gắn API khi bắt đầu phiên; null khi đăng xuất (thu hồi mọi object URL). */
export function setAvatarApi(a: AvatarApi | null): void {
  api = a;
  if (!a) {
    for (const e of entries.values()) if (e.url) URL.revokeObjectURL(e.url);
    entries.clear();
    useAvatars.setState({ urls: {} });
  }
}

export function ensureAvatar(userId: string, force = false): Promise<void> {
  const cur = entries.get(userId);
  if (!api || (!force && cur && Date.now() - cur.checkedAt < REFRESH_MS)) return Promise.resolve();
  const running = inflight.get(userId);
  if (running) return running;
  const a = api;
  const p = slot(async () => {
    try {
      const r = await a.getAvatar(userId, cur?.etag);
      if (r === 'same' && cur) {
        cur.checkedAt = Date.now();
        return;
      }
      if (cur?.url) URL.revokeObjectURL(cur.url);
      if (r === 'none' || r === 'same') {
        entries.set(userId, { url: null, checkedAt: Date.now() });
        publish(userId, null);
        return;
      }
      const url = URL.createObjectURL(r.blob);
      entries.set(userId, { url, etag: r.etag ?? undefined, checkedAt: Date.now() });
      publish(userId, url);
    } catch {
      // lỗi mạng: hiện chữ cái đầu, lần sau thử lại
      entries.set(userId, {
        url: cur?.url ?? null,
        etag: cur?.etag,
        checkedAt: Date.now() - REFRESH_MS + 30_000,
      });
    }
  }).finally(() => inflight.delete(userId));
  inflight.set(userId, p);
  return p;
}

/** URL ảnh của một người (null: chưa có ảnh hoặc chưa tải xong). */
export function useAvatarUrl(userId: string | undefined): string | null {
  const url = useAvatars((s) => (userId ? (s.urls[userId] ?? null) : null));
  useEffect(() => {
    if (userId) void ensureAvatar(userId);
  }, [userId]);
  return url;
}

/** Đổi ảnh của chính mình rồi hiện ngay. */
export async function changeMyAvatar(me: string, image: Blob): Promise<void> {
  if (!api) throw new Error('Chưa đăng nhập');
  await api.putAvatar(image);
  await ensureAvatar(me, true);
}

export async function removeMyAvatar(me: string): Promise<void> {
  if (!api) throw new Error('Chưa đăng nhập');
  await api.deleteAvatar();
  await ensureAvatar(me, true);
}

/** Khóa ảnh nhóm trong bộ nhớ đệm (tách khỏi id người dùng). */
export const groupAvatarKey = (conversationId: string) => `g:${conversationId}`;

/** URL ảnh của một nhóm (null: chưa có ảnh). */
export function useGroupAvatarUrl(conversationId: string | undefined): string | null {
  return useAvatarUrl(conversationId ? groupAvatarKey(conversationId) : undefined);
}

/** Tải lại ảnh nhóm (khi có tin hệ thống `avatar_changed`). */
export function refreshGroupAvatar(conversationId: string): Promise<void> {
  return ensureAvatar(groupAvatarKey(conversationId), true);
}

/** Chủ nhóm đổi ảnh nhóm rồi hiện ngay. */
export async function changeGroupAvatar(conversationId: string, image: Blob): Promise<void> {
  if (!api?.putGroupAvatar) throw new Error('Chưa đăng nhập');
  await api.putGroupAvatar(conversationId, image);
  await refreshGroupAvatar(conversationId);
}

export async function removeGroupAvatar(conversationId: string): Promise<void> {
  if (!api?.deleteGroupAvatar) throw new Error('Chưa đăng nhập');
  await api.deleteGroupAvatar(conversationId);
  await refreshGroupAvatar(conversationId);
}
