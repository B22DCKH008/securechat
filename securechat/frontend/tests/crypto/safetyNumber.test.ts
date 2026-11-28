import { FingerprintGenerator } from '@privacyresearch/libsignal-protocol-typescript';
import { describe, expect, it, vi } from 'vitest';
import { FINGERPRINT_ITERATIONS, safetyNumber } from '../../src/crypto/safetyNumber';

vi.setConfig({ testTimeout: 60_000 });
const key = () => {
  const k = crypto.getRandomValues(new Uint8Array(33));
  k[0] = 5;
  return k.buffer;
};

describe('mã an toàn', () => {
  it('khớp từng chữ số với FingerprintGenerator của thư viện', async () => {
    for (const iterations of [1, 2, 37, FINGERPRINT_ITERATIONS]) {
      const a = key();
      const b = key();
      const ids = [crypto.randomUUID(), crypto.randomUUID()] as const;
      const expected = await new FingerprintGenerator(iterations).createFor(ids[0], a, ids[1], b);
      expect(await safetyNumber(ids[0], a, ids[1], b, iterations)).toBe(expected);
    }
  });

  it('đối xứng giữa hai phía và đổi khi khóa đổi', async () => {
    const a = key();
    const b = key();
    const mine = await safetyNumber('alice', a, 'bob', b);
    expect(mine).toMatch(/^\d{60}$/);
    expect(await safetyNumber('bob', b, 'alice', a)).toBe(mine);
    expect(await safetyNumber('alice', a, 'bob', key())).not.toBe(mine);
  });
});
