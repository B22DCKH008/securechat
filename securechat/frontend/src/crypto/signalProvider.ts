/**
 * Signal Protocol (X3DH + Double Ratchet) bằng @privacyresearch/libsignal-protocol-typescript.
 * Không tự cài đặt thuật toán mật mã; file này chỉ quản lý khóa, phiên và trạng thái.
 *
 * VỀ THƯ VIỆN: bản cộng đồng (không phải libsignal chính thức), giấy phép GPL-3.0-only, phiên bản 0.0.16,
 * chưa thấy tài liệu kiểm toán. Lỗi đã biết ở 0.0.16:
 *  - `SessionBuilder.processV3` gọi `isTrustedIdentity` mà KHÔNG chờ kết quả, nên kiểm tra identity cho
 *    tin mở phiên ĐẾN bị vô hiệu. Ta chặn ở `saveIdentity` (được chờ), có test hồi quy. Đừng bỏ.
 *  - Khi nhận tin bất thường, thư viện có thể console.warn cả đối tượng session (gồm khóa phiên).
 *
 * Bất biến:
 *  1. Mỗi thao tác ghi vào vùng tạm rồi commit MỘT lần: phiên, prekey đã tiêu và plaintext vừa giải mã.
 *     Lỗi giữa chừng không để lại gì, nên tin giả không làm hỏng phiên.
 *  2. Ratchet không giải mã lại được. Plaintext được giữ (theo hash của ciphertext) cho tới khi
 *     `confirmDecrypted`, nên crash sau khi giải mã và trước khi lưu tin không làm mất tin.
 *  3. Mọi thao tác tuần tự, kể cả giữa các tab (Web Locks).
 *  4. Identity key được ghim khi gặp lần đầu (TOFU). Khóa khác => IdentityChangedError cho tới khi người
 *     dùng đối chiếu mã an toàn và chấp nhận.
 */
import {
  KeyHelper,
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
  type KeyPairType,
  type StorageType,
} from '@privacyresearch/libsignal-protocol-typescript';
import { base64ToBytes, bytesToBase64 } from '../lib/base64';
import { KeyedSerialQueue } from '../lib/serialQueue';
import type { PublicKeyBundle } from '../transport/types';
import { safetyNumber } from './safetyNumber';
import { openIndexedDbKeyStore, type KeyValueStore, type Writes } from './signalStore';
import {
  DecryptError,
  IdentityChangedError,
  type BundleFetcher,
  type CryptoProvider,
  type EncryptedMessage,
  type IdentityFetcher,
  type KeyDirectory,
  type PeerRef,
  type PublishResult,
  type SafetyInfo,
} from './types';

export const SIGNAL_SCHEME = 'signal-v1';
/** Tin mở phiên (chứa prekey) và tin thường, theo mã của thư viện. */
const PREKEY_MESSAGE = 3;
const WHISPER_MESSAGE = 1;

export const PREKEY_BATCH = 100; // backend nhận tối đa 100 mỗi lần
export const PREKEY_LOW_WATER = 20;
const SIGNED_PREKEY_ROTATE_MS = 7 * 24 * 3600 * 1000;
/** Giữ khóa cũ để giải mã tin mở phiên gửi trước khi xoay khóa. */
const SIGNED_PREKEY_KEEP_MS = 30 * 24 * 3600 * 1000;
const IDENTITY_CHECK_MS = 60_000;

export interface SignalDeps {
  fetchBundle: BundleFetcher;
  /** Có => phát hiện người nhận cài lại ứng dụng trước khi mã hóa bằng phiên cũ. */
  fetchIdentity?: IdentityFetcher;
  openStore?: (userId: string) => Promise<KeyValueStore>;
  now?: () => number;
}

interface SignedPreKeyInfo {
  id: number;
  createdAt: number;
}

interface SelfState {
  userId: string;
  deviceId: number;
  registrationId: number;
  identity: KeyPairType;
  nextPreKeyId: number;
  /** prekey đã tạo nhưng CHƯA công bố; mỗi prekey chỉ công bố một lần */
  unpublished: number[];
  signed: SignedPreKeyInfo[]; // mới nhất ở cuối
  /** server đã từng nhận bundle của bản cài đặt này */
  published: boolean;
  publishedSignedId: number;
}

const addressOf = (p: PeerRef) => `${p.userId}.${p.deviceId}`;
const buf = (b: Uint8Array): ArrayBuffer => new Uint8Array(b).buffer;
const toB64 = (b: ArrayBuffer) => bytesToBase64(new Uint8Array(b));
const fromB64 = (s: string) => buf(base64ToBytes(s));

