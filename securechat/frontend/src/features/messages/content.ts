/**
 * Định dạng nội dung NẰM TRONG phần được mã hóa. Server không phân biệt được tin chữ, reaction hay media.
 *
 *  - Tin chữ thường được gửi nguyên văn (tương thích tin đã lưu và client cũ).
 *  - Nội dung có cấu trúc bắt đầu bằng ký tự điều khiển U+0001 + "sc:" + JSON {v, type, ...}.
 *    Chữ người dùng gõ mà bắt đầu bằng U+0001 được bọc lại thành type "text", nên không thể giả
 *    một reaction hay media bằng cách gõ/dán JSON.
 *  - Loại hoặc phiên bản lạ => 'unsupported', không bao giờ hiển thị JSON thô.
 *
 * Nội dung đến từ người khác nên mọi trường đều phải kiểm tra trước khi dùng.
 */
import { base64ToBytes } from '../../lib/base64';

const CONTROL = '\u0001';
const PREFIX = `${CONTROL}sc:`;
export const CONTENT_VERSION = 1;

/** Kích thước tối đa của file gốc; khớp ATTACHMENT_MAX_BYTES của backend (trừ 16 byte tag GCM). */
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/** Chỉ các kiểu trình duyệt hiển thị mà không chạy script (không có SVG/HTML). */
export const MEDIA_TYPES = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
} as const;

export type MediaMime = keyof typeof MEDIA_TYPES;
/** 'image' | 'video' hiển thị trực tiếp; 'file' (Word, Excel, PDF, zip…) chỉ để tải về, không bao giờ mở inline. */
export type MediaKind = (typeof MEDIA_TYPES)[MediaMime] | 'file';

export const MAX_FILE_NAME = 255;

/** Phân loại file người dùng chọn: ảnh/video theo allowlist, còn lại là file đính kèm. */
export function kindOf(mime: string): MediaKind {
  return isMediaMime(mime) ? MEDIA_TYPES[mime] : 'file';
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

export interface MediaRef {
  kind: MediaKind;
  /** image/video: thuộc allowlist. file: kiểu do người gửi khai (chỉ để hiển thị, không tin cậy). */
  mime: string;
  /** Tên file gốc (chỉ có với kind 'file'; nằm trong phần E2EE nên server không thấy). */
  name?: string;
  attachmentId: string;
  /** base64: khóa AES-256-GCM riêng cho file này */
  key: string;
  /** base64: IV 12 byte */
  iv: string;
  /** base64: SHA-256 của BẢN MÃ */
  sha256: string;
  /** số byte file gốc */
  size: number;
}

export type ReactionOp = 'add' | 'remove';

export type Content =
  | { type: 'text'; text: string }
  | { type: 'reaction'; target: string; emoji: string; op: ReactionOp }
  | { type: 'media'; media: MediaRef }
  | { type: 'unsupported' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ID = 64;
const MAX_EMOJI_UNITS = 16;

export const isMediaMime = (s: unknown): s is MediaMime =>
  typeof s === 'string' && Object.prototype.hasOwnProperty.call(MEDIA_TYPES, s);

/** Một emoji ngắn, không chứa chữ cái hay khoảng trắng. */
export function isEmoji(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    s.length > 0 &&
    s.length <= MAX_EMOJI_UNITS &&
    /\p{Extended_Pictographic}/u.test(s) &&
    !/[\p{L}\s]/u.test(s)
  );
}

export function encodeText(text: string): string {
  return text.startsWith(CONTROL) ? structured({ type: 'text', text }) : text;
}

function structured(body: Record<string, unknown>): string {
  return PREFIX + JSON.stringify({ v: CONTENT_VERSION, ...body });
}

export function encodeReaction(target: string, emoji: string, op: ReactionOp): string {
  if (!target || target.length > MAX_ID || !isEmoji(emoji))
    throw new Error('reaction không hợp lệ');
  return structured({ type: 'reaction', target, emoji, op });
}

export function encodeMedia(media: MediaRef): string {
  if (!parseMedia(media)) throw new Error('thông tin file không hợp lệ');
  return structured({ type: 'media', media });
}

function bytesLength(v: unknown): number {
  if (typeof v !== 'string' || v.length > 128) return -1;
  try {
    return base64ToBytes(v).length;
  } catch {
    return -1;
  }
}

function parseMedia(v: unknown): MediaRef | null {
  if (typeof v !== 'object' || v === null) return null;
  const m = v as Record<string, unknown>;
  let name: string | undefined;
  if (m.kind === 'file') {
    if (typeof m.mime !== 'string' || m.mime.length > 100 || !/^[\w.+-]+\/[\w.+-]+$/.test(m.mime))
      return null;
    if (isMediaMime(m.mime)) return null; // ảnh/video phải đi đúng kind của chúng
    if (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > MAX_FILE_NAME)
      return null;
    // eslint-disable-next-line no-control-regex
    name = m.name.replace(/[\u0000-\u001f\u007f/\\]/g, '_');
  } else if (!isMediaMime(m.mime) || m.kind !== MEDIA_TYPES[m.mime]) return null;
  if (typeof m.attachmentId !== 'string' || !UUID.test(m.attachmentId)) return null;
  if (bytesLength(m.key) !== 32 || bytesLength(m.iv) !== 12 || bytesLength(m.sha256) !== 32)
    return null;
  if (!Number.isInteger(m.size) || (m.size as number) < 1 || (m.size as number) > MAX_MEDIA_BYTES)
    return null;
  return {
    kind: m.kind as MediaKind,
    mime: m.mime as string,
    ...(name !== undefined ? { name } : {}),
    attachmentId: m.attachmentId,
    key: m.key as string,
    iv: m.iv as string,
    sha256: m.sha256 as string,
    size: m.size as number,
  };
}

export function parseContent(raw: string): Content {
  if (!raw.startsWith(PREFIX)) return { type: 'text', text: raw };
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw.slice(PREFIX.length)) as Record<string, unknown>;
  } catch {
    return { type: 'unsupported' };
  }
  if (typeof body !== 'object' || body === null || body.v !== CONTENT_VERSION)
    return { type: 'unsupported' };
  switch (body.type) {
    case 'text':
      return typeof body.text === 'string'
        ? { type: 'text', text: body.text }
        : { type: 'unsupported' };
    case 'reaction':
      return typeof body.target === 'string' &&
        body.target.length > 0 &&
        body.target.length <= MAX_ID &&
        isEmoji(body.emoji) &&
        (body.op === 'add' || body.op === 'remove')
        ? { type: 'reaction', target: body.target, emoji: body.emoji, op: body.op }
        : { type: 'unsupported' };
    case 'media': {
      const media = parseMedia(body.media);
      return media ? { type: 'media', media } : { type: 'unsupported' };
    }
    default:
      return { type: 'unsupported' };
  }
}

export const isReaction = (text: string | null): boolean =>
  text !== null && parseContent(text).type === 'reaction';

/** Phần chữ cần cho AI phân tích; reaction và media không có chữ để quét. */
export function analyzableText(raw: string): string | null {
  const c = parseContent(raw);
  return c.type === 'text' ? c.text : null;
}
