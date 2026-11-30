import { describe, expect, it } from 'vitest';
import { CONV, apiMsg, harness, settle, wsMessage } from '../helpers/chatHarness';
import {
  MAX_PINNED_CHATS,
  MAX_PINNED_MESSAGES,
  TRASH_MS,
} from '../../src/features/messages/chatService';

async function started(opts?: Parameters<typeof harness>[0]) {
  const h = harness(opts);
  await h.svc.start();
  return h;
}

/** Nhận n tin từ người kia, trả về danh sách tin hiển thị. */
async function receive(h: Awaited<ReturnType<typeof started>>, n: number) {
  for (let i = 1; i <= n; i++) {
    h.ws.fire('message', wsMessage(i));
    await settle();
  }
  return h.svc.messages(CONV);
}

describe('xóa tin nhắn ở phía mình', () => {
  it('tin biến khỏi danh sách hiển thị, chỉ còn dấu trong kho (không còn nội dung)', async () => {
    const h = await started();
    const [m1, m2] = await receive(h, 2);
    await h.svc.deleteMessage(CONV, m1!.id);
    expect((await h.svc.messages(CONV)).map((m) => m.text)).toEqual(['tin 2']);

    const stored = await h.storage.getMessage(m1!.id);
    expect(stored).toMatchObject({ deleted: true, text: null, seq: 1 });
    expect(stored?.sealed).toBeUndefined();
    expect(stored?.risk).toBeUndefined();
    expect((await h.svc.messages(CONV))[0]!.id).toBe(m2!.id);
  });

  it('tin cũ được gửi lại qua mạng sau khi đã xóa: không hiện lại', async () => {
    const h = await started();
    const [m1] = await receive(h, 1);
    await h.svc.deleteMessage(CONV, m1!.id);
    h.ws.fire('message', wsMessage(1)); // server gửi lại cùng seq
    await settle();
    expect(await h.svc.messages(CONV)).toEqual([]);
  });

  it('xóa tin cuối thì "tin cuối" trong danh sách chat lùi về tin trước', async () => {
    const h = await started();
    const [, m2] = await receive(h, 2);
    await h.svc.deleteMessage(CONV, m2!.id);
    expect((await h.svc.summary(CONV)).last?.text).toBe('tin 1');
  });

  it('tin đã ghim bị xóa thì tự bỏ ghim', async () => {
    const h = await started();
    const [m1] = await receive(h, 1);
    await h.svc.pinMessage(CONV, m1!.id, true);
    await h.svc.deleteMessage(CONV, m1!.id);
    expect((await h.svc.listConversations())[0]!.pinnedMessageIds).toBeUndefined();
  });

  it('tin đang gửi dở thì chưa xóa được', async () => {
    const h = await started();
    h.ws.sendImpl = () => new Promise(() => {}); // không bao giờ xong
    void h.svc.sendText(CONV, 'đang gửi');
    await settle();
    const [m] = await h.svc.messages(CONV);
    await expect(h.svc.deleteMessage(CONV, m!.id)).rejects.toThrow(/đang được gửi/);
    expect((await h.svc.messages(CONV)).length).toBe(1);
  });
});

