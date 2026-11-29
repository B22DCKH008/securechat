import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { MockCryptoProvider } from '../../src/crypto/mockProvider';
import { PREKEY_BATCH, SIGNAL_SCHEME, SignalCryptoProvider } from '../../src/crypto/signalProvider';
import { openIndexedDbKeyStore } from '../../src/crypto/signalStore';
import { DecryptError, IdentityChangedError } from '../../src/crypto/types';
import { FakeDirectory, signalUser } from '../helpers/keyDirectory';

// Mỗi người dùng sinh 100 prekey bằng JS/asm.js: chậm khi cả bộ test chạy song song.
vi.setConfig({ testTimeout: 30_000 });

type User = Awaited<ReturnType<typeof signalUser>>;
const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';

async function pair(clock?: () => number) {
  const dir = new FakeDirectory();
  const opts = clock ? { now: clock } : {};
  return { dir, alice: await signalUser(dir, A, opts), bob: await signalUser(dir, B, opts) };
}
const seal = (from: User, to: User, text: string) => from.provider.encrypt(to.ref, text);
const open = (to: User, from: User, m: Awaited<ReturnType<typeof seal>>) =>
  to.provider.decrypt(from.ref, m.ciphertext, m.protocolMeta);
async function say(from: User, to: User, text: string) {
  const m = await seal(from, to, text);
  expect(await open(to, from, m)).toBe(text);
  await to.provider.confirmDecrypted(from.ref, m.ciphertext);
  return m;
}
const contains = (hay: Uint8Array, needle: string) =>
  Buffer.from(hay).includes(Buffer.from(needle, 'utf8'));

describe('Signal: phiên và tin nhắn', () => {
  it('X3DH + ratchet hai chiều; bản mã không chứa bản rõ; tin mở phiên rồi tin thường', async () => {
    const { alice, bob } = await pair();
    const first = await say(alice, bob, 'xin chào BI-MAT-1 🚀');
    expect(first.protocolMeta).toEqual({ scheme: SIGNAL_SCHEME, type: 3, deviceId: 1 });
    expect(contains(first.ciphertext, 'BI-MAT-1')).toBe(false);
    const reply = await say(bob, alice, 'chào lại');
    expect(reply.protocolMeta.type).toBe(1);
    expect((await say(alice, bob, 'sau khi có trả lời')).protocolMeta.type).toBe(1);
    for (let i = 0; i < 5; i++) {
      await say(alice, bob, `a${i}`);
      await say(bob, alice, `b${i}`);
    }
    const long = 'x'.repeat(4000);
    await say(alice, bob, long);
  });

  it('cùng một nội dung cho ra bản mã khác nhau', async () => {
    const { alice, bob } = await pair();
    const one = await seal(alice, bob, 'giống nhau');
    const two = await seal(alice, bob, 'giống nhau');
    expect(Buffer.from(one.ciphertext).equals(Buffer.from(two.ciphertext))).toBe(false);
  });

  it('giải mã được khi đến lệch thứ tự (offline nhiều tin)', async () => {
    const { alice, bob } = await pair();
    const msgs = [];
    for (let i = 0; i < 6; i++) msgs.push(await seal(alice, bob, `tin ${i}`));
    for (const i of [3, 0, 5, 1, 4, 2]) expect(await open(bob, alice, msgs[i]!)).toBe(`tin ${i}`);
  });

  it('mã hóa đồng thời không làm hỏng ratchet', async () => {
    const { alice, bob } = await pair();
    const sent = await Promise.all(Array.from({ length: 10 }, (_, i) => seal(alice, bob, `p${i}`)));
    for (const [i, m] of sent.entries()) expect(await open(bob, alice, m)).toBe(`p${i}`);
  });

  it('prekey dùng một lần bị tiêu thụ; hết prekey vẫn lập được phiên', async () => {
    const { dir, alice, bob } = await pair();
    expect(await bob.store.get('prekey:1')).toBeDefined();
    await say(alice, bob, 'a');
    expect(await bob.store.get('prekey:1')).toBeUndefined();
    const carol = await signalUser(dir, 'cccccccc-0000-4000-8000-000000000003');
    dir.prekeys.get(B)!.clear();
    await say(carol, bob, 'không còn prekey');
  });

  it('khóa và phiên còn nguyên sau khi khởi động lại', async () => {
    const { dir, alice, bob } = await pair();
    await say(alice, bob, 'trước');
    await say(bob, alice, 'ok');
    const again = await signalUser(dir, A, { store: alice.store });
    await say(again, bob, 'sau khi tải lại trang');
    await say(bob, again, 'vẫn đọc được');
  });

  it('kho IndexedDB: giữ phiên qua lần mở mới', async () => {
    const dir = new FakeDirectory();
    const mk = (id: string) =>
      signalUser(dir, id, { openStore: openIndexedDbKeyStore, store: undefined });
    const alice = await mk(A);
    const bob = await mk(B);
    await say(alice, bob, 'qua IndexedDB');
    await say(await mk(B), alice, 'sau khi mở lại');
  });

  it('wipe xóa sạch khóa', async () => {
    const { alice } = await pair();
    await alice.provider.wipe();
    expect(await alice.store.get('self')).toBeUndefined();
  });
});

