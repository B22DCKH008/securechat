/**
 * Mã hóa file bằng AES-256-GCM của WebCrypto (không tự cài thuật toán). Mỗi file một khóa và IV ngẫu
 * nhiên, không dùng lại. SHA-256 của bản mã được gửi trong tin E2EE để phát hiện file bị thay trên kho.
 *
 * File được mã hóa nguyên khối trong RAM, nên giới hạn MAX_MEDIA_BYTES. Video lớn cần mã hóa theo khúc
 * bằng một định dạng streaming đã được kiểm chứng (chưa làm).
 *
 * LƯU Ý: khóa file chỉ bí mật khi tin chứa nó được mã hóa thật. Với MockCryptoProvider, server đọc được
 * khóa, nên media CHƯA có E2EE cho tới khi tích hợp Signal.
 */
import { base64ToBytes, bytesToBase64 } from '../../lib/base64';
import { MAX_MEDIA_BYTES, type MediaRef } from '../messages/content';

export class MediaError extends Error {
  override name = 'MediaError';
}

export const GCM_TAG_BYTES = 16;

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new MediaError('Gửi/nhận file cần HTTPS hoặc localhost (WebCrypto không khả dụng)');
  return s;
}

/** Bản sao có ArrayBuffer riêng, đúng kiểu BufferSource. */
const own = (b: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(b);

async function digest(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', data));
}

export interface EncryptedFile {
  ciphertext: Uint8Array<ArrayBuffer>;
  key: string;
  iv: string;
  sha256: string;
}

export async function encryptFile(plain: Uint8Array): Promise<EncryptedFile> {
  if (plain.length < 1 || plain.length > MAX_MEDIA_BYTES)
    throw new MediaError('Kích thước file không hợp lệ');
  const s = subtle();
  const rawKey = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await s.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await s.encrypt({ name: 'AES-GCM', iv }, key, own(plain)));
  return {
    ciphertext,
    key: bytesToBase64(rawKey),
    iv: bytesToBase64(iv),
    sha256: bytesToBase64(await digest(ciphertext)),
  };
}

export async function decryptFile(
  ciphertext: Uint8Array,
  ref: Pick<MediaRef, 'key' | 'iv' | 'sha256' | 'size'>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (ciphertext.length !== ref.size + GCM_TAG_BYTES)
    throw new MediaError('File tải về sai kích thước');
  const data = own(ciphertext);
  if (bytesToBase64(await digest(data)) !== ref.sha256)
    throw new MediaError('File tải về không khớp mã băm');
  const s = subtle();
  try {
    const key = await s.importKey('raw', own(base64ToBytes(ref.key)), 'AES-GCM', false, [
      'decrypt',
    ]);
    const plain = await s.decrypt({ name: 'AES-GCM', iv: own(base64ToBytes(ref.iv)) }, key, data);
    return new Uint8Array(plain);
  } catch {
    throw new MediaError('Không giải mã được file');
  }
}
