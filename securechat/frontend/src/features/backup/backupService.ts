/**
 * Sao lưu tự động (mã hóa đầu-cuối) khóa Signal + lịch sử chat + tên gợi nhớ lên server, và khôi phục khi
 * mở ở trình duyệt/địa chỉ mới hoặc sau khi dữ liệu trình duyệt bị xóa.
 *
 * Vì sao cần: Signal dùng ratchet, mỗi tin chỉ mở được bằng đúng bộ khóa của thiết bị đã nhận nó. Mất
 * IndexedDB (đổi cổng localhost:5173 ↔ 5174, đổi trình duyệt, xóa dữ liệu, đăng xuất xóa dữ liệu) là mất
 * khả năng đọc lịch sử và người kia thấy "mã an toàn đã thay đổi". Bản sao lưu giữ nguyên bộ khóa.
 *
 * Khóa AES sinh từ cụm mật khẩu (PBKDF2) và được giữ dạng KHÔNG XUẤT RA ĐƯỢC trong IndexedDB riêng của
 * trình duyệt này để sao lưu tự động mà không hỏi lại mật khẩu. Server không bao giờ thấy cụm mật khẩu.
 */
import { openDB, type IDBPDatabase } from 'idb';
import { openIndexedDbKeyStore, type KeyValueStore } from '../../crypto/signalStore';
import { ApiError, type ApiClient } from '../../transport/rest';
import type { ChatDump, ChatStorage } from '../../storage/types';
import { readNicknames, writeNicknames } from '../contacts/nicknames';
import {
  BackupError,
  PBKDF2_ITERATIONS,
  deriveBackupKey,
  newSalt,
  openBackup,
  readHeader,
  sealBackup,
} from './backupCrypto';
import { base64ToBytes } from '../../lib/base64';

export type BackupApi = Pick<ApiClient, 'getBackup' | 'putBackup' | 'deleteBackup'>;

interface LocalConfig {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
  version: number;
  lastAt?: string;
  /** Id của bản cài đặt này (chung cho mọi tab cùng trình duyệt/địa chỉ); ghi vào header bản sao lưu. */
  installId?: string;
}

/**
 * Server đang giữ bản sao lưu MỚI HƠN do trình duyệt/máy khác ghi. Máy này tạm dừng tự sao lưu để không
 * đè mất bản đó (có thể chứa bộ khóa khác) cho đến khi người dùng chọn.
 */
export interface BackupConflict {
  remoteVersion: number;
  /** Thời điểm ghi bản trên server (version = Date.now() của máy đã ghi), nếu đọc được. */
  remoteAt?: string;
}

interface Snapshot {
  v: 1;
  userId: string;
  at: string;
  signal: [string, unknown][];
  chat: ChatDump;
  nicknames: Record<string, string>;
}

export interface BackupStatus {
  enabled: boolean;
  busy: boolean;
  lastAt?: string;
  error?: string;
  /** Có: đang tạm dừng tự sao lưu, chờ người dùng chọn (`resolveConflict`). */
  conflict?: BackupConflict;
}

const DEBOUNCE_MS = 3000;