describe('Signal: giao hàng at-least-once và lỗi', () => {
  it('tin lặp trước khi xác nhận đã lưu: trả lại đúng plaintext (crash giữa giải mã và lưu)', async () => {
    const { alice, bob } = await pair();
    const m = await seal(alice, bob, 'không được mất');
    expect(await open(bob, alice, m)).toBe('không được mất');
    expect(await open(bob, alice, m)).toBe('không được mất');
    await bob.provider.confirmDecrypted(alice.ref, m.ciphertext);
    await expect(open(bob, alice, m)).rejects.toBeInstanceOf(DecryptError);
    await say(alice, bob, 'phiên vẫn dùng được');
  });

  it('commit lỗi khi giải mã: không ghi gì, thử lại thành công', async () => {
    const { alice, bob } = await pair();
    const m = await seal(alice, bob, 'thử lại');
    bob.store.failNext = true;
    await expect(open(bob, alice, m)).rejects.toThrow();
    expect(await bob.store.get(`session:${A}.1`)).toBeUndefined();
    expect(await bob.store.get('prekey:1')).toBeDefined();
    expect(await open(bob, alice, m)).toBe('thử lại');
  });

  it('tin bị sửa bị từ chối và không làm hỏng phiên', async () => {
    const { alice, bob } = await pair();
    await say(alice, bob, '1');
    await say(bob, alice, '2');
    const m = await seal(alice, bob, 'nguyên bản');
    for (const at of [m.ciphertext.length - 1, m.ciphertext.length >> 1]) {
      const bad = new Uint8Array(m.ciphertext);
      bad[at]! ^= 1;
      await expect(open(bob, alice, { ...m, ciphertext: bad })).rejects.toBeInstanceOf(
        DecryptError,
      );
    }
    expect(await open(bob, alice, m)).toBe('nguyên bản');
  });

  it('không chấp nhận hạ cấp xuống bản không mã hóa', async () => {
    const { alice, bob } = await pair();
    const plain = await new MockCryptoProvider().encrypt(bob.ref, 'giả mạo');
    await expect(open(bob, alice, plain)).rejects.toBeInstanceOf(DecryptError);
  });
});

