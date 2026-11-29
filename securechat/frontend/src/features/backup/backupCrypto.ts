/**
 * Định dạng và mã hóa bản sao lưu (khóa Signal + lịch sử chat). Mã hóa ĐẦU-CUỐI: khóa sinh từ cụm mật
 * khẩu sao lưu của người dùng trên chính trình duyệt, server chỉ nhận bản mã.
 *
 * Định dạng nhị phân:
 *   "SCB1" | u32 (big-endian) độ dài header | header JSON (UTF-8) | bản mã AES-256-GCM
 * Header không bí mật (thuật toán, salt, số vòng, iv) nhưng được đưa vào AAD của AES-GCM nên không sửa
 * được mà không bị phát hiện. userId cũng nằm trong header + AAD: bản sao lưu của người này không khôi
 * phục nhầm vào tài khoản khác.
 *
 * KDF: PBKDF2-SHA256 600.000 vòng (khuyến nghị OWASP 2023) vì WebCrypto có sẵn, không thêm thư viện.
 * Argon2id mạnh hơn trước tấn công GPU; có thể thay sau mà vẫn đọc được bản cũ nhờ trường `kdf`.
 */
import { base64ToBytes, bytesToBase64 } from '../../lib/base64';

const MAGIC = new TextEncoder().encode('SCB1');
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 8;
/**
 * Số vòng PBKDF2 đọc từ header (do server trả về) chỉ được nhận trong khoảng này. Header nằm trong dữ
 * liệu xác thực của AES-GCM nên sửa nó không làm yếu được mã hóa (giải mã sẽ thất bại), nhưng một số
 * vòng cực lớn có thể làm treo trình duyệt trước khi kịp thất bại.
 */
export const MIN_KDF_ITERATIONS = 100_000;
export const MAX_KDF_ITERATIONS = 10_000_000;

export interface BackupHeader {
  v: 1;
  userId: string;
  kdf: { alg: 'PBKDF2-SHA256'; iterations: number; salt: string };
  iv: string;
  /** nội dung đã nén gzip trước khi mã hóa */
  gzip: boolean;
  /**
   * Bản cài đặt đã ghi bản này (id ngẫu nhiên, chung cho mọi tab của một trình duyệt/địa chỉ). Dùng để
   * phân biệt "tab khác của chính mình" với "trình duyệt/máy khác" khi server trả 409. Bản cũ không có.
   */
  writer?: string;
}

export class BackupError extends Error {
  override name = 'BackupError';
}

// ---------------------------------------------------------------- JSON có ArrayBuffer
// Kho Signal chứa ArrayBuffer/Uint8Array (khóa); JSON thường làm mất chúng nên gắn thẻ khi tuần tự hóa.
const TAG = '__sc_bin';

export function toJsonSafe(v: unknown): unknown {
  if (v instanceof ArrayBuffer) return { [TAG]: 'ab', d: bytesToBase64(new Uint8Array(v)) };
  if (ArrayBuffer.isView(v))
    return {
      [TAG]: 'u8',
      d: bytesToBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)),
    };
  if (Array.isArray(v)) return v.map(toJsonSafe);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = toJsonSafe(x);
    return out;
  }
  return v;
}

export function fromJsonSafe(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(fromJsonSafe);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o[TAG] === 'ab' && typeof o.d === 'string') {
      const b = base64ToBytes(o.d);
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    }
    if (o[TAG] === 'u8' && typeof o.d === 'string') return base64ToBytes(o.d);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) out[k] = fromJsonSafe(x);
    return out;
  }
  return v;
}

// ---------------------------------------------------------------- nén
async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(stream as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const canGzip = () => typeof CompressionStream !== 'undefined';

// ---------------------------------------------------------------- khóa
export async function deriveBackupKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // không xuất ra được: chỉ dùng để mã hóa/giải mã
    ['encrypt', 'decrypt'],
  );
}

export function newSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

// ---------------------------------------------------------------- đóng gói
export async function sealBackup(
  payload: unknown,
  key: CryptoKey,
  meta: { userId: string; salt: Uint8Array; iterations: number; writer?: string },
): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const gzip = canGzip();
  const header: BackupHeader = {
    v: 1,
    userId: meta.userId,
    kdf: { alg: 'PBKDF2-SHA256', iterations: meta.iterations, salt: bytesToBase64(meta.salt) },
    iv: bytesToBase64(iv),
    gzip,
    ...(meta.writer ? { writer: meta.writer } : {}),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  let plain = new TextEncoder().encode(JSON.stringify(toJsonSafe(payload)));
  if (gzip) plain = await pipe(plain, new CompressionStream('gzip'));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: headerBytes as BufferSource },
      key,
      plain as BufferSource,
    ),
  );
  const out = new Uint8Array(4 + 4 + headerBytes.length + ct.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, headerBytes.length);
  out.set(headerBytes, 8);
  out.set(ct, 8 + headerBytes.length);
  return out;
}

export function readHeader(blob: Uint8Array): { header: BackupHeader; headerBytes: Uint8Array } {
  if (blob.length < 8 || MAGIC.some((b, i) => blob[i] !== b))
    throw new BackupError('Bản sao lưu không đúng định dạng');
  const len = new DataView(blob.buffer, blob.byteOffset, blob.byteLength).getUint32(4);
  if (len > 4096 || 8 + len > blob.length) throw new BackupError('Bản sao lưu bị hỏng');
  const headerBytes = blob.subarray(8, 8 + len);
  const header = JSON.parse(new TextDecoder().decode(headerBytes)) as BackupHeader;
  if (header.v !== 1 || header.kdf?.alg !== 'PBKDF2-SHA256')
    throw new BackupError('Phiên bản sao lưu không được hỗ trợ');
  const it = header.kdf.iterations;
  if (!Number.isInteger(it) || it < MIN_KDF_ITERATIONS || it > MAX_KDF_ITERATIONS)
    throw new BackupError('Bản sao lưu có tham số mã hóa không hợp lệ');
  return { header, headerBytes };
}

/** Ném BackupError('Sai cụm mật khẩu…') nếu khóa không đúng hoặc dữ liệu bị sửa. */
export async function openBackup(blob: Uint8Array, key: CryptoKey): Promise<unknown> {
  const { header, headerBytes } = readHeader(blob);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: base64ToBytes(header.iv) as BufferSource,
          additionalData: headerBytes as BufferSource,
        },
        key,
        blob.subarray(8 + headerBytes.length) as BufferSource,
      ),
    );
  } catch {
    throw new BackupError('Sai cụm mật khẩu sao lưu (hoặc bản sao lưu đã bị sửa)');
  }
  if (header.gzip) plain = await pipe(plain, new DecompressionStream('gzip'));
  return fromJsonSafe(JSON.parse(new TextDecoder().decode(plain)));
}
