import { useEffect, useState } from 'react';
import type { WsClient, WsStatus } from '../../transport/ws';
import type { Conversation } from '../../transport/types';
import type { LocalMessage } from '../../storage';
import type { ChatService } from './chatService';

export function useMessages(chat: ChatService, conversationId: string): LocalMessage[] {
  const [msgs, setMsgs] = useState<LocalMessage[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => void chat.messages(conversationId).then((m) => alive && setMsgs(m));
    load();
    const off = chat.on('changed', (e) => e.conversationId === conversationId && load());
    return () => {
      alive = false;
      off();
    };
  }, [chat, conversationId]);
  return msgs;
}

export function useConversations(chat: ChatService): Conversation[] {
  const [list, setList] = useState<Conversation[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => void chat.listConversations().then((c) => alive && setList(c));
    load();
    const off = chat.on('conversations', load);
    return () => {
      alive = false;
      off();
    };
  }, [chat]);
  return list;
}

export interface ConvSummary {
  last?: LocalMessage;
  unread: number;
}

/** Tin mới nhất + số tin chưa đọc của từng cuộc trò chuyện; cập nhật khi cuộc trò chuyện đó đổi. */
export function useConversationSummaries(
  chat: ChatService,
  ids: string[],
): Record<string, ConvSummary> {
  const [map, setMap] = useState<Record<string, ConvSummary>>({});
  const key = ids.join(',');
  useEffect(() => {
    let alive = true;
    const load = (id: string) =>
      void chat.summary(id).then((s) => alive && setMap((m) => ({ ...m, [id]: s })));
    for (const id of ids) load(id);
    const off = chat.on('changed', (e) => {
      if (ids.includes(e.conversationId)) load(e.conversationId);
    });
    return () => {
      alive = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, key]);
  return map;
}

export function useWsStatus(ws: WsClient): WsStatus {
  const [s, setS] = useState<WsStatus>(ws.status);
  useEffect(() => {
    setS(ws.status);
    return ws.on('status', setS);
  }, [ws]);
  return s;
}