function newInstallId(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(12)));
}
function base64Url(b: Uint8Array): string {
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
/** version do máy ghi đặt = Date.now() lúc đó; số nhỏ (bản rất cũ) thì không đoán được giờ. */
function versionTime(version: number): string | undefined {
  return version > 1_000_000_000_000 ? new Date(version).toISOString() : undefined;
}

async function configDb(userId: string): Promise<IDBPDatabase> {
  return openDB(`securechat-backup-${userId}`, 1, {
    upgrade(d) {
      d.createObjectStore('kv');
    },
  });
}
async function readConfig(userId: string): Promise<LocalConfig | undefined> {
  const db = await configDb(userId);
  try {
    return (await db.get('kv', 'config')) as LocalConfig | undefined;
  } finally {
    db.close();
  }
}
async function writeConfig(userId: string, c: LocalConfig | undefined): Promise<void> {
  const db = await configDb(userId);
  try {
    if (c) await db.put('kv', c, 'config');
    else await db.delete('kv', 'config');
  } finally {
    db.close();
  }
}

/** Trình duyệt này đã có khóa Signal của tài khoản chưa (chưa => có thể cần khôi phục). */
export async function hasLocalKeys(userId: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return true; // không lưu được gì: không có gì để khôi phục vào
  const store = await openIndexedDbKeyStore(userId);
  return (await store.get('self')) !== undefined;
}

/**
 * Giải mã bản sao lưu và ghi đè khóa Signal, lịch sử, tên gợi nhớ trên trình duyệt này. Gọi TRƯỚC khi
 * mô-đun mã hóa khởi tạo khóa. Sai mật khẩu => BackupError, không ghi gì.
 */
export async function restoreBackup(opts: {
  userId: string;
  passphrase: string;
  remote: { version: number; data: Uint8Array };
  chatStorage: ChatStorage;
  keyStore?: KeyValueStore;
}): Promise<void> {
  const { header } = readHeader(opts.remote.data);
  if (header.userId !== opts.userId) throw new BackupError('Bản sao lưu này thuộc tài khoản khác');
  const salt = base64ToBytes(header.kdf.salt);
  const key = await deriveBackupKey(opts.passphrase, salt, header.kdf.iterations);
  const snap = (await openBackup(opts.remote.data, key)) as Snapshot;
  if (snap?.v !== 1 || snap.userId !== opts.userId || !Array.isArray(snap.signal))
    throw new BackupError('Nội dung bản sao lưu không hợp lệ');
  const keyStore = opts.keyStore ?? (await openIndexedDbKeyStore(opts.userId));
  if (!keyStore.replaceAll || !opts.chatStorage.importAll)
    throw new BackupError('Trình duyệt này không hỗ trợ khôi phục');
  await keyStore.replaceAll(snap.signal);
  await opts.chatStorage.importAll(snap.chat);
  writeNicknames(opts.userId, snap.nicknames ?? {});
  // Tiếp tục sao lưu tự động bằng chính khóa này. Trình duyệt này là một bản cài đặt mới.
  await writeConfig(opts.userId, {
    key,
    salt,
    iterations: header.kdf.iterations,
    version: opts.remote.version,
    lastAt: snap.at,
    installId: newInstallId(),
  });
}

export class BackupService {
  private config: LocalConfig | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private dirty = false;
  /** Lần tải lên kế tiếp được phép đè bản mới hơn trên server (người dùng đã chọn/đã bật lại). */
  private overwrite = false;
  private stopped = false;
  private state: BackupStatus = { enabled: false, busy: false };
  private readonly listeners = new Set<(s: BackupStatus) => void>();

  constructor(
    private readonly d: {
      userId: string;
      api: BackupApi;
      chatStorage: ChatStorage;
      keyStore?: () => Promise<KeyValueStore>;
    },
  ) {}

  async start(): Promise<void> {
    this.config = await readConfig(this.d.userId).catch(() => undefined);
    if (this.config && !this.config.installId) {
      // Cấu hình tạo trước khi có installId: gán một id cho bản cài đặt này.
      this.config.installId = newInstallId();
      await writeConfig(this.d.userId, this.config).catch(() => undefined);
    }
    this.set({ enabled: !!this.config, lastAt: this.config?.lastAt });
    // Bắt kịp những gì thay đổi khi tab đóng.
    if (this.config) this.schedule();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  status(): BackupStatus {
    return this.state;
  }
  onStatus(fn: (s: BackupStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<BackupStatus>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  /** Bật sao lưu bằng cụm mật khẩu mới; thay bản sao lưu cũ trên server (nếu có). */
  async enable(passphrase: string): Promise<void> {
    const salt = newSalt();
    const key = await deriveBackupKey(passphrase, salt, PBKDF2_ITERATIONS);
    this.config = {
      key,
      salt,
      iterations: PBKDF2_ITERATIONS,
      version: 0,
      installId: this.config?.installId ?? newInstallId(),
    };
    await writeConfig(this.d.userId, this.config);
    this.set({ enabled: true, error: undefined, conflict: undefined });
    // Bật sao lưu = chủ động thay bản cũ trên server (đã nói rõ trong hộp thoại).
    this.overwrite = true;
    await this.backupNow();
  }

  /** Tắt sao lưu: xóa bản trên server và khóa trên máy này (khóa Signal, lịch sử vẫn giữ). */
  async disable(): Promise<void> {
    await this.d.api.deleteBackup();
    this.config = undefined;
    await writeConfig(this.d.userId, undefined);
    this.set({ enabled: false, lastAt: undefined, error: undefined, conflict: undefined });
  }

  /**
   * Người dùng chọn khi có xung đột:
   * - 'overwrite': ghi bản của máy này đè lên bản mới hơn trên server;
   * - 'stopHere': tắt sao lưu trên máy này, GIỮ NGUYÊN bản trên server (máy kia tiếp tục sao lưu).
   */
  async resolveConflict(choice: 'overwrite' | 'stopHere'): Promise<void> {
    if (!this.state.conflict) return;
    if (choice === 'stopHere') {
      this.config = undefined;
      await writeConfig(this.d.userId, undefined);
      this.set({ enabled: false, lastAt: undefined, error: undefined, conflict: undefined });
      return;
    }
    this.set({ conflict: undefined, error: undefined });
    this.overwrite = true;
    await this.backupNow();
  }

  /** Gọi sau mỗi thay đổi dữ liệu; gộp nhiều thay đổi liên tiếp thành một lần tải lên. */
  schedule(): void {
    // Đang có xung đột: không tự ghi nữa cho đến khi người dùng chọn.
    if (!this.config || this.stopped || this.state.conflict) return;
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.backupNow().catch(() => undefined), DEBOUNCE_MS);
  }

  async backupNow(): Promise<void> {
    if (!this.config) throw new BackupError('Chưa bật sao lưu');
    if (this.running) {
      this.dirty = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.dirty = false;
          await this.uploadOnce();
        } while (this.dirty && !this.stopped && !this.state.conflict);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async snapshot(): Promise<Snapshot> {
    const keyStore = await (this.d.keyStore?.() ?? openIndexedDbKeyStore(this.d.userId));
    if (!keyStore.entries || !this.d.chatStorage.exportAll)
      throw new BackupError('Không đọc được dữ liệu để sao lưu');
    return {
      v: 1,
      userId: this.d.userId,
      at: new Date().toISOString(),
      signal: await keyStore.entries(),
      chat: await this.d.chatStorage.exportAll(),
      nicknames: readNicknames(this.d.userId),
    };
  }

  private async uploadOnce(): Promise<void> {
    const cfg = this.config;
    if (!cfg) return;
    this.set({ busy: true });
    try {
      const snap = await this.snapshot();
      const blob = await sealBackup(snap, cfg.key, {
        userId: this.d.userId,
        salt: cfg.salt,
        iterations: cfg.iterations,
        writer: cfg.installId,
      });
      let version = Math.max(Date.now(), cfg.version + 1);
      try {
        await this.d.api.putBackup(version, blob);
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'backup_stale')) throw e;
        // Server có bản mới hơn. Chỉ ghi đè khi bản đó do chính bản cài đặt này ghi (tab khác cùng
        // trình duyệt, chung IndexedDB nên chung dữ liệu) hoặc người dùng đã chọn ghi đè. Bản của
        // trình duyệt/máy khác có thể chứa bộ khóa khác: dừng lại và hỏi, không tự đè.
        const remote = await this.d.api.getBackup();
        const remoteVersion = remote?.version ?? 0;
        let writer: string | undefined;
        try {
          writer = remote ? readHeader(remote.data).header.writer : undefined;
        } catch {
          writer = undefined; // không đọc được header: coi như của nơi khác
        }
        // Đọc lại id đã lưu: hai tab mở cùng lúc lúc mới nâng cấp có thể đã gán hai id khác nhau.
        const stored = (await readConfig(this.d.userId).catch(() => undefined))?.installId;
        const mine =
          remote !== null &&
          writer !== undefined &&
          (writer === cfg.installId || writer === stored);
        if (remote !== null && !mine && !this.overwrite) {
          this.set({
            busy: false,
            conflict: { remoteVersion, remoteAt: versionTime(remoteVersion) },
          });
          return;
        }
        version = Math.max(Date.now(), remoteVersion + 1);
        await this.d.api.putBackup(version, blob);
      }
      this.overwrite = false;
      cfg.version = version;
      cfg.lastAt = snap.at;
      await writeConfig(this.d.userId, cfg);
      this.set({ busy: false, lastAt: snap.at, error: undefined });
    } catch (e) {
      this.set({ busy: false, error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
  }

  /** Xóa khóa sao lưu trên máy này (đăng xuất xóa dữ liệu). Bản trên server giữ nguyên để khôi phục. */
  async forgetLocal(): Promise<void> {
    this.stop();
    await writeConfig(this.d.userId, undefined).catch(() => undefined);
  }
}