function sameKey(a: ArrayBuffer, b: ArrayBuffer): boolean {
  return toB64(a) === toB64(b);
}

/**
 * StorageType của thư viện trên một vùng ghi tạm, gắn với đúng MỘT người nhận.
 * Thư viện gọi saveIdentity mà không phải lúc nào cũng chờ, nên mọi lời gọi được theo dõi.
 */
class StagedStorage implements StorageType {
  readonly writes: Writes = new Map();
  private readonly running: Promise<unknown>[] = [];
  /** khóa lạ mà thư viện định lưu */
  rejectedIdentity: ArrayBuffer | null = null;
  private failure: unknown;

  constructor(
    private readonly base: KeyValueStore,
    private readonly peer: PeerRef,
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    return this.writes.has(key) ? (this.writes.get(key) as T | undefined) : this.base.get<T>(key);
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.running.push(
      p.catch((e) => {
        this.failure ??= e;
      }),
    );
    return p;
  }

  /** Chờ mọi lời gọi (kể cả lời gọi thư viện không chờ) và ném lỗi đầu tiên nếu có. */
  async settle(): Promise<void> {
    await Promise.all(this.running);
    if (this.failure) throw this.failure;
  }

  private async self(): Promise<SelfState> {
    const s = await this.get<SelfState>('self');
    if (!s) throw new Error('chưa khởi tạo khóa');
    return s;
  }
  getIdentityKeyPair = async () => (await this.self()).identity;
  getLocalRegistrationId = async () => (await this.self()).registrationId;

  isTrustedIdentity = async (_name: string, key: ArrayBuffer): Promise<boolean> => {
    const pinned = await this.get<ArrayBuffer>(`identity:${addressOf(this.peer)}`);
    if (!pinned || sameKey(pinned, key)) return true;
    this.rejectedIdentity = key;
    return false;
  };

  saveIdentity = (_address: string, key: ArrayBuffer): Promise<boolean> =>
    this.track(
      (async () => {
        const id = `identity:${addressOf(this.peer)}`;
        const pinned = await this.get<ArrayBuffer>(id);
        if (pinned && !sameKey(pinned, key)) {
          this.rejectedIdentity = key.slice(0);
          throw new IdentityChangedError(this.peer);
        }
        this.writes.set(id, key.slice(0));
        return false;
      })(),
    );

  loadPreKey = (id: string | number) => this.get<KeyPairType>(`prekey:${id}`);
  storePreKey = async (id: number | string, pair: KeyPairType) => {
    this.writes.set(`prekey:${id}`, pair);
  };
  removePreKey = async (id: number | string) => {
    this.writes.set(`prekey:${id}`, undefined);
  };
  loadSignedPreKey = async (id: number | string) =>
    (await this.get<{ pair: KeyPairType }>(`signed:${id}`))?.pair;
  storeSignedPreKey = async () => {
    throw new Error('không dùng');
  };
  removeSignedPreKey = async (id: number | string) => {
    this.writes.set(`signed:${id}`, undefined);
  };
  loadSession = (address: string) => this.get<string>(`session:${address}`);
  storeSession = (address: string, record: string): Promise<void> =>
    this.track(
      (async () => {
        this.writes.set(`session:${address}`, record);
      })(),
    );
}

export class SignalCryptoProvider implements CryptoProvider {
  readonly kind = 'signal' as const;
  readonly isRealE2EE = true;

  private store: KeyValueStore | null = null;
  private selfRef: PeerRef | null = null;
  private readonly queue = new KeyedSerialQueue();
  private readonly checkedAt = new Map<string, number>();
  /** Mã an toàn theo cặp khóa: giao diện hỏi lại sau mỗi tin, chỉ tính một lần. */
  private readonly fingerprints = new Map<string, Promise<string>>();
  private readonly now: () => number;

  constructor(private readonly deps: SignalDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Tuần tự trong tab, và giữa các tab cùng origin khi trình duyệt có Web Locks. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    return this.queue.run('keys', () => {
      const locks = (globalThis.navigator as Navigator | undefined)?.locks;
      return locks
        ? (locks.request(`securechat-signal-${this.selfRef?.userId}`, job) as Promise<T>)
        : job();
    });
  }

  private db(): KeyValueStore {
    if (!this.store) throw new Error('chưa gọi init()');
    return this.store;
  }

