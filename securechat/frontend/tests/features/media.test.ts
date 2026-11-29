import { describe, expect, it, vi } from 'vitest';
import { MAX_MEDIA_BYTES } from '../../src/features/messages/content';
import { MediaError, decryptFile, encryptFile } from '../../src/features/media/mediaCrypto';
import { MediaService, validateFile } from '../../src/features/media/mediaService';
import { base64ToBytes } from '../../src/lib/base64';

const ATT = '11111111-2222-3333-4444-555555555555';
const secretText = 'NOI-DUNG-ANH-BI-MAT';
const bytes = new TextEncoder().encode(secretText.repeat(50));

describe('mã hóa file', () => {
  it('đi một vòng; mỗi lần một khóa và IV khác nhau; bản mã không chứa bản rõ', async () => {
    const a = await encryptFile(bytes);
    const b = await encryptFile(bytes);
    expect(a.key).not.toBe(b.key);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext.length).toBe(bytes.length + 16);
    expect(new TextDecoder().decode(a.ciphertext)).not.toContain(secretText);
    expect(await decryptFile(a.ciphertext, { ...a, size: bytes.length })).toEqual(bytes);
  });

  it('phát hiện bị sửa, bị cắt và sai khóa', async () => {
    const a = await encryptFile(bytes);
    const ref = { ...a, size: bytes.length };
    const flipped = new Uint8Array(a.ciphertext);
    flipped[3]! ^= 1;
    await expect(decryptFile(flipped, ref)).rejects.toThrow('mã băm');
    await expect(decryptFile(a.ciphertext.slice(1), ref)).rejects.toThrow('kích thước');
    const other = await encryptFile(bytes);
    await expect(decryptFile(a.ciphertext, { ...ref, key: other.key })).rejects.toThrow(MediaError);
  });

  it('từ chối file rỗng, quá lớn; mọi kiểu khác (docx, xlsx, svg…) là file tải về', async () => {
    await expect(encryptFile(new Uint8Array(0))).rejects.toThrow(MediaError);
    expect(validateFile({ type: 'image/svg+xml', size: 10, name: 'a.svg' })).toBeNull();
    expect(validateFile({ type: '', size: 10, name: 'bao-cao.xlsx' })).toBeNull();
    expect(validateFile({ type: 'video/mp4', size: 0 })).toBeTruthy();
    expect(validateFile({ type: 'video/mp4', size: MAX_MEDIA_BYTES + 1 })).toBeTruthy();
    expect(validateFile({ type: 'video/mp4', size: MAX_MEDIA_BYTES })).toBeNull();
  });
});

function fakeStore() {
  let stored = new Uint8Array();
  const forms: FormData[] = [];
  const api = {
    createAttachment: vi.fn(async (_c: string, _size: number) => ({
      attachmentId: ATT,
      uploadUrl: 'http://store/bucket',
      uploadFields: { key: 'k', policy: 'p' },
      urlExpiresAt: 'x',
    })),
    completeAttachment: vi.fn(async () => undefined),
    getAttachment: vi.fn(async () => ({
      attachmentId: ATT,
      sizeBytes: stored.length,
      downloadUrl: 'http://store/bucket/k?sig=1',
      urlExpiresAt: 'x',
      expiresAt: 'x',
    })),
  };
  const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const form = init.body as FormData;
      forms.push(form);
      stored = new Uint8Array(await (form.get('file') as Blob).arrayBuffer());
      return new Response(null, { status: 204 });
    }
    return new Response(stored.slice());
  });
  return { api, fetchFn, forms, service: new MediaService(api, fetchFn), stored: () => stored };
}

describe('MediaService', () => {
  const file = () => new Blob([bytes], { type: 'image/png' });

  it('chỉ gửi kích thước cho server, upload bản mã, file đứng cuối, rồi tải và giải mã', async () => {
    const s = fakeStore();
    const ref = await s.service.upload('c1', file());
    expect(s.api.createAttachment).toHaveBeenCalledWith('c1', bytes.length + 16);
    expect([...s.forms[0]!.keys()]).toEqual(['key', 'policy', 'file']);
    expect(new TextDecoder().decode(s.stored())).not.toContain(secretText);
    expect(base64ToBytes(ref.key)).toHaveLength(32);
    expect(s.fetchFn.mock.calls[0]![1]!.redirect).toBe('error');
    expect(s.api.completeAttachment).toHaveBeenCalledWith(ATT);
    const blob = await s.service.download(ref);
    expect(blob.type).toBe('image/png');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });

  it('upload bị kho từ chối thì không xác nhận', async () => {
    const s = fakeStore();
    s.fetchFn.mockResolvedValueOnce(new Response(null, { status: 400 }));
    await expect(s.service.upload('c1', file())).rejects.toThrow('HTTP 400');
    expect(s.api.completeAttachment).not.toHaveBeenCalled();
  });

  it('kích thước server báo khác tin nhắn thì không tải', async () => {
    const s = fakeStore();
    const ref = await s.service.upload('c1', file());
    s.fetchFn.mockClear();
    await expect(s.service.download({ ...ref, size: ref.size + 1 })).rejects.toThrow(MediaError);
    expect(s.fetchFn).not.toHaveBeenCalled();
  });
});
