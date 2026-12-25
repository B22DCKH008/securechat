import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  CONV,
  ME,
  PEER,
  WsSendError,
  apiMsg,
  harness,
  receipt,
  settle,
  wsMessage,
} from '../helpers/chatHarness';
import type { RiskAnalyzer } from '../../src/ai';
import { MOCK_SCHEME } from '../../src/crypto/mockProvider';
import { IdentityChangedError } from '../../src/crypto/types';
import { encodeMedia, encodeReaction, parseContent } from '../../src/features/messages/content';

async function started(opts?: Parameters<typeof harness>[0]) {
  const h = harness(opts);
  await h.svc.start();
  return h;
}

describe('gửi', () => {
  it('WS accepted → lưu seq/messageId, status sent, xóa ciphertext chờ, tiến cursor', async () => {
    const { svc, storage } = await started();
    const m = await svc.sendText(CONV, 'xin chào');
    expect(m.status).toBe('sending');
    await settle();
    const [saved] = await storage.listMessages(CONV);
    expect(saved).toMatchObject({ text: 'xin chào', status: 'sent', seq: 1, messageId: 'srv-id1' });
    expect(saved!.pending).toBeUndefined();
    expect((await storage.getCursor(CONV)).seq).toBe(1);
  });

  it('server chỉ nhận ciphertext + meta, không có plaintext', async () => {
    const { svc, ws } = await started();
    await svc.sendText(CONV, 'bí mật 123');
    await settle();
    const frame = JSON.stringify(ws.sent[0]);
    expect(ws.sent[0]!.protocolMeta).toEqual({ scheme: MOCK_SCHEME });
    expect(ws.sent[0]!.clientMessageId).toBe('id1');
    expect(frame).not.toContain('bí mật'); // chỉ base64 (mock vẫn là base64 của plaintext — chỉ kiểm không lộ dạng thô)
  });

  it('WS chưa kết nối → tự dùng REST (cùng clientMessageId)', async () => {
    const { svc, ws, api, storage } = await started();
    ws.sendImpl = async () => {
      throw new WsSendError('not_connected', 'x');
    };
    await svc.sendText(CONV, 'a');
    await settle();
    expect(api.send).toHaveBeenCalledOnce();
    expect(api.send.mock.calls[0]![1].clientMessageId).toBe('id1');
    expect((await storage.listMessages(CONV))[0]!.status).toBe('sent');
  });

  it('lỗi mạng → failed nhưng giữ ciphertext; retry dùng ĐÚNG clientMessageId và ciphertext', async () => {
    const { svc, ws, api, storage } = await started();
    ws.sendImpl = async () => {
      throw new WsSendError('timeout', 'x');
    };
    api.send.mockRejectedValueOnce(new TypeError('network'));
    await svc.sendText(CONV, 'gửi lại');
    await settle();
    const failed = (await storage.listMessages(CONV))[0]!;
    expect(failed.status).toBe('failed');
    expect(failed.pending?.permanentFailure).toBeFalsy();
    const first = ws.sent[0]!;

    ws.sendImpl = async (p) => ({
      clientMessageId: p.clientMessageId,
      messageId: 'S',
      conversationId: CONV,
      seq: 1,
      duplicate: true,
      state: 'accepted',
    });
    await svc.retry('id1');
    await settle();
    const second = ws.sent[1]!;
    expect(second.clientMessageId).toBe(first.clientMessageId);
    expect(second.ciphertext).toBe(first.ciphertext);
    expect((await storage.listMessages(CONV))[0]).toMatchObject({ status: 'sent', messageId: 'S' });
  });

  it('lỗi vĩnh viễn (409) → không tự gửi lại khi reconnect', async () => {
    const { svc, ws, api, storage } = await started();
    ws.sendImpl = async () => {
      throw new WsSendError('not_connected', 'x');
    };
    api.send.mockRejectedValueOnce(new ApiError(409, 'đổi payload', 'idempotency_conflict'));
    await svc.sendText(CONV, 'a');
    await settle();
    expect((await storage.listMessages(CONV))[0]!.pending?.permanentFailure).toBe(true);
    expect(await storage.listPending()).toHaveLength(0);
  });

  it('quá 64 KiB → failed vĩnh viễn, không gọi mạng', async () => {
    const { svc, ws, api } = await started();
    const m = await svc.sendText(CONV, 'x'.repeat(70_000)); // mock: ciphertext ≈ plaintext
    expect(m.status).toBe('failed');
    expect(m.pending?.permanentFailure).toBe(true);
    await settle();
    expect(ws.sent).toHaveLength(0);
    expect(api.send).not.toHaveBeenCalled();
  });

  it('retryPending gửi lại tin dang dở theo thứ tự tạo', async () => {
    const { svc, ws, storage } = await started();
    for (const id of ['b', 'a']) {
      await storage.putMessage({
        id,
        clientMessageId: id,
        conversationId: CONV,
        senderId: ME,
        direction: 'out',
        text: id,
        status: 'sending',
        createdAt: id === 'a' ? '2026-01-01T00:00:01Z' : '2026-01-01T00:00:02Z',
        pending: { ciphertext: btoa(id), protocolMeta: {} },
      });
    }
    await svc.retryPending();
    expect(ws.sent.map((p) => p.clientMessageId)).toEqual(['a', 'b']);
  });
});

