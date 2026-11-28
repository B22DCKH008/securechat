import { describe, expect, it } from 'vitest';
import { DecryptError } from '../src/crypto/types';
import { MockCryptoProvider } from '../src/crypto/mockProvider';
import { createCryptoProvider } from '../src/crypto';

const peer = { userId: 'u2', deviceId: 1 };

describe('MockCryptoProvider', () => {
  const p = new MockCryptoProvider();
  it('khứ hồi, kể cả tiếng Việt và emoji', async () => {
    for (const t of ['xin chào', 'Đây là tin 🚀', '']) {
      const e = await p.encrypt(peer, t);
      expect(await p.decrypt(peer, e.ciphertext, e.protocolMeta)).toBe(t);
    }
  });
  it('tự khai báo không phải E2EE thật', () => {
    expect(p.isRealE2EE).toBe(false);
    expect(p.kind).toBe('mock');
  });
  it('từ chối scheme lạ và dữ liệu hỏng bằng DecryptError', async () => {
    await expect(p.decrypt(peer, new Uint8Array([1]), { scheme: 'signal' })).rejects.toBeInstanceOf(
      DecryptError,
    );
    await expect(
      p.decrypt(peer, new Uint8Array([0xff, 0xfe]), { scheme: 'mock-v0' }),
    ).rejects.toBeInstanceOf(DecryptError);
  });
});

describe('factory', () => {
  const deps = { fetchBundle: async () => Promise.reject(new Error('không dùng')) };
  it('mặc định Signal (E2EE thật); mock chỉ khi chọn rõ ràng', () => {
    expect(createCryptoProvider(deps, undefined).kind).toBe('signal');
    expect(createCryptoProvider(deps, 'signal').isRealE2EE).toBe(true);
    expect(createCryptoProvider(deps, 'mock').isRealE2EE).toBe(false);
  });
  it('chưa init thì báo lỗi rõ ràng', async () => {
    await expect(
      createCryptoProvider(deps, 'signal').encrypt({ userId: 'a', deviceId: 1 }, 'x'),
    ).rejects.toThrow('init');
  });
});
