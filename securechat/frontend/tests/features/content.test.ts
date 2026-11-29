import { describe, expect, it } from 'vitest';
import {
  analyzableText,
  encodeMedia,
  encodeReaction,
  encodeText,
  isEmoji,
  parseContent,
  type MediaRef,
} from '../../src/features/messages/content';
import { bytesToBase64 } from '../../src/lib/base64';

const b64 = (n: number) => bytesToBase64(new Uint8Array(n));
export const mediaRef: MediaRef = {
  kind: 'image',
  mime: 'image/png',
  attachmentId: '11111111-2222-3333-4444-555555555555',
  key: b64(32),
  iv: b64(12),
  sha256: b64(32),
  size: 10,
};
const raw = (body: unknown) => `\u0001sc:${JSON.stringify(body)}`;

describe('định dạng nội dung', () => {
  it('tin chữ (kể cả có emoji) giữ nguyên văn để tương thích', () => {
    expect(encodeText('chào 👋')).toBe('chào 👋');
    expect(parseContent('chào 👋')).toEqual({ type: 'text', text: 'chào 👋' });
  });

  it('gõ JSON giống reaction vẫn chỉ là chữ', () => {
    const typed = JSON.stringify({ v: 1, type: 'reaction', target: 'x', emoji: '👍', op: 'add' });
    expect(parseContent(encodeText(typed))).toEqual({ type: 'text', text: typed });
  });

  it('chữ bắt đầu bằng U+0001 không giả được nội dung có cấu trúc', () => {
    const forged = encodeReaction('m1', '👍', 'add');
    expect(parseContent(encodeText(forged))).toEqual({ type: 'text', text: forged });
  });

  it('reaction và media đi một vòng', () => {
    expect(parseContent(encodeReaction('m1', '❤️', 'remove'))).toEqual({
      type: 'reaction',
      target: 'm1',
      emoji: '❤️',
      op: 'remove',
    });
    expect(parseContent(encodeMedia(mediaRef))).toEqual({ type: 'media', media: mediaRef });
  });

  it.each([
    ['JSON hỏng', '\u0001sc:{'],
    ['phiên bản lạ', raw({ v: 2, type: 'text', text: 'a' })],
    ['loại lạ', raw({ v: 1, type: 'poll' })],
    [
      'reaction không phải emoji',
      raw({ v: 1, type: 'reaction', target: 'm', emoji: 'ok', op: 'add' }),
    ],
    ['SVG như ảnh', raw({ v: 1, type: 'media', media: { ...mediaRef, mime: 'image/svg+xml' } })],
    [
      'file không có tên',
      raw({ v: 1, type: 'media', media: { ...mediaRef, kind: 'file', mime: 'application/pdf' } }),
    ],
    [
      'ảnh khai là file',
      raw({ v: 1, type: 'media', media: { ...mediaRef, kind: 'file', name: 'a.png' } }),
    ],
    ['kind lệch mime', raw({ v: 1, type: 'media', media: { ...mediaRef, kind: 'video' } })],
    [
      'id không phải UUID',
      raw({ v: 1, type: 'media', media: { ...mediaRef, attachmentId: '../x' } }),
    ],
    ['khóa sai độ dài', raw({ v: 1, type: 'media', media: { ...mediaRef, key: b64(16) } })],
    ['file quá lớn', raw({ v: 1, type: 'media', media: { ...mediaRef, size: 1e9 } })],
  ])('từ chối %s', (_, input) => {
    expect(parseContent(input)).toEqual({ type: 'unsupported' });
  });

  it('isEmoji', () => {
    for (const ok of ['👍', '❤️', '🙏', '👨‍👩‍👧']) expect(isEmoji(ok)).toBe(true);
    for (const bad of ['', 'a', '👍 👍', '<b>', '👍'.repeat(20)]) expect(isEmoji(bad)).toBe(false);
  });

  it('AI chỉ quét phần chữ', () => {
    expect(analyzableText('xin chào')).toBe('xin chào');
    expect(analyzableText(encodeReaction('m', '👍', 'add'))).toBeNull();
    expect(analyzableText(encodeMedia(mediaRef))).toBeNull();
  });
});