describe('nhận', () => {
  it('giải mã, lưu, gửi ack delivered, tiến cursor', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1));
    await settle();
    expect(await storage.listMessages(CONV)).toMatchObject([
      { id: 'm1', text: 'tin 1', status: 'received', direction: 'in' },
    ]);
    expect(ws.acks).toEqual([{ id: 'm1', state: 'delivered' }]);
    expect((await storage.getCursor(CONV)).seq).toBe(1);
  });

  it('khử trùng (at-least-once): cùng messageId đến hai lần chỉ lưu một', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1));
    ws.fire('message', wsMessage(1));
    await settle();
    expect(await storage.listMessages(CONV)).toHaveLength(1);
    expect(ws.acks).toHaveLength(1);
  });

  it('hụt seq (đến 3 khi mới có 1) → gọi sync với cursor đúng, xử lý đủ theo thứ tự', async () => {
    const { ws, api, storage, syncCalls } = await started();
    ws.fire('message', wsMessage(1));
    await settle();
    api.syncPages.push({
      conversations: [
        { conversationId: CONV, messages: [apiMsg(2), apiMsg(3)], nextCursor: 3, hasMore: false },
      ],
    });
    ws.fire('message', wsMessage(3));
    await settle();
    expect(syncCalls.at(-1)!.cursors).toEqual({ [CONV]: 1 });
    expect((await storage.listMessages(CONV)).map((m) => m.seq)).toEqual([1, 2, 3]);
    expect((await storage.getCursor(CONV)).seq).toBe(3);
  });

  it('không giải mã được → vẫn lưu "undecryptable" và tiến cursor (không kẹt hàng đợi)', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1, { protocolMeta: { scheme: 'signal' } }));
    ws.fire('message', wsMessage(2));
    await settle();
    const ms = await storage.listMessages(CONV);
    expect(ms.map((m) => m.status)).toEqual(['undecryptable', 'received']);
    expect(ms[0]!.text).toBeNull();
    expect((await storage.getCursor(CONV)).seq).toBe(2);
  });

  it('tin hệ thống của nhóm (kind=system): không giải mã, không ack, lưu để hiển thị, tiến cursor', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1, { kind: 'system', ciphertext: '' }));
    ws.fire('message', wsMessage(2));
    await settle();
    const ms = await storage.listMessages(CONV);
    expect(ms.map((m) => m.seq)).toEqual([1, 2]);
    expect(ms[0]!.text).toBeNull(); // không có nội dung để giải mã
    expect(ws.acks).toEqual([{ id: 'm2', state: 'delivered' }]); // chỉ tin thường mới ack
    expect((await storage.getCursor(CONV)).seq).toBe(2);
  });

  it('tin hệ thống đến qua sync cũng được lưu, cursor đi tiếp', async () => {
    const { ws, api, storage } = await started();
    api.syncPages.push({
      conversations: [
        {
          conversationId: CONV,
          messages: [apiMsg(1, { kind: 'system', ciphertext: '' }), apiMsg(2)],
          nextCursor: 2,
          hasMore: false,
        },
      ],
    });
    ws.fire('resync');
    await settle();
    expect((await storage.listMessages(CONV)).map((m) => m.seq)).toEqual([1, 2]);
    expect((await storage.getCursor(CONV)).seq).toBe(2);
  });

  it('danh sách hội thoại từ server: giữ cả chat 1:1 và nhóm', async () => {
    const { svc, api, storage } = await started();
    const [direct] = await api.listConversations();
    api.listConversations.mockResolvedValueOnce([direct!, { ...direct!, id: 'g1', kind: 'group' }]);
    const list = await svc.refreshConversations();
    expect(list.map((c) => c.id)).toEqual([direct!.id, 'g1']);
    expect((await storage.listConversations()).map((c) => c.id)).toEqual([direct!.id, 'g1']);
  });

  it('base64 hỏng không làm sập', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1, { ciphertext: '***' }));
    await settle();
    expect((await storage.listMessages(CONV))[0]!.status).toBe('undecryptable');
  });

  it('ack qua REST khi WS không gửi được', async () => {
    const { ws, api } = await started();
    ws.ackOk = false;
    ws.fire('message', wsMessage(1));
    await settle();
    expect(api.receipt).toHaveBeenCalledWith('m1', 'delivered');
  });

  it('echo tin của chính mình ghép vào bản local, không tạo bản trùng', async () => {
    const { svc, ws, storage } = await started();
    ws.sendImpl = async () => new Promise(() => {}); // accepted chưa về
    await svc.sendText(CONV, 'hello');
    await settle();
    ws.fire(
      'message',
      wsMessage(1, {
        senderId: ME,
        messageId: 'srv1',
        clientMessageId: 'id1',
        ciphertext: btoa('hello'),
      }),
    );
    await settle();
    const ms = await storage.listMessages(CONV);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({
      id: 'id1',
      messageId: 'srv1',
      seq: 1,
      status: 'sent',
      text: 'hello',
    });
    expect(ms[0]!.pending).toBeUndefined();
  });

  it('tin của mình từ thiết bị khác → hiển thị placeholder không đọc được', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1, { senderId: ME }));
    await settle();
    expect((await storage.listMessages(CONV))[0]).toMatchObject({
      direction: 'out',
      text: null,
      status: 'undecryptable',
    });
  });
});