describe('Signal: danh tính', () => {
  it('server tráo chữ ký signed prekey: không lập phiên', async () => {
    const { dir, alice, bob } = await pair();
    const b = dir.bundles.get(B)!;
    const sig = Buffer.from(b.signedPreKeySignature, 'base64');
    sig[5]! ^= 1;
    dir.bundles.set(B, { ...b, signedPreKeySignature: sig.toString('base64') });
    await expect(seal(alice, bob, 'x')).rejects.toThrow(/signature/i);
    expect(await alice.store.get(`session:${B}.1`)).toBeUndefined();
    expect(await alice.store.get(`identity:${B}.1`)).toBeUndefined();
  });

  it('hai phía thấy cùng một mã an toàn 60 chữ số', async () => {
    const { alice, bob } = await pair();
    await say(alice, bob, 'a');
    const mine = await alice.provider.safetyInfo(bob.ref);
    const theirs = await bob.provider.safetyInfo(alice.ref);
    expect(mine.current).toMatch(/^\d{60}$/);
    expect(theirs.current).toBe(mine.current);
  });

  // HỒI QUY cho lỗi của thư viện 0.0.16 (isTrustedIdentity không được chờ ở tin mở phiên đến).
  it('tin mở phiên mang identity mới bị chặn cho tới khi người dùng chấp nhận', async () => {
    const { dir, alice, bob } = await pair();
    await say(alice, bob, 'a');
    await say(bob, alice, 'b');
    const before = (await bob.store.get<ArrayBuffer>(`identity:${A}.1`))!;
    const reinstalled = await signalUser(dir, A); // cài lại (hoặc kẻ mạo danh)
    const m = await seal(reinstalled, bob, 'tôi là alice mới');
    await expect(open(bob, reinstalled, m)).rejects.toBeInstanceOf(IdentityChangedError);
    expect(await bob.store.get(`identity:${A}.1`)).toEqual(before);
    // Chưa chấp nhận thì cũng không gửi cho họ.
    await expect(seal(bob, reinstalled, 'không gửi')).rejects.toBeInstanceOf(IdentityChangedError);

    const info = await bob.provider.safetyInfo(reinstalled.ref);
    expect(info.pending).toMatch(/^\d{60}$/);
    expect(info.pending).not.toBe(info.current);
    await expect(bob.provider.acceptIdentity(reinstalled.ref, '0'.repeat(60))).rejects.toThrow();
    await bob.provider.acceptIdentity(reinstalled.ref, info.pending!);
    expect(await open(bob, reinstalled, m)).toBe('tôi là alice mới');
    await say(bob, reinstalled, 'đã tin cậy');
  });

  it('người gửi phát hiện người nhận cài lại TRƯỚC khi mã hóa vào phiên cũ', async () => {
    let now = 1_000_000;
    const { dir, alice, bob } = await pair(() => now);
    await say(alice, bob, 'a');
    await say(bob, alice, 'b');
    const claimsBefore = dir.claims;
    const reinstalled = await signalUser(dir, B);
    now += 61_000;
    await expect(seal(alice, bob, 'x')).rejects.toBeInstanceOf(IdentityChangedError);
    expect(dir.claims).toBe(claimsBefore); // hỏi identity không tiêu thụ prekey
    const info = await alice.provider.safetyInfo(bob.ref);
    await alice.provider.acceptIdentity(bob.ref, info.pending!);
    await say(alice, reinstalled, 'phiên mới');
  });
});

