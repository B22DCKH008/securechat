/**
 * Kho khóa của Signal: key-value với commit NGUYÊN TỬ nhiều khóa.
 *
 * Bảo mật: khóa riêng nằm trong IndexedDB không mã hóa. Script cùng origin (XSS) hoặc người truy cập
 * được máy sẽ đọc được. Đây là giới hạn của bản web, cần nêu trong threat model.
 */
import { openDB } from 'idb';

/** `undefined` trong Map nghĩa là xóa khóa đó. */
export type Writes = Map<string, unknown>;

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  /** Hoặc ghi tất cả, hoặc không ghi gì. */
  commit(writes: Writes): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryKeyValueStore implements KeyValueStore {
  private readonly data = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    const v = this.data.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async commit(writes: Writes) {
    const copies = [...writes].map(([k, v]) => [k, structuredClone(v)] as const);
    for (const [k, v] of copies) {
      if (v === undefined) this.data.delete(k);
      else this.data.set(k, v);
    }
  }
  async clear() {
    this.data.clear();
  }
}

const STORE = 'kv';

export async function openIndexedDbKeyStore(userId: string): Promise<KeyValueStore> {
  const db = await openDB(`securechat-signal-${userId}`, 1, {
    upgrade(d) {
      d.createObjectStore(STORE);
    },
  });
  return {
    get: <T>(key: string) => db.get(STORE, key) as Promise<T | undefined>,
    async commit(writes) {
      const tx = db.transaction(STORE, 'readwrite');
      const ops: Promise<unknown>[] = [];
      for (const [k, v] of writes)
        ops.push(v === undefined ? tx.store.delete(k) : tx.store.put(v, k));
      await Promise.all([...ops, tx.done]);
    },
    async clear() {
      await db.clear(STORE);
    },
  };
}