describe('receipt', () => {
  async function sent() {
    const h = await started();
    await h.svc.sendText(CONV, 'a');
    await settle();
    return h;
  }

  it('delivered → read, KHÔNG hạ khi receipt đến lộn xộn', async () => {
    const { ws, storage } = await sent();
    ws.fire('receipt', receipt({ messageId: 'srv-id1', state: 'read', receiptSeq: 2 }));
    await settle();
    ws.fire('receipt', receipt({ messageId: 'srv-id1', state: 'delivered', receiptSeq: 1 }));
    await settle();
    expect((await storage.listMessages(CONV))[0]!.status).toBe('read');
  });

  it('lưu receiptSeq (đơn điệu) tách biệt với cursor tin', async () => {
    const { ws, storage } = await sent();
    ws.fire('receipt', receipt({ messageId: 'srv-id1', receiptSeq: 7 }));
    ws.fire('receipt', receipt({ messageId: 'srv-id1', receiptSeq: 3 }));
    await settle();
    expect(await storage.getCursor(CONV)).toMatchObject({ receiptSeq: 7, seq: 1 });
  });

  it('receipt đến trước accepted được áp dụng khi accepted về', async () => {
    const { svc, ws, storage } = await started();
    let resolve!: (v: any) => void;
    ws.sendImpl = () => new Promise((r) => (resolve = r));
    await svc.sendText(CONV, 'a');
    await settle();
    ws.fire('receipt', receipt({ messageId: 'SRV', state: 'read' }));
    await settle();
    resolve({
      clientMessageId: 'id1',
      messageId: 'SRV',
      conversationId: CONV,
      seq: 1,
      duplicate: false,
      state: 'accepted',
    });
    await settle();
    expect((await storage.listMessages(CONV))[0]!.status).toBe('read');
  });

  it('receipt về tin người khác gửi bị bỏ qua', async () => {
    const { ws, storage } = await started();
    ws.fire('message', wsMessage(1));
    await settle();
    ws.fire(
      'receipt',
      receipt({ messageId: 'm1', senderId: PEER, recipientId: ME, state: 'read' }),
    );
    await settle();
    expect((await storage.listMessages(CONV))[0]!.status).toBe('received');
  });

  it('markRead gửi ack read một lần cho mỗi tin chưa đọc', async () => {
    const { svc, ws } = await started();
    ws.fire('message', wsMessage(1));
    ws.fire('message', wsMessage(2));
    await settle();
    ws.acks.length = 0;
    const seen = new Set<string>();
    await svc.markRead(CONV, seen);
    await svc.markRead(CONV, seen);
    expect(ws.acks).toEqual([
      { id: 'm1', state: 'read' },
      { id: 'm2', state: 'read' },
    ]);
  });
});

