import { describe, expect, it } from 'vitest';
import {
  LINKS_SKIPPED_TEXT,
  PENDING_GRACE_MS,
  SENT_FLAGGED_TEXT,
  SENT_SENSITIVE_TEXT,
  UNCHECKED_TEXT,
  notesForOutgoing,
  notesForSent,
  notesForStored,
} from '../../src/components/warnings/riskText';
import type { RiskAssessment } from '../../src/ai';
import type { StoredRisk } from '../../src/storage';

const base = (over: Partial<RiskAssessment>): RiskAssessment => ({
  level: 'none',
  message: { status: 'ok', label: 'benign', confidence: 0.9, modelVersion: 'v', latencyMs: 1 },
  urls: [],
  sensitive: [],
  incomplete: false,
  skippedUrls: 0,
  ...over,
});

describe('notesForStored (tin nhận)', () => {
  it('không bao giờ hiện "an toàn": tin sạch => không có ghi chú', () => {
    expect(notesForStored({ level: 'none', label: 'benign' })).toEqual([]);
    expect(notesForStored(undefined)).toEqual([]);
  });
  it('scam = nguy hiểm, spam = cảnh báo nhẹ, URL xấu = nguy hiểm', () => {
    expect(notesForStored({ level: 'warn', label: 'scam' })[0]!.kind).toBe('danger');
    expect(notesForStored({ level: 'warn', label: 'spam' })[0]!.kind).toBe('warning');
    expect(notesForStored({ level: 'warn', badUrls: ['http://x'] })[0]!.kind).toBe('danger');
  });
  it('tin lừa đảo có liên kết đáng ngờ => chỉ hiện dòng về liên kết', () => {
    const n = notesForStored({ level: 'warn', label: 'scam', badUrls: ['http://x'] });
    expect(n).toEqual([{ kind: 'danger', text: 'Có liên kết đáng ngờ — đừng bấm nếu chưa chắc chắn.' }]);
  });
  it('model không chạy được => báo "chưa kiểm tra được", mức info, không nói "an toàn"', () => {
    const n = notesForStored({ level: 'unknown' });
    expect(n).toEqual([{ kind: 'info', text: UNCHECKED_TEXT }]);
    expect(n[0]!.text).not.toMatch(/an toàn|AI/);
  });
  it('tin đã quét sạch (none) khác tin chưa quét (unknown)', () => {
    expect(notesForStored({ level: 'none' })).toEqual([]);
    expect(notesForStored({ level: 'unknown' })).not.toEqual([]);
  });
  it('dữ liệu nhạy cảm: nêu loại + việc nên làm, ngắn, không gọi người gửi là lừa đảo', () => {
    const n = notesForStored({ level: 'none' }, 'mật khẩu là Abc12345');
    expect(n[0]!.text).toBe('Tin có chứa mật khẩu — đừng chia sẻ lại cho ai.');
    expect(n[0]!.text).not.toMatch(/lừa đảo/);
  });
  it('tin đến chứa OTP => cảnh báo đỏ, kể cả khi model không chạy; dòng xám đứng sau', () => {
    const n = notesForStored({ level: 'unknown' }, 'otp 123456');
    expect(n).toHaveLength(2);
    expect(n[0]!.kind).toBe('danger');
    expect(n[0]!.text).toMatch(/OTP/);
    expect(n[1]).toEqual({ kind: 'info', text: UNCHECKED_TEXT });
  });
  it('đã có cảnh báo khác mà model lỗi: vẫn có dòng "chưa kiểm tra được"', () => {
    const n = notesForStored({
      level: 'warn',
      context: ['unknown_sender_request'],
      unchecked: true,
    });
    expect(n.map((x) => x.text)).toContain(UNCHECKED_TEXT);
  });
  it('tin vừa đến chưa xét xong: chờ 3 giây rồi mới báo chưa kiểm tra được', () => {
    const r = { level: 'unknown' as const, pendingAt: 1000 };
    expect(notesForStored(r, 'xin chào', 1500)).toEqual([]);
    expect(notesForStored(r, 'xin chào', 1000 + PENDING_GRACE_MS + 1)).toEqual([
      { kind: 'info', text: UNCHECKED_TEXT },
    ]);
  });
  it('tin có hơn 5 liên kết: báo một số liên kết chưa được kiểm tra', () => {
    const n = notesForStored({ level: 'none', skippedUrls: 1 });
    expect(n).toEqual([{ kind: 'info', text: LINKS_SKIPPED_TEXT }]);
  });
});

