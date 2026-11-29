import { describe, expect, it } from 'vitest';
import { notesForOutgoing, notesForStored } from '../../src/components/warnings/riskText';
import type { RiskAssessment } from '../../src/ai';

const base = (over: Partial<RiskAssessment>): RiskAssessment => ({
  level: 'none',
  message: { status: 'ok', label: 'benign', confidence: 0.9, modelVersion: 'v', latencyMs: 1 },
  urls: [],
  sensitive: [],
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
  it('AI không chạy được => không hiện ghi chú nào', () => {
    expect(notesForStored({ level: 'unknown' })).toEqual([]);
  });
  it('tin đến chứa OTP => cảnh báo đỏ, kể cả khi model không chạy', () => {
    const n = notesForStored({ level: 'unknown' }, 'otp 123456');
    expect(n).toHaveLength(1);
    expect(n[0]!.kind).toBe('danger');
    expect(n[0]!.text).toMatch(/OTP/);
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
  it('URL bị model đánh dấu: nói "đáng ngờ", không khẳng định "độc hại" (model chưa đạt ngưỡng)', () => {
    const n = notesForOutgoing(
      base({
        level: 'warn',
        urls: [
          {
            url: 'http://x.test',
            status: 'ok',
            label: 'malicious',
            confidence: 0.9,
            modelVersion: 'v',
            latencyMs: 1,
          },
        ],
      }),
    );
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/đáng ngờ/);
    expect(n[0]!.text).not.toMatch(/độc hại/);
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
