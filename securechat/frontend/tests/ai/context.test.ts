import { describe, expect, it } from 'vitest';
import {
  TRUSTED_MIN_MESSAGES,
  contextFlags,
  requestCues,
  type SenderContext,
} from '../../src/ai/context/context';
import parity from '../fixtures/context-parity.json';

describe('tầng ngữ cảnh: khớp bản Python (fixtures do ml/scripts/export_context_fixtures.py sinh)', () => {
  it('trùng từng ca', () => {
    expect(parity.length).toBeGreaterThan(150);
    for (const c of parity) {
      const ctx: SenderContext = {
        relation: (c.relation ?? undefined) as SenderContext['relation'],
        priorMessages: c.priorMessages,
        keyChanged: c.keyChanged,
      };
      expect(
        contextFlags(c.text, ctx),
        `${c.text} | ${c.relation} ${c.priorMessages} ${c.keyChanged}`,
      ).toEqual(c.flags);
    }
  });
});

describe('tầng ngữ cảnh: luật', () => {
  const ASK = 'Cậu chuyển giúp tớ 300k nhé';
  const stranger = (n: number, keyChanged = false): SenderContext => ({
    relation: 'unknown',
    priorMessages: n,
    keyChanged,
  });
  const friend = (n: number, keyChanged = false): SenderContext => ({
    relation: 'friend',
    priorMessages: n,
    keyChanged,
  });

  it('ngưỡng tin cậy là 20 tin', () => {
    expect(TRUSTED_MIN_MESSAGES).toBe(20);
  });

  it('nhận ra yêu cầu tiền và mã, kể cả khi viết không dấu', () => {
    expect(requestCues('Cậu chuyển giúp tớ 300k nhé')).toEqual({ money: true, code: false });
    expect(requestCues('doc giup minh ma OTP vua gui')).toEqual({ money: false, code: true });
    expect(requestCues('mai 7h30 mình đón bạn ở cổng trường nhé')).toEqual({
      money: false,
      code: false,
    });
  });

  it('người chưa kết bạn: luôn có cờ, dù đã nhắn bao nhiêu tin', () => {
    for (const n of [0, 5, 20, 500])
      expect(contextFlags(ASK, stranger(n)), `n=${n}`).toEqual(['unknown_sender_request']);
  });

  it('bạn bè nhưng chưa đủ 20 tin: có cờ; từ đủ 20 tin: không', () => {
    expect(contextFlags(ASK, friend(0))).toEqual(['new_contact_request']);
    expect(contextFlags(ASK, friend(19))).toEqual(['new_contact_request']);
    expect(contextFlags(ASK, friend(20))).toEqual([]);
    expect(contextFlags(ASK, friend(500))).toEqual([]);
  });

  it('người vừa đổi khóa mà nhắc tiền: có cờ, kể cả bạn lâu năm', () => {
    expect(contextFlags(ASK, friend(500, true))).toEqual(['key_changed_request']);
    expect(contextFlags(ASK, stranger(500, true))).toEqual([
      'unknown_sender_request',
      'key_changed_request',
    ]);
  });

  it('chưa biết quan hệ (danh sách bạn chưa tải xong): không đoán, chỉ còn luật đổi khóa', () => {
    expect(contextFlags(ASK, { priorMessages: 0, keyChanged: false })).toEqual([]);
    expect(contextFlags(ASK, { priorMessages: 0, keyChanged: true })).toEqual([
      'key_changed_request',
    ]);
  });

  it('không có yêu cầu tiền hoặc mã thì không bao giờ có cờ, dù ngữ cảnh đáng ngờ đến đâu', () => {
    expect(contextFlags('alo', stranger(0, true))).toEqual([]);
    expect(contextFlags('mai đi học nhé', friend(0, true))).toEqual([]);
  });
});