describe('thùng rác (xóa đoạn chat ở phía mình)', () => {
  /** Đồng hồ giả: tiến thời gian bằng clock.t += ... */
  const clock = () => {
    const c = { t: Date.parse('2026-12-01T00:00:00Z') };
    return { c, now: () => new Date(c.t) };
  };

  it('chuyển vào thùng rác: biến khỏi danh sách nhưng GIỮ tin nhắn để khôi phục', async () => {
    const h = await started();
    await receive(h, 3);
    await h.svc.trashChat(CONV);
    const conv = (await h.svc.listConversations())[0]!;
    expect(conv.trashedAt).toBeTruthy();
    expect(conv.hiddenAt).toBeUndefined();
    expect((await h.svc.trashedChats()).map((c) => c.id)).toEqual([CONV]);
    expect((await h.svc.messages(CONV)).map((m) => m.text)).toEqual(['tin 1', 'tin 2', 'tin 3']);
  });

  it('khôi phục: đoạn chat trở lại với đủ lịch sử', async () => {
    const h = await started();
    await receive(h, 2);
    await h.svc.trashChat(CONV);
    await h.svc.restoreChat(CONV);
    expect((await h.svc.listConversations())[0]!.trashedAt).toBeUndefined();
    expect(await h.svc.trashedChats()).toEqual([]);
    expect((await h.svc.messages(CONV)).length).toBe(2);
  });

  it('vào thùng rác thì bỏ ghim đoạn chat nhưng giữ ghim tin', async () => {
    const h = await started();
    const [m1] = await receive(h, 1);
    await h.svc.pinChat(CONV, true);
    await h.svc.pinMessage(CONV, m1!.id, true);
    await h.svc.trashChat(CONV);
    const conv = (await h.svc.listConversations())[0]!;
    expect(conv.pinnedAt).toBeUndefined();
    expect(conv.pinnedMessageIds).toEqual([m1!.id]);
  });

  it('chưa hết hạn thì không bị xóa; quá 2 ngày thì tự xóa vĩnh viễn', async () => {
    const { c, now } = clock();
    const h = await started({ now });
    await receive(h, 3);
    await h.svc.trashChat(CONV);

    c.t += TRASH_MS - 60_000; // còn 1 phút
    expect(await h.svc.purgeExpiredTrash()).toBe(0);
    expect((await h.svc.messages(CONV)).length).toBe(3);

    c.t += 120_000; // quá hạn
    expect(await h.svc.purgeExpiredTrash()).toBe(1);
    expect(await h.svc.messages(CONV)).toEqual([]);
    const conv = (await h.svc.listConversations())[0]!;
    expect(conv).toMatchObject({ hiddenAt: expect.any(String) });
    expect(conv.trashedAt).toBeUndefined();
    expect(await h.svc.trashedChats()).toEqual([]);
  });

  it('xóa vĩnh viễn giữ cursor (tin cũ không bị tải lại) và chỉ để lại dấu, không còn nội dung', async () => {
    const h = await started();
    const [m1] = await receive(h, 3);
    await h.svc.trashChat(CONV);
    await h.svc.deleteChatForever(CONV);
    expect((await h.storage.getCursor(CONV)).seq).toBe(3);
    expect(await h.storage.getMessage(m1!.id)).toMatchObject({ deleted: true, text: null });
  });

  it('có tin mới khi đang ở thùng rác: đoạn chat tự quay lại, đủ lịch sử', async () => {
    const h = await started();
    await receive(h, 2);
    await h.svc.trashChat(CONV);
    h.ws.fire('message', wsMessage(3));
    await settle();
    expect((await h.svc.listConversations())[0]!.trashedAt).toBeUndefined();
    expect((await h.svc.messages(CONV)).map((m) => m.text)).toEqual(['tin 1', 'tin 2', 'tin 3']);
  });

  it('có tin mới sau khi đã xóa vĩnh viễn: hiện lại nhưng chỉ có tin mới', async () => {
    const h = await started();
    await receive(h, 2);
    await h.svc.deleteChatForever(CONV);
    h.ws.fire('message', wsMessage(3));
    await settle();
    expect((await h.svc.listConversations())[0]!.hiddenAt).toBeUndefined();
    expect((await h.svc.messages(CONV)).map((m) => m.text)).toEqual(['tin 3']);
  });

  it('làm mới danh sách từ server không làm mất trạng thái thùng rác, ẩn và ghim', async () => {
    const h = await started();
    const [m1] = await receive(h, 1);
    await h.svc.pinChat(CONV, true);
    await h.svc.pinMessage(CONV, m1!.id, true);
    await h.svc.refreshConversations();
    const conv = (await h.svc.listConversations())[0]!;
    expect(conv.pinnedAt).toBeTruthy();
    expect(conv.pinnedMessageIds).toEqual([m1!.id]);

    await h.svc.trashChat(CONV);
    await h.svc.refreshConversations();
    expect((await h.svc.listConversations())[0]!.trashedAt).toBeTruthy();

    await h.svc.deleteChatForever(CONV);
    await h.svc.refreshConversations();
    expect((await h.svc.listConversations())[0]!.hiddenAt).toBeTruthy();
  });

  it('khóa mã hóa và đồng bộ không bị đụng: tin sau khi xóa vĩnh viễn vẫn nhận bình thường', async () => {
    const h = await started();
    await receive(h, 1);
    await h.svc.deleteChatForever(CONV);
    h.api.syncPages.push({
      conversations: [
        { conversationId: CONV, messages: [apiMsg(2)], nextCursor: 2, hasMore: false },
      ],
    } as never);
    await h.svc.syncAll();
    expect((await h.svc.messages(CONV)).map((m) => m.text)).toEqual(['tin 2']);
  });
});