  private async state(): Promise<SelfState> {
    const s = await this.db().get<SelfState>('self');
    if (!s) throw new Error('chưa khởi tạo khóa');
    return s;
  }

  // ---------------------------------------------------------------- khóa của mình
  async init(self: PeerRef): Promise<PublicKeyBundle> {
    if (!globalThis.crypto?.subtle)
      throw new Error('Mã hóa đầu-cuối cần HTTPS hoặc localhost (WebCrypto không khả dụng)');
    this.selfRef = { ...self };
    this.store = await (this.deps.openStore ?? openIndexedDbKeyStore)(self.userId);
    return this.exclusive(async () => {
      const writes: Writes = new Map();
      let state = await this.db().get<SelfState>('self');
      if (!state) {
        state = {
          userId: self.userId,
          deviceId: self.deviceId,
          registrationId: KeyHelper.generateRegistrationId(),
          identity: await KeyHelper.generateIdentityKeyPair(),
          nextPreKeyId: 1, // 0 bị thư viện coi là "không có prekey"
          unpublished: [],
          signed: [],
          published: false,
          publishedSignedId: 0,
        };
        await this.addPreKeys(state, PREKEY_BATCH, writes);
      }
      await this.rotateSignedPreKey(state, writes);
      writes.set('self', state);
      await this.db().commit(writes);
      return this.bundle(state);
    });
  }

  private async addPreKeys(state: SelfState, count: number, writes: Writes) {
    for (let i = 0; i < count; i++) {
      const k = await KeyHelper.generatePreKey(state.nextPreKeyId++);
      writes.set(`prekey:${k.keyId}`, k.keyPair);
      state.unpublished.push(k.keyId);
    }
  }

  private async rotateSignedPreKey(state: SelfState, writes: Writes) {
    const newest = state.signed.at(-1);
    if (newest && this.now() - newest.createdAt < SIGNED_PREKEY_ROTATE_MS) return;
    const id = (newest?.id ?? 0) + 1;
    const k = await KeyHelper.generateSignedPreKey(state.identity, id);
    writes.set(`signed:${id}`, { pair: k.keyPair, signature: k.signature });
    state.signed.push({ id, createdAt: this.now() });
    // Xóa khóa đã bị thay thế đủ lâu (tính từ lúc khóa kế tiếp ra đời).
    while (
      state.signed.length > 1 &&
      this.now() - state.signed[1]!.createdAt > SIGNED_PREKEY_KEEP_MS
    )
      writes.set(`signed:${state.signed.shift()!.id}`, undefined);
  }

  /** Bundle công khai gồm đúng các prekey chưa công bố (tối đa một lô). */
  private async bundle(state: SelfState): Promise<PublicKeyBundle> {
    const signed = state.signed.at(-1)!;
    const stored = await this.db().get<{ pair: KeyPairType; signature: ArrayBuffer }>(
      `signed:${signed.id}`,
    );
    const oneTimePreKeys = [];
    for (const keyId of state.unpublished.slice(0, PREKEY_BATCH)) {
      const pair = await this.db().get<KeyPairType>(`prekey:${keyId}`);
      if (pair) oneTimePreKeys.push({ keyId, publicKey: toB64(pair.pubKey) });
    }
    return {
      deviceId: state.deviceId,
      registrationId: state.registrationId,
      identityKey: toB64(state.identity.pubKey),
      signedPreKeyId: signed.id,
      signedPreKey: toB64(stored!.pair.pubKey),
      signedPreKeySignature: toB64(stored!.signature),
      oneTimePreKeys,
    };
  }

