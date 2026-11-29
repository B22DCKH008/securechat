import { useEffect } from 'react';
import { create } from 'zustand';
import type { FriendLists } from '../../transport/types';

export interface FriendsApi {
  friends(): Promise<FriendLists>;
  requestFriend(userId: string): Promise<'pending' | 'accepted'>;
  acceptFriend(userId: string): Promise<void>;
  removeFriend(userId: string): Promise<void>;
}

export type Relation = 'friend' | 'incoming' | 'outgoing' | 'none';

interface FriendsState extends FriendLists {
  api: FriendsApi | null;
  loaded: boolean;
  error?: string;
  refresh(): Promise<void>;
  relation(userId: string): Relation;
  request(userId: string): Promise<void>;
  accept(userId: string): Promise<void>;
  remove(userId: string): Promise<void>;
}

const EMPTY: FriendLists = { friends: [], incoming: [], outgoing: [] };

/** Bạn bè + lời mời, dùng chung cho cột trái, ô tìm kiếm và hộp thoại tạo nhóm. */
export const useFriends = create<FriendsState>((set, get) => {
  const act = async (fn: (a: FriendsApi) => Promise<unknown>) => {
    const a = get().api;
    if (!a) return;
    await fn(a);
    await get().refresh();
  };
  return {
    ...EMPTY,
    api: null,
    loaded: false,
    async refresh() {
      const a = get().api;
      if (!a) return;
      try {
        const l = await a.friends();
        set({
          friends: l.friends ?? [],
          incoming: l.incoming ?? [],
          outgoing: l.outgoing ?? [],
          loaded: true,
          error: undefined,
        });
      } catch (e) {
        set({ error: (e as Error).message });
      }
    },
    relation(userId) {
      const s = get();
      if (s.friends.some((f) => f.userId === userId)) return 'friend';
      if (s.incoming.some((f) => f.userId === userId)) return 'incoming';
      if (s.outgoing.some((f) => f.userId === userId)) return 'outgoing';
      return 'none';
    },
    request: (id) => act((a) => a.requestFriend(id)),
    accept: (id) => act((a) => a.acceptFriend(id)),
    remove: (id) => act((a) => a.removeFriend(id)),
  };
});

/** Gắn API và tự làm mới định kỳ (chưa có đẩy realtime cho lời mời kết bạn). */
export function useFriendsSync(api: FriendsApi, everyMs = 15000): void {
  useEffect(() => {
    useFriends.setState({ api, ...EMPTY, loaded: false });
    void useFriends.getState().refresh();
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void useFriends.getState().refresh();
    }, everyMs);
    return () => {
      clearInterval(t);
      useFriends.setState({ api: null });
    };
  }, [api, everyMs]);
}