describe('notesForOutgoing (tin sắp gửi)', () => {
  it('dữ liệu nhạy cảm → danger, nêu loại', () => {
    const n = notesForOutgoing(base({ level: 'warn', sensitive: [{ kind: 'otp' }] }));
    expect(n[0]!.kind).toBe('danger');
    expect(n[0]!.text).toContain('OTP');
  });
  it('không lộ giá trị nhạy cảm trong câu chữ', () => {
    const n = notesForOutgoing(base({ level: 'warn', sensitive: [{ kind: 'card_number' }] }));
    expect(n.map((x) => x.text).join(' ')).not.toMatch(/\d{6,}/);
  });
  it('nhãn model (scam/spam/URL xấu) KHÔNG chặn trước khi gửi', () => {
    const url = {
      url: 'http://x.test',
      status: 'ok' as const,
      label: 'malicious' as const,
      confidence: 0.9,
      modelVersion: 'v',
      latencyMs: 1,
    };
    const scam = base({
      level: 'warn',
      message: { status: 'ok', label: 'scam', confidence: 0.9, modelVersion: 'v', latencyMs: 1 },
      urls: [url],
    });
    expect(notesForOutgoing(scam)).toEqual([]);
  });
  it('hộp thoại nêu loại dữ liệu, không khẳng định lừa đảo', () => {
    const n = notesForOutgoing(base({ level: 'warn', sensitive: [{ kind: 'otp' }] }));
    expect(n[0]!.text).toBe('Có vẻ chứa mã OTP / mã xác thực.');
  });
  it('AI timeout → không ghi chú (không chặn gửi)', () => {
    expect(notesForOutgoing(base({ level: 'unknown', message: { status: 'timeout' } }))).toEqual(
      [],
    );
  });
  it('tin sạch → không ghi chú', () => {
    expect(notesForOutgoing(base({}))).toEqual([]);
  });
});

describe('notesForSent (tin của mình, đã gửi)', () => {
  it('nhãn lừa đảo/spam/URL xấu => dòng xám trung tính, không nhắc "lừa đảo"', () => {
    const risks: StoredRisk[] = [
      { level: 'warn', label: 'scam' },
      { level: 'warn', label: 'spam' },
      { level: 'warn', badUrls: ['http://x'] },
    ];
    for (const r of risks) {
      const n = notesForSent(r);
      expect(n).toEqual([{ kind: 'info', text: SENT_FLAGGED_TEXT }]);
    }
    expect(SENT_FLAGGED_TEXT).not.toMatch(/lừa đảo|spam|an toàn|AI/i);
  });
  it('có dữ liệu nhạy cảm => dòng xám "có chứa thông tin nhạy cảm"', () => {
    expect(notesForSent({ level: 'none' }, 'otp 123456')).toEqual([
      { kind: 'info', text: SENT_SENSITIVE_TEXT },
    ]);
  });
  it('tin sạch hoặc chưa kiểm tra được => không hiện gì ở phía người gửi', () => {
    expect(notesForSent({ level: 'none', label: 'benign' }, 'hẹn 7h nhé')).toEqual([]);
    expect(notesForSent({ level: 'unknown' }, 'hẹn 7h nhé')).toEqual([]);
    expect(notesForSent(undefined)).toEqual([]);
  });
  it('mọi dòng phía người gửi đều là mức info (không phải khung đỏ/vàng)', () => {
    const n = notesForSent({ level: 'warn', label: 'scam' }, 'otp 123456');
    expect(n.every((x) => x.kind === 'info')).toBe(true);
  });
});