  publishKeys(directory: KeyDirectory, opts: { reclaim?: boolean } = {}): Promise<PublishResult> {
    return this.queue.run('publish', async () => {
      const status = await directory.getKeyStatus();
      const upload = await this.exclusive(async () => {
        const state = await this.state();
        const mine = toB64(state.identity.pubKey);
        const ours = status.identityKey === mine;
        // Bản cài đặt khác đã thay khóa: không tự giành lại (tránh hai nơi ghi đè nhau mãi), trừ khi
        // người dùng bấm "Dùng tài khoản trên máy này" (reclaim).
        if (status.identityKey && !ours && state.published && !opts.reclaim)
          return 'replaced' as const;
        const writes: Writes = new Map();
        await this.rotateSignedPreKey(state, writes);
        const low = !ours || status.oneTimePreKeys < PREKEY_LOW_WATER;
        if (low && state.unpublished.length < PREKEY_BATCH - PREKEY_LOW_WATER)
          await this.addPreKeys(state, PREKEY_BATCH - state.unpublished.length, writes);
        writes.set('self', state);
        await this.db().commit(writes);
        const needed = low || state.publishedSignedId !== state.signed.at(-1)!.id;
        if (!needed) return null;
        const bundle = await this.bundle(state);
        // Còn đủ prekey trên server (chỉ xoay signed prekey): không đẩy thêm.
        if (!low) bundle.oneTimePreKeys = [];
        return bundle;
      });
      if (upload === 'replaced') return 'replaced';
      if (!upload) return 'ok';
      await directory.putKeyBundle(upload); // ngoài khóa: mạng chậm không chặn gửi/nhận
      await this.exclusive(async () => {
        const state = await this.state();
        const sent = new Set(upload.oneTimePreKeys?.map((k) => k.keyId));
        state.unpublished = state.unpublished.filter((id) => !sent.has(id));
        state.published = true;
        state.publishedSignedId = upload.signedPreKeyId;
        await this.db().commit(new Map([['self', state]]));
      });
      return 'ok';
    });
  }

  // ---------------------------------------------------------------- mã hóa / giải mã
  recheckIdentities(): void {
    this.checkedAt.clear();
  }

  private async rememberPending(peer: PeerRef, key: ArrayBuffer) {
    await this.db().commit(new Map([[`pending:${addressOf(peer)}`, key.slice(0)]]));
  }

  private async checkPeerIdentity(peer: PeerRef) {
    const address = addressOf(peer);
    if (!this.deps.fetchIdentity) return;
    if (this.now() - (this.checkedAt.get(address) ?? -Infinity) < IDENTITY_CHECK_MS) return;
    // Chưa ghim gì thì bundle sắp lấy sẽ là lần gặp đầu tiên.
    if (!(await this.db().get<ArrayBuffer>(`identity:${address}`))) return;
    let remote: ArrayBuffer;
    try {
      remote = fromB64(await this.deps.fetchIdentity(peer));
    } catch {
      return; // không hỏi được: dùng phiên hiện có, lần sau hỏi lại
    }
    await this.exclusive(async () => {
      const pinned = await this.db().get<ArrayBuffer>(`identity:${address}`);
      if (pinned && !sameKey(pinned, remote)) await this.rememberPending(peer, remote);
    });
    this.checkedAt.set(address, this.now());
  }

  async encrypt(peer: PeerRef, plaintext: string): Promise<EncryptedMessage> {
    await this.checkPeerIdentity(peer);
    return this.exclusive(async () => {
      const address = addressOf(peer);
      // Đã biết khóa đổi mà chưa được chấp nhận: không gửi tiếp vào phiên cũ.
      if (await this.db().get(`pending:${address}`)) throw new IdentityChangedError(peer);
      const staged = new StagedStorage(this.db(), peer);
      const remote = new SignalProtocolAddress(peer.userId, peer.deviceId);
      const cipher = new SessionCipher(staged, remote);
      try {
        if (!(await cipher.hasOpenSession())) {
          const b = await this.deps.fetchBundle(peer);
          const identityKey = fromB64(b.identityKey);
          if (!(await staged.isTrustedIdentity(peer.userId, identityKey)))
            throw new IdentityChangedError(peer);
          // processPreKey xác minh chữ ký của signed prekey và ném lỗi nếu sai.
          await new SessionBuilder(staged, remote).processPreKey({
            registrationId: b.registrationId,
            identityKey,
            signedPreKey: {
              keyId: b.signedPreKeyId,
              publicKey: fromB64(b.signedPreKey),
              signature: fromB64(b.signedPreKeySignature),
            },
            preKey:
              b.oneTimePreKey && b.oneTimePreKeyId !== undefined
                ? { keyId: b.oneTimePreKeyId, publicKey: fromB64(b.oneTimePreKey) }
                : undefined,
          });
          this.checkedAt.set(address, this.now());
        }
        const out = await cipher.encrypt(buf(new TextEncoder().encode(plaintext)));
        await staged.settle();
        await this.db().commit(staged.writes);
        // body là chuỗi nhị phân: mỗi ký tự là một byte.
        const bytes = Uint8Array.from(out.body!, (c) => c.charCodeAt(0));
        return {
          ciphertext: bytes,
          protocolMeta: { scheme: SIGNAL_SCHEME, type: out.type, deviceId: this.selfRef!.deviceId },
        };
      } catch (e) {
        if (staged.rejectedIdentity) {
          await this.rememberPending(peer, staged.rejectedIdentity);
          throw new IdentityChangedError(peer);
        }
        throw e;
      }
    });
  }