describe('đồng bộ', () => {
  it('khi kết nối: sync từ cursor lưu sẵn, phân trang theo hasMore, rồi gửi lại tin chờ', async () => {
    const { ws, api, storage, syncCalls } = await started();
    await storage.setCursor(CONV, { seq: 5, receiptSeq: 2 });
    api.syncPages.push(
      {
        conversations: [
          { conversationId: CONV, messages: [apiMsg(6), apiMsg(7)], nextCursor: 7, hasMore: true },
        ],
      },
      {
        conversations: [
          { conversationId: CONV, messages: [apiMsg(8)], nextCursor: 8, hasMore: false },
        ],
      },
    );
    await storage.putMessage({
      id: 'p',
      clientMessageId: 'p',
      conversationId: CONV,
      senderId: ME,
      direction: 'out',
      text: 'p',
      status: 'failed',
      createdAt: '2026-01-01T00:00:00Z',
      pending: { ciphertext: btoa('p'), protocolMeta: {} },
    });
    ws.fire('open');
    await settle();
    expect(syncCalls[0]).toMatchObject({ cursors: { [CONV]: 5 }, receiptCursors: { [CONV]: 2 } });
    expect(syncCalls[1]!.cursors[CONV]).toBe(7);
    expect((await storage.getCursor(CONV)).seq).toBe(8);
    expect(ws.sent.map((p) => p.clientMessageId)).toContain('p');
  });

  it('server trả hasMore nhưng không tiến → dừng, không lặp vô hạn', async () => {
    const { ws, api, syncCalls } = await started();
    for (let i = 0; i < 5; i++)
      api.syncPages.push({
        conversations: [{ conversationId: CONV, messages: [], nextCursor: 0, hasMore: true }],
      });
    ws.fire('open');
    await settle();
    expect(syncCalls.length).toBeLessThanOrEqual(2);
  });

  it('nhiều lần resync chồng nhau gộp lại (không bão request)', async () => {
    const { svc, api } = await started();
    await Promise.all([svc.syncAll(), svc.syncAll(), svc.syncAll(), svc.syncAll()]);
    expect(api.sync.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('resync từ server kích hoạt sync', async () => {
    const { ws, api } = await started();
    ws.fire('resync');
    await settle();
    expect(api.sync).toHaveBeenCalled();
  });

  it('resync ngay sau khi kết nối đã được lượt đồng bộ lúc kết nối bao phủ: không sync thêm', async () => {
    const { ws, api } = await started();
    ws.fire('open'); // onConnected: một lượt sync
    ws.fire('resync'); // server luôn gửi gợi ý này ngay sau khi kết nối
    await settle();
    expect(api.sync).toHaveBeenCalledTimes(1);
  });
});

describe('gộp yêu cầu tải danh sách hội thoại', () => {
  it('nhiều nơi cùng hỏi lúc khởi động (maxAgeMs > 0) chỉ tạo một yêu cầu', async () => {
    const { svc, api } = await started();
    api.listConversations.mockClear();
    await Promise.all([
      svc.refreshConversations(3000),
      svc.refreshConversations(3000),
      svc.refreshConversations(3000),
    ]);
    expect(api.listConversations).toHaveBeenCalledTimes(1);
    await svc.refreshConversations(3000); // vừa tải xong: dùng lại
    expect(api.listConversations).toHaveBeenCalledTimes(1);
  });

  it('gọi bắt buộc (mặc định) luôn tải lại sau lượt đang chạy, không dùng kết quả cũ', async () => {
    const { svc, api } = await started();
    api.listConversations.mockClear();
    const first = svc.refreshConversations(3000);
    const forced = svc.refreshConversations();
    await Promise.all([first, forced]);
    expect(api.listConversations).toHaveBeenCalledTimes(2);
  });
});

describe('AI trên tin nhận', () => {
  const analyzer = (over: Partial<RiskAnalyzer> = {}): RiskAnalyzer => ({
    init: async () => {},
    analyzeMessage: async () => ({
      status: 'ok',
      label: 'scam',
      confidence: 0.9,
      modelVersion: 'v1',
      latencyMs: 1,
    }),
    analyzeUrl: async (url) => ({
      status: 'ok',
      url,
      label: 'benign',
      confidence: 0.9,
      modelVersion: 'u1',
      latencyMs: 1,
    }),
    ...over,
  });

  it('lưu kết quả cảnh báo kèm tin nhận', async () => {
    const { ws, storage } = await started({ analyzer: analyzer() });
    ws.fire('message', wsMessage(1, { ciphertext: btoa('ban da trung thuong') }));
    await settle();
    expect((await storage.listMessages(CONV))[0]!.risk).toMatchObject({
      level: 'warn',
      label: 'scam',
    });
  });

  it('AI lỗi/quá hạn → level "unknown" (không báo an toàn), tin vẫn hiển thị', async () => {
    const a = analyzer({ analyzeMessage: async () => ({ status: 'timeout' }) });
    const { ws, storage } = await started({ analyzer: a });
    ws.fire('message', wsMessage(1));
    await settle();
    const m = (await storage.listMessages(CONV))[0]!;
    expect(m.text).toBe('tin 1');
    expect(m.risk?.level).toBe('unknown');
  });

  it('analyzer ném exception không làm hỏng việc nhận tin', async () => {
    const a = analyzer({
      analyzeMessage: async () => {
        throw new Error('boom');
      },
    });
    const { ws, svc, storage } = await started({ analyzer: a });
    const errors = vi.fn();
    svc.on('error', errors);
    ws.fire('message', wsMessage(1));
    await settle();
    const m = (await storage.listMessages(CONV))[0]!;
    expect(m.text).toBe('tin 1');
    expect(errors).toHaveBeenCalled();
    // Lỗi phân tích: ghi rõ "chưa kiểm tra được", không để trống như tin đã quét sạch.
    expect(m.risk).toMatchObject({ level: 'unknown' });
    expect(m.risk?.pendingAt).toBeUndefined();
  });
});

describe('reaction và media', () => {
  const ref = {
    kind: 'image' as const,
    mime: 'image/png' as const,
    attachmentId: '11111111-2222-3333-4444-555555555555',
    key: btoa('k'.repeat(32)),
    iv: btoa('i'.repeat(12)),
    sha256: btoa('h'.repeat(32)),
    size: 10,
  };
  const wire = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

  it('reaction đi như tin thường, server không thấy trường nào riêng', async () => {
    const { svc, ws, storage } = await started();
    await svc.sendReaction(CONV, 'm1', '👍');
    await settle();
    expect(Object.keys(ws.sent[0]!).sort()).toEqual(
      ['ciphertext', 'clientCreatedAt', 'clientMessageId', 'conversationId', 'protocolMeta'].sort(),
    );
    expect(ws.sent[0]!.protocolMeta).toEqual({ scheme: MOCK_SCHEME });
    expect((await storage.listMessages(CONV))[0]!.status).toBe('sent');
  });

  it('nhận reaction: lưu, tiến cursor, không ack delivered/read, không chạy AI', async () => {
    const analyzer: RiskAnalyzer = {
      init: async () => {},
      analyzeMessage: vi.fn(async () => ({ status: 'unavailable' as const })),
      analyzeUrl: vi.fn(async (url: string) => ({ status: 'unavailable' as const, url })),
    };
    const { svc, ws, storage } = await started({ analyzer });
    ws.fire('message', wsMessage(1, { ciphertext: wire(encodeReaction('m0', '❤️', 'add')) }));
    await settle();
    expect((await storage.getCursor(CONV)).seq).toBe(1);
    await svc.markRead(CONV);
    expect(ws.acks).toEqual([]);
    expect(analyzer.analyzeMessage).not.toHaveBeenCalled();
  });

  it('media: gửi tham chiếu trong nội dung; nhận thì ack delivered và read', async () => {
    const { svc, ws, storage } = await started();
    await svc.sendMedia(CONV, ref);
    await settle();
    expect(parseContent((await storage.listMessages(CONV))[0]!.text!)).toEqual({
      type: 'media',
      media: ref,
    });
    ws.fire('message', wsMessage(2, { ciphertext: wire(encodeMedia(ref)) }));
    await settle();
    await svc.markRead(CONV);
    expect(ws.acks.map((a) => a.state)).toEqual(['delivered', 'read']);
  });

  it('chữ gõ giống nội dung có cấu trúc được bọc lại thành chữ', async () => {
    const { svc, storage } = await started();
    const forged = encodeReaction('m1', '👍', 'add');
    await svc.sendText(CONV, forged);
    await settle();
    expect(parseContent((await storage.listMessages(CONV))[0]!.text!)).toEqual({
      type: 'text',
      text: forged,
    });
  });
});

describe('lỗi mã hóa và danh tính (SC9)', () => {
  const peer = { userId: PEER, deviceId: 1 };

  it('chỉ xác nhận với mô-đun mã hóa SAU khi plaintext đã lưu', async () => {
    const h = await started();
    const order: string[] = [];
    h.crypto.confirmDecrypted = async () => {
      order.push(`confirm:${(await h.storage.listMessages(CONV)).length}`);
    };
    h.ws.fire('message', wsMessage(1));
    await settle();
    expect(order).toEqual(['confirm:1']);
  });

  it('không giải mã được: giữ ciphertext, tiến cursor; thử lại thành công thì hiện tin', async () => {
    const h = await started();
    const real = h.crypto.decrypt.bind(h.crypto);
    h.crypto.decrypt = async () => {
      throw new IdentityChangedError(peer);
    };
    h.ws.fire('message', wsMessage(1));
    await settle();
    let [m] = await h.storage.listMessages(CONV);
    expect(m).toMatchObject({ status: 'undecryptable', text: null });
    expect(m!.sealed?.ciphertext).toBe(btoa('tin 1'));
    expect((await h.storage.getCursor(CONV)).seq).toBe(1);

    h.crypto.decrypt = real;
    const accepted: string[] = [];
    h.crypto.acceptIdentity = async (_p, n) => void accepted.push(n);
    await h.svc.trustPeer(CONV, '12345');
    await settle();
    [m] = await h.storage.listMessages(CONV);
    expect(accepted).toEqual(['12345']);
    expect(m).toMatchObject({ status: 'received', text: 'tin 1' });
    expect(m!.sealed).toBeUndefined();
  });

  it('mã hóa thất bại: tin failed, không gửi gì; trustPeer mã hóa lại và gửi', async () => {
    const h = await started();
    const real = h.crypto.encrypt.bind(h.crypto);
    h.crypto.encrypt = async () => {
      throw new IdentityChangedError(peer);
    };
    await h.svc.sendText(CONV, 'đang chờ tin cậy');
    await settle();
    expect(h.ws.sent).toEqual([]);
    await expect(h.svc.retry('id1')).resolves.toBeUndefined(); // vẫn lỗi, không ném ra ngoài
    expect((await h.storage.listMessages(CONV))[0]).toMatchObject({ status: 'failed' });

    h.crypto.encrypt = real;
    await h.svc.trustPeer(CONV, 'x');
    await settle();
    expect(h.ws.sent).toHaveLength(1);
    expect((await h.storage.listMessages(CONV))[0]!.status).toBe('sent');
  });
});

describe('hội thoại mới do người khác mở', () => {
  it('tin đến cho hội thoại chưa biết thì tải lại danh sách một lần', async () => {
    const h = await started();
    h.ws.fire('message', wsMessage(1));
    await settle();
    expect(h.api.listConversations).toHaveBeenCalled();
    expect((await h.svc.listConversations()).map((c) => c.id)).toEqual([CONV]);
    const calls = h.api.listConversations.mock.calls.length;
    h.ws.fire('message', wsMessage(2));
    await settle();
    expect(h.api.listConversations.mock.calls.length).toBe(calls);
  });
});

describe('tên đăng nhập trong hội thoại', () => {
  it('mở chat theo tên: giữ tên người kia dù API mở hội thoại không trả tên', async () => {
    const { svc } = await started();
    const c = await svc.openWith(PEER, 'bob_2');
    expect(c.memberUsernames).toEqual({ [PEER]: 'bob_2' });
    const [stored] = await svc.listConversations();
    expect(stored!.memberUsernames?.[PEER]).toBe('bob_2');
  });
});

describe('ngữ cảnh người gửi trên tin nhận', () => {
  const benign = (): RiskAnalyzer => ({
    init: async () => {},
    analyzeMessage: async () => ({
      status: 'ok',
      label: 'benign',
      confidence: 0.9,
      modelVersion: 'v1',
      latencyMs: 1,
    }),
    analyzeUrl: async (url) => ({
      status: 'ok',
      url,
      label: 'benign',
      confidence: 0.9,
      modelVersion: 'u1',
      latencyMs: 1,
    }),
  });
  const ASK = btoa('chuyen giup toi 300k nhe');
  const riskOf = async (storage: Awaited<ReturnType<typeof started>>['storage'], i = 0) =>
    (await storage.listMessages(CONV))[i]!.risk;

  it('người chưa kết bạn xin tiền: model nói bình thường nhưng vẫn cảnh báo kèm cờ ngữ cảnh', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: 'unknown', keyChanged: false }),
    });
    ws.fire('message', wsMessage(1, { ciphertext: ASK }));
    await settle();
    expect(await riskOf(storage)).toMatchObject({
      level: 'warn',
      label: 'benign',
      context: ['unknown_sender_request'],
    });
  });

  it('người chưa kết bạn vẫn có cờ dù đã nhắn nhiều tin trước đó', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: 'unknown', keyChanged: false }),
    });
    for (let i = 1; i <= 25; i++) {
      ws.fire('message', wsMessage(i));
      await settle();
    }
    ws.fire('message', wsMessage(26, { ciphertext: ASK }));
    await settle();
    expect((await riskOf(storage, 25))?.context).toEqual(['unknown_sender_request']);
  });

  it('bạn bè nhưng mới nhắn ít tin: cảnh báo; đủ 20 tin trước đó thì không', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: 'friend', keyChanged: false }),
    });
    ws.fire('message', wsMessage(1, { ciphertext: ASK }));
    await settle();
    expect((await riskOf(storage, 0))?.context).toEqual(['new_contact_request']);
    for (let i = 2; i <= 21; i++) {
      ws.fire('message', wsMessage(i));
      await settle();
    }
    ws.fire('message', wsMessage(22, { ciphertext: ASK }));
    await settle();
    const r = await riskOf(storage, 21);
    expect(r?.level).toBe('none');
    expect(r?.context).toBeUndefined();
  });

  it('bạn bè lâu năm nhưng vừa đổi khóa: cảnh báo', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: 'friend', keyChanged: true }),
    });
    for (let i = 1; i <= 21; i++) {
      ws.fire('message', wsMessage(i));
      await settle();
    }
    ws.fire('message', wsMessage(22, { ciphertext: ASK }));
    await settle();
    expect((await riskOf(storage, 21))?.context).toEqual(['key_changed_request']);
  });

  it('chưa tải xong danh sách bạn (relation không rõ): không đoán', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: undefined, keyChanged: false }),
    });
    ws.fire('message', wsMessage(1, { ciphertext: ASK }));
    await settle();
    expect((await riskOf(storage))?.context).toBeUndefined();
  });

  it('tin không nhắc tiền hoặc mã thì không có cờ, dù người gửi chưa kết bạn', async () => {
    const { ws, storage } = await started({
      analyzer: benign(),
      senderContext: () => ({ relation: 'unknown', keyChanged: true }),
    });
    ws.fire('message', wsMessage(1));
    await settle();
    expect((await riskOf(storage))?.context).toBeUndefined();
  });

  it('chỉ nâng, không hạ: model đã nói scam thì bạn bè lâu năm cũng không làm mất cảnh báo', async () => {
    const scam: RiskAnalyzer = {
      ...benign(),
      analyzeMessage: async () => ({
        status: 'ok',
        label: 'scam',
        confidence: 0.9,
        modelVersion: 'v1',
        latencyMs: 1,
      }),
    };
    const { ws, storage } = await started({
      analyzer: scam,
      senderContext: () => ({ relation: 'friend', keyChanged: false }),
    });
    for (let i = 1; i <= 21; i++) {
      ws.fire('message', wsMessage(i));
      await settle();
    }
    ws.fire('message', wsMessage(22, { ciphertext: ASK }));
    await settle();
    expect((await riskOf(storage, 21))?.level).toBe('warn');
  });
});