describe('ghim', () => {
  it('ghim và bỏ ghim đoạn chat', async () => {
    const h = await started();
    await h.svc.pinChat(CONV, true);
    expect((await h.svc.listConversations())[0]!.pinnedAt).toBeTruthy();
    await h.svc.pinChat(CONV, false);
    expect((await h.svc.listConversations())[0]!.pinnedAt).toBeUndefined();
  });

  it(`chỉ ghim tối đa ${MAX_PINNED_CHATS} đoạn chat; bỏ ghim một đoạn thì ghim được đoạn khác`, async () => {
    const h = await started();
    const ids = Array.from({ length: MAX_PINNED_CHATS + 1 }, (_, i) => `conv-${i}`);
    h.api.listConversations.mockResolvedValue(
      ids.map((id) => ({
        id,
        kind: 'direct' as const,
        lastSeq: 0,
        members: ['me', `peer-${id}`],
        createdAt: 'x',
      })) as never,
    );
    await h.svc.refreshConversations();
    for (const id of ids.slice(0, MAX_PINNED_CHATS)) await h.svc.pinChat(id, true);
    await expect(h.svc.pinChat(ids[MAX_PINNED_CHATS]!, true)).rejects.toThrow(/tối đa/);
    // Ghim lại đoạn đã ghim không bị tính là vượt giới hạn.
    await h.svc.pinChat(ids[0]!, true);
    await h.svc.pinChat(ids[0]!, false);
    await h.svc.pinChat(ids[MAX_PINNED_CHATS]!, true);
    const pinned = (await h.svc.listConversations()).filter((c) => c.pinnedAt).map((c) => c.id);
    expect(pinned.sort()).toEqual(
      [...ids.slice(1, MAX_PINNED_CHATS), ids[MAX_PINNED_CHATS]!].sort(),
    );
  });

  it('ghim tin: lưu theo thứ tự, bỏ ghim, và chặn khi quá giới hạn', async () => {
    const h = await started();
    const ms = await receive(h, MAX_PINNED_MESSAGES + 1);
    for (const m of ms.slice(0, MAX_PINNED_MESSAGES)) await h.svc.pinMessage(CONV, m.id, true);
    expect((await h.svc.listConversations())[0]!.pinnedMessageIds).toEqual(
      ms.slice(0, MAX_PINNED_MESSAGES).map((m) => m.id),
    );
    await expect(h.svc.pinMessage(CONV, ms[MAX_PINNED_MESSAGES]!.id, true)).rejects.toThrow(
      /tối đa/,
    );
    await h.svc.pinMessage(CONV, ms[0]!.id, false);
    await h.svc.pinMessage(CONV, ms[MAX_PINNED_MESSAGES]!.id, true);
    expect((await h.svc.listConversations())[0]!.pinnedMessageIds).toContain(
      ms[MAX_PINNED_MESSAGES]!.id,
    );
  });

  it('không ghim được tin của đoạn chat khác hoặc tin không tồn tại', async () => {
    const h = await started();
    await expect(h.svc.pinMessage(CONV, 'khong-co', true)).rejects.toThrow();
  });

  it('ghim và dấu đã xóa nằm trong bản sao lưu (exportAll)', async () => {
    const h = await started();
    const [m1, m2] = await receive(h, 2);
    await h.svc.pinChat(CONV, true);
    await h.svc.pinMessage(CONV, m2!.id, true);
    await h.svc.deleteMessage(CONV, m1!.id);
    const dump = await h.storage.exportAll!();
    expect(dump.conversations[0]!.pinnedAt).toBeTruthy();
    expect(dump.conversations[0]!.pinnedMessageIds).toEqual([m2!.id]);
    expect(dump.messages.find((m) => m.id === m1!.id)).toMatchObject({ deleted: true, text: null });
  });
});