  private async plaintextKey(peer: PeerRef, ciphertext: Uint8Array): Promise<string> {
    const prefix = new TextEncoder().encode(`${addressOf(peer)}\0`);
    const input = new Uint8Array(prefix.length + ciphertext.length);
    input.set(prefix);
    input.set(ciphertext, prefix.length);
    return `plain:${toB64(await globalThis.crypto.subtle.digest('SHA-256', input))}`;
  }

  async decrypt(
    peer: PeerRef,
    ciphertext: Uint8Array,
    protocolMeta: Record<string, unknown>,
  ): Promise<string> {
    const type = protocolMeta?.type;
    // Không chấp nhận scheme khác: tránh bị hạ cấp xuống tin không mã hóa.
    if (
      protocolMeta?.scheme !== SIGNAL_SCHEME ||
      (type !== PREKEY_MESSAGE && type !== WHISPER_MESSAGE)
    )
      throw new DecryptError('tin không được mã hóa bằng Signal');
    return this.exclusive(async () => {
      const cacheKey = await this.plaintextKey(peer, ciphertext);
      const cached = await this.db().get<string>(cacheKey);
      if (cached !== undefined) return cached;
      const staged = new StagedStorage(this.db(), peer);
      const cipher = new SessionCipher(
        staged,
        new SignalProtocolAddress(peer.userId, peer.deviceId),
      );
      let text: string;
      try {
        const data = buf(ciphertext);
        const plain =
          type === PREKEY_MESSAGE
            ? await cipher.decryptPreKeyWhisperMessage(data)
            : await cipher.decryptWhisperMessage(data);
        await staged.settle();
        text = new TextDecoder('utf-8', { fatal: true }).decode(plain);
      } catch (e) {
        if (staged.rejectedIdentity) {
          await this.rememberPending(peer, staged.rejectedIdentity);
          throw new IdentityChangedError(peer);
        }
        throw new DecryptError(`không giải mã được: ${e instanceof Error ? e.message : String(e)}`);
      }
      staged.writes.set(cacheKey, text);
      await this.db().commit(staged.writes); // phiên + prekey + plaintext, cùng lúc
      return text;
    });
  }

  confirmDecrypted(peer: PeerRef, ciphertext: Uint8Array): Promise<void> {
    return this.exclusive(async () => {
      await this.db().commit(new Map([[await this.plaintextKey(peer, ciphertext), undefined]]));
    });
  }

  // ---------------------------------------------------------------- mã an toàn
  private async fingerprint(peer: PeerRef, remote: ArrayBuffer): Promise<string> {
    const state = await this.state();
    const id = `${toB64(state.identity.pubKey)}|${peer.userId}|${toB64(remote)}`;
    let result = this.fingerprints.get(id);
    if (!result) {
      result = safetyNumber(state.userId, state.identity.pubKey, peer.userId, remote);
      this.fingerprints.set(id, result);
      result.catch(() => this.fingerprints.delete(id));
    }
    return result;
  }

  async safetyInfo(peer: PeerRef): Promise<SafetyInfo> {
    const pinned = await this.db().get<ArrayBuffer>(`identity:${addressOf(peer)}`);
    const pending = await this.db().get<ArrayBuffer>(`pending:${addressOf(peer)}`);
    return {
      current: pinned ? await this.fingerprint(peer, pinned) : null,
      pending: pending ? await this.fingerprint(peer, pending) : null,
    };
  }

  acceptIdentity(peer: PeerRef, expected: string): Promise<void> {
    return this.exclusive(async () => {
      const address = addressOf(peer);
      const pending = await this.db().get<ArrayBuffer>(`pending:${address}`);
      if (!pending || (await this.fingerprint(peer, pending)) !== expected)
        throw new Error('Mã an toàn vừa thay đổi lần nữa, hãy đối chiếu lại');
      await this.db().commit(
        new Map<string, unknown>([
          [`identity:${address}`, pending],
          [`pending:${address}`, undefined],
          [`session:${address}`, undefined], // phiên cũ gắn với khóa cũ
        ]),
      );
      this.checkedAt.set(address, this.now());
    });
  }

  async wipe(): Promise<void> {
    if (!this.store) return;
    await this.exclusive(() => this.db().clear());
    this.checkedAt.clear();
  }
}