describe('Signal: công bố và bổ sung khóa', () => {
  it('bundle công bố không chứa khóa riêng', async () => {
    const { dir, alice } = await pair();
    const self = (await alice.store.get<{ identity: { privKey: ArrayBuffer } }>('self'))!;
    const priv = Buffer.from(self.identity.privKey).toString('base64');
    const pre = (await alice.store.get<{ privKey: ArrayBuffer }>('prekey:1'))!;
    const wire = JSON.stringify(dir.uploads);
    expect(wire).not.toContain(priv);
    expect(wire).not.toContain(Buffer.from(pre.privKey).toString('base64'));
  });

  it('lần đầu 100 prekey; đủ thì không đẩy lại; cạn thì bổ sung ID mới, không công bố lại khóa cũ', async () => {
    const { dir, alice } = await pair();
    expect(dir.prekeys.get(A)!.size).toBe(PREKEY_BATCH);
    const uploads = dir.uploads.length;
    expect(await alice.provider.publishKeys(dir.forUser(A))).toBe('ok');
    expect(dir.uploads).toHaveLength(uploads);
    for (let i = 0; i < 90; i++) dir.claim(A);
    await alice.provider.publishKeys(dir.forUser(A));
    expect(dir.prekeys.get(A)!.size).toBe(110);
    const ids = dir.uploads.flatMap((u) =>
      u.identityKey === dir.bundles.get(A)!.identityKey
        ? u.oneTimePreKeys!.map((k) => k.keyId)
        : [],
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('upload lỗi thì lần sau công bố lại', async () => {
    const dir = new FakeDirectory();
    const provider = new SignalCryptoProvider({
      fetchBundle: async () => dir.claim(B),
      openStore: async () =>
        new (await import('../../src/crypto/signalStore')).MemoryKeyValueStore(),
    });
    await provider.init({ userId: A, deviceId: 1 });
    const failing = {
      ...dir.forUser(A),
      putKeyBundle: async () => Promise.reject(new Error('mạng')),
    };
    await expect(provider.publishKeys(failing)).rejects.toThrow('mạng');
    await provider.publishKeys(dir.forUser(A));
    expect(dir.prekeys.get(A)!.size).toBe(PREKEY_BATCH);
  });

  it('thiết bị khác đã thay khóa: báo replaced, không giành lại', async () => {
    const { dir, alice } = await pair();
    const other = await signalUser(dir, A);
    const theirs = dir.bundles.get(A)!.identityKey;
    expect(await alice.provider.publishKeys(dir.forUser(A))).toBe('replaced');
    expect(dir.bundles.get(A)!.identityKey).toBe(theirs);
    expect(await other.provider.publishKeys(dir.forUser(A))).toBe('ok');
  });

  it('reclaim: người dùng chọn dùng tiếp ở máy này → đăng ký lại khóa, bản kia thành replaced', async () => {
    const { dir, alice } = await pair();
    const other = await signalUser(dir, A);
    const theirs = dir.bundles.get(A)!.identityKey;
    expect(await alice.provider.publishKeys(dir.forUser(A))).toBe('replaced');
    expect(await alice.provider.publishKeys(dir.forUser(A), { reclaim: true })).toBe('ok');
    expect(dir.bundles.get(A)!.identityKey).not.toBe(theirs);
    expect(dir.prekeys.get(A)!.size).toBe(PREKEY_BATCH);
    // Lần công bố định kỳ sau đó vẫn 'ok' (không tự nhả lại), còn bản kia giờ thấy 'replaced'.
    expect(await alice.provider.publishKeys(dir.forUser(A))).toBe('ok');
    expect(await other.provider.publishKeys(dir.forUser(A))).toBe('replaced');
  });

  it('reclaim xong: người mới lập phiên với máy này và máy này đọc được', async () => {
    const { dir, alice } = await pair();
    await signalUser(dir, A); // bản cài đặt khác giành khóa của A
    await alice.provider.publishKeys(dir.forUser(A), { reclaim: true });
    const carol = await signalUser(dir, 'cccccccc-0000-4000-8000-000000000003');
    await say(carol, alice, 'sau khi giành lại khóa');
  });

  it('server mất dữ liệu khóa: công bố lại và người khác lập được phiên', async () => {
    const { dir, alice, bob } = await pair();
    dir.bundles.delete(B);
    dir.prekeys.delete(B);
    await bob.provider.publishKeys(dir.forUser(B));
    await say(alice, bob, 'sau khi server mất khóa');
  });

  it('xoay signed prekey sau 7 ngày; tin gửi theo khóa cũ vẫn mở được', async () => {
    let now = 1_000_000;
    const { dir, alice, bob } = await pair(() => now);
    const old = await seal(alice, bob, 'gửi trước khi xoay'); // dùng signed prekey 1
    now += 8 * 24 * 3600 * 1000;
    await bob.provider.publishKeys(dir.forUser(B));
    expect(dir.bundles.get(B)!.signedPreKeyId).toBe(2);
    expect(dir.uploads.at(-1)!.oneTimePreKeys).toEqual([]);
    expect(await open(bob, alice, old)).toBe('gửi trước khi xoay');
  });
});
