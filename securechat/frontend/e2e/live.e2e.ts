/**
 * Chạy code client thật (ApiClient, WsClient, ChatService, MediaService) với hai instance backend,
 * PostgreSQL, Redis, Kafka và kho object thật. Mã hóa tin vẫn là MockCryptoProvider.
 *
 *   docker compose -f docker-compose.yml -f compose.media.yml up -d --build
 *   E2E_BASE_A=http://localhost:8081 E2E_BASE_B=http://localhost:8082 npm run test:e2e
 *
 * Thiếu biến môi trường là LỖI (không skip), để không bị hiểu nhầm là đã kiểm.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockCryptoProvider } from '../src/crypto/mockProvider';
import { MediaService } from '../src/features/media/mediaService';
import { ChatService } from '../src/features/messages/chatService';
import { parseContent } from '../src/features/messages/content';
import { buildTimeline } from '../src/features/messages/timeline';
import { MemoryStorage } from '../src/storage';
import { ApiClient, ApiError } from '../src/transport/rest';
import { WsClient } from '../src/transport/ws';

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`thiếu biến môi trường ${name}`);
  return v;
};

async function user(base: string, name: string) {
  const api = new ApiClient({ baseUrl: base });
  const tokens = await api.register({ username: name, password: 'e2e-password-0123456789' });
  const ws = new WsClient({
    url: `${base.replace(/^http/, 'ws')}/ws`,
    getToken: () => api.tokens.getAccessToken(),
    onAuthRejected: async () => false,
  });
  const storage = new MemoryStorage();
  const chat = new ChatService({
    me: { userId: tokens.userId, deviceId: 1 },
    api,
    ws,
    crypto: new MockCryptoProvider(),
    storage,
  });
  const errors: string[] = [];
  chat.on('error', (e) => errors.push(`${e.where}: ${e.message}`));
  return { api, ws, chat, storage, media: new MediaService(api), id: tokens.userId, errors };
}

async function until<T>(read: () => Promise<T | undefined>, what: string): Promise<T> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const v = await read();
    if (v !== undefined) return v;
    if (Date.now() > deadline) throw new Error(`hết thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('backend thật: alice ở instance A, bob ở instance B', () => {
  const run = Date.now().toString(36);
  let alice: Awaited<ReturnType<typeof user>>;
  let bob: Awaited<ReturnType<typeof user>>;
  let conv: string;

  beforeAll(async () => {
    alice = await user(need('E2E_BASE_A'), `e2ea${run}`);
    bob = await user(need('E2E_BASE_B'), `e2eb${run}`);
    await alice.chat.start();
    await bob.chat.start();
    conv = (await alice.chat.openWith(bob.id)).id;
    await bob.chat.refreshConversations();
  });
  afterAll(() => {
    alice?.chat.stop();
    bob?.chat.stop();
  });

  const timeline = async (who: typeof alice) => buildTimeline(await who.chat.messages(conv));
  const textOf = async (who: typeof alice, text: string) =>
    (await timeline(who)).find((i) => i.message.text === text);

  it('tin chữ có emoji tới bob và alice thấy đã nhận, rồi đã xem', async () => {
    await alice.chat.sendText(conv, 'chào bob 👋');
    const got = await until(() => textOf(bob, 'chào bob 👋'), 'bob nhận tin');
    expect(got.message.direction).toBe('in');
    await until(
      async () => (await textOf(alice, 'chào bob 👋'))?.message.status === 'delivered' || undefined,
      'delivered',
    );
    await bob.chat.markRead(conv);
    await until(
      async () => (await textOf(alice, 'chào bob 👋'))?.message.status === 'read' || undefined,
      'read',
    );
  });

  it('bob thả cảm xúc rồi gỡ; alice thấy trên đúng tin gốc', async () => {
    const target = (await textOf(bob, 'chào bob 👋'))!.message.messageId!;
    await bob.chat.sendReaction(conv, target, '❤️');
    const reacted = await until(async () => {
      const i = await textOf(alice, 'chào bob 👋');
      return i?.reactions.length ? i : undefined;
    }, 'alice thấy reaction');
    expect(reacted.reactions).toEqual([{ emoji: '❤️', count: 1, mine: false }]);
    expect(await timeline(alice)).toHaveLength(1);
    await bob.chat.sendReaction(conv, target, '❤️', 'remove');
    await until(
      async () => (await textOf(alice, 'chào bob 👋'))?.reactions.length === 0 || undefined,
      'gỡ reaction',
    );
  });

  it('gửi ảnh: upload bản mã, bob tải và giải mã đúng từng byte', async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(60_000));
    const ref = await alice.media.upload(conv, new Blob([bytes], { type: 'image/png' }));
    await alice.chat.sendMedia(conv, ref);
    const got = await until(async () => {
      for (const i of await timeline(bob)) {
        const c = parseContent(i.message.text ?? '');
        if (c.type === 'media') return c.media;
      }
      return undefined;
    }, 'bob nhận tin ảnh');
    const blob = await bob.media.download(got);
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);

    // Nội dung trên kho là bản mã.
    const slot = await bob.api.getAttachment(got.attachmentId);
    const stored = new Uint8Array(await (await fetch(slot.downloadUrl)).arrayBuffer());
    expect(stored.length).toBe(bytes.length + 16);
    expect(Buffer.from(stored).includes(Buffer.from(bytes.subarray(0, 32)))).toBe(false);

    const eve = await user(need('E2E_BASE_A'), `e2ee${run}`);
    await expect(eve.api.getAttachment(got.attachmentId)).rejects.toThrow(ApiError);
  });

  it('bob offline vẫn nhận đủ tin và video sau khi nối lại', async () => {
    bob.chat.stop();
    await alice.chat.sendText(conv, 'khi bạn offline');
    const ref = await alice.media.upload(
      conv,
      new Blob([new Uint8Array(5000)], { type: 'video/mp4' }),
    );
    await alice.chat.sendMedia(conv, ref);
    await bob.chat.start();
    await until(() => textOf(bob, 'khi bạn offline'), 'sync tin chữ');
    await until(async () => {
      return (await timeline(bob)).some((i) => {
        const c = parseContent(i.message.text ?? '');
        return c.type === 'media' && c.media.kind === 'video';
      })
        ? true
        : undefined;
    }, 'sync video');
    expect((await bob.media.download(ref)).size).toBe(5000);
    expect([...alice.errors, ...bob.errors]).toEqual([]);
  });
});
