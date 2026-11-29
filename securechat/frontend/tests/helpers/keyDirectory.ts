/** Thư mục khóa trong RAM, cùng ngữ nghĩa với backend (prekey dùng một lần, đổi identity thì xóa). */
import { SignalCryptoProvider, type SignalDeps } from '../../src/crypto/signalProvider';
import { MemoryKeyValueStore, type KeyValueStore, type Writes } from '../../src/crypto/signalStore';
import type { ClaimedBundle, PublicKeyBundle } from '../../src/transport/types';

export class FakeDirectory {
  bundles = new Map<string, PublicKeyBundle>();
  prekeys = new Map<string, Map<number, string>>();
  uploads: PublicKeyBundle[] = [];
  claims = 0;

  put(userId: string, b: PublicKeyBundle) {
    this.uploads.push(structuredClone(b));
    if (this.bundles.get(userId)?.identityKey !== b.identityKey)
      this.prekeys.set(userId, new Map());
    this.bundles.set(userId, { ...b, oneTimePreKeys: [] });
    for (const k of b.oneTimePreKeys ?? []) {
      const m = this.prekeys.get(userId)!;
      if (!m.has(k.keyId)) m.set(k.keyId, k.publicKey);
    }
  }
  claim(userId: string): ClaimedBundle {
    const b = this.bundles.get(userId);
    if (!b) throw new Error('not_found');
    this.claims++;
    const { oneTimePreKeys: _, ...rest } = structuredClone(b);
    const first = [...(this.prekeys.get(userId) ?? [])].sort((a, z) => a[0] - z[0])[0];
    if (!first) return rest;
    this.prekeys.get(userId)!.delete(first[0]);
    return { ...rest, oneTimePreKeyId: first[0], oneTimePreKey: first[1] };
  }
  forUser(userId: string) {
    return {
      putKeyBundle: async (b: PublicKeyBundle) => this.put(userId, b),
      getKeyStatus: async () => ({
        deviceId: 1,
        identityKey: this.bundles.get(userId)?.identityKey ?? null,
        oneTimePreKeys: this.prekeys.get(userId)?.size ?? 0,
      }),
    };
  }
}

/** Kho có thể giả lập crash/hỏng đĩa ở lần commit kế tiếp. */
export class FlakyStore implements KeyValueStore {
  readonly inner = new MemoryKeyValueStore();
  failNext = false;
  get<T>(k: string) {
    return this.inner.get<T>(k);
  }
  async commit(w: Writes) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('đĩa đầy');
    }
    await this.inner.commit(w);
  }
  clear() {
    return this.inner.clear();
  }
}

export async function signalUser(
  dir: FakeDirectory,
  userId: string,
  over: Partial<SignalDeps> & { store?: KeyValueStore } = {},
) {
  const store = over.store ?? new FlakyStore();
  const provider = new SignalCryptoProvider({
    fetchBundle: async (p) => dir.claim(p.userId),
    fetchIdentity: async (p) => dir.bundles.get(p.userId)!.identityKey,
    openStore: async () => store,
    ...over,
  });
  await provider.init({ userId, deviceId: 1 });
  await provider.publishKeys(dir.forUser(userId));
  return { provider, store: store as FlakyStore, ref: { userId, deviceId: 1 } };
}
