import { describe, expect, it } from 'vitest';
import { MemoryKeyValueStore } from '../../src/crypto/signalStore';
import {
  BackupError,
  MAX_KDF_ITERATIONS,
  MIN_KDF_ITERATIONS,
  PBKDF2_ITERATIONS,
  newSalt,
  readHeader,
  sealBackup,
} from '../../src/features/backup/backupCrypto';
import { BackupService, type BackupApi } from '../../src/features/backup/backupService';
import type { ChatStorage } from '../../src/storage/types';
import { ApiError } from '../../src/transport/rest';

/** Server giả: giữ một bản, từ chối version không lớn hơn bản đang giữ (409 backup_stale) như backend. */
class FakeServer implements BackupApi {
  version = 0;
  data: Uint8Array | null = null;
  puts = 0;
  async getBackup() {
    return this.data ? { version: this.version, data: this.data } : null;
  }
  async putBackup(version: number, data: Uint8Array) {
    if (this.data && version <= this.version) throw new ApiError(409, 'stale', 'backup_stale');
    this.version = version;
    this.data = data;
    this.puts++;
  }
  async deleteBackup() {
    this.data = null;
    this.version = 0;
  }
  writer(): string | undefined {
    return this.data ? readHeader(this.data).header.writer : undefined;
  }
}

let n = 0;
function service(server: FakeServer, userId = `u-backup-${++n}`) {
  const keys = new MemoryKeyValueStore();
  const chat = {
    exportAll: async () => ({ messages: [], cursors: [], conversations: [] }),
  } as unknown as ChatStorage;
  return {
    userId,
    svc: new BackupService({ userId, api: server, chatStorage: chat, keyStore: async () => keys }),
  };
}

/** Bản sao lưu do một trình duyệt/máy KHÁC ghi (khóa khác, writer khác hoặc không có). */
async function foreignBlob(userId: string, writer?: string) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  return sealBackup({ other: true }, key, {
    userId,
    salt: newSalt(),
    iterations: PBKDF2_ITERATIONS,
    writer,
  });
}

describe('sao lưu: gặp 409 thì không tự đè bản của máy khác', () => {
  it('tab khác của CHÍNH trình duyệt này ghi bản mới hơn: ghi đè bình thường, không báo xung đột', async () => {
    const server = new FakeServer();
    const a = service(server);
    await a.svc.start();
    await a.svc.enable('mat-khau-dai');
    const mine = server.writer();
    expect(mine).toBeTruthy();

    // Tab thứ hai (cùng userId => cùng IndexedDB => cùng installId) vừa ghi bản "mới hơn".
    const tab2 = new BackupService({
      userId: a.userId,
      api: server,
      chatStorage: {
        exportAll: async () => ({ messages: [], cursors: [], conversations: [] }),
      } as never,
      keyStore: async () => new MemoryKeyValueStore(),
    });
    await tab2.start();
    server.version = Date.now() + 60_000;

    await a.svc.backupNow();
    expect(a.svc.status().conflict).toBeUndefined();
    expect(server.version).toBeGreaterThan(Date.now() + 59_000);
    expect(server.writer()).toBe(mine);
  });

  it('trình duyệt/máy khác ghi bản mới hơn: tạm dừng, giữ nguyên bản đó, chờ người dùng chọn', async () => {
    const server = new FakeServer();
    const a = service(server);
    await a.svc.start();
    await a.svc.enable('mat-khau-dai');

    const theirs = await foreignBlob(a.userId, 'may-khac');
    server.data = theirs;
    server.version = Date.now() + 60_000;
    const putsBefore = server.puts;

    await a.svc.backupNow();
    const st = a.svc.status();
    expect(st.conflict?.remoteVersion).toBe(server.version);
    expect(st.conflict?.remoteAt).toBeTruthy();
    expect(server.data).toBe(theirs); // không bị đè
    expect(server.puts).toBe(putsBefore);

    a.svc.schedule(); // đang xung đột: không hẹn giờ ghi
    await a.svc.backupNow();
    expect(server.data).toBe(theirs);

    // Người dùng chọn ghi đè.
    await a.svc.resolveConflict('overwrite');
    expect(a.svc.status().conflict).toBeUndefined();
    expect(server.data).not.toBe(theirs);
    expect(server.writer()).not.toBe('may-khac');
    a.svc.stop();
  });

  it('"Tắt sao lưu trên máy này": giữ bản trên server, máy này thôi sao lưu', async () => {
    const server = new FakeServer();
    const a = service(server);
    await a.svc.start();
    await a.svc.enable('mat-khau-dai');
    const theirs = await foreignBlob(a.userId, 'may-khac');
    server.data = theirs;
    server.version = Date.now() + 60_000;

    await a.svc.backupNow();
    await a.svc.resolveConflict('stopHere');
    expect(a.svc.status()).toMatchObject({ enabled: false, conflict: undefined });
    expect(server.data).toBe(theirs);
    await expect(a.svc.backupNow()).rejects.toBeInstanceOf(BackupError);
  });

  it('bản cũ không có writer (ghi trước bản sửa này): coi như của nơi khác, hỏi trước khi đè', async () => {
    const server = new FakeServer();
    const a = service(server);
    await a.svc.start();
    await a.svc.enable('mat-khau-dai');
    server.data = await foreignBlob(a.userId);
    server.version = Date.now() + 60_000;

    await a.svc.backupNow();
    expect(a.svc.status().conflict).toBeDefined();
    a.svc.stop();
  });
});

describe('sao lưu: số vòng PBKDF2 trong header', () => {
  async function blobWith(iterations: number) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
    ]);
    return sealBackup({}, key, { userId: 'u', salt: newSalt(), iterations });
  }

  it('nhận số vòng hợp lệ', async () => {
    expect(readHeader(await blobWith(PBKDF2_ITERATIONS)).header.kdf.iterations).toBe(
      PBKDF2_ITERATIONS,
    );
    expect(() => readHeader(new Uint8Array(0))).toThrow(BackupError);
  });

  it('từ chối số vòng quá nhỏ, quá lớn (treo trình duyệt) hoặc không phải số nguyên', async () => {
    for (const it of [1, MIN_KDF_ITERATIONS - 1, MAX_KDF_ITERATIONS + 1, 1e12, 600_000.5]) {
      const blob = await blobWith(it);
      expect(() => readHeader(blob), String(it)).toThrow(/tham số mã hóa không hợp lệ/);
    }
  });
});
