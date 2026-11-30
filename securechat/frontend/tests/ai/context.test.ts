import { describe, expect, it } from 'vitest';
import {
  contextFlags,
  historyBucket,
  requestCues,
  type SenderContext,
} from '../../src/ai/context/context';
import parity from '../fixtures/context-parity.json';

describe('tầng ngữ cảnh: khớp bản Python (fixtures do ml/scripts/export_context_fixtures.py sinh)', () => {
  it('trùng từng ca', () => {
    expect(parity.length).toBeGreaterThan(100);
    for (const c of parity) {
      const ctx: SenderContext = {
        relation: c.relation as SenderContext['relation'],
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

  it('nhóm lịch sử theo số tin trước đó', () => {
    expect(historyBucket(0)).toBe('first');
    expect(historyBucket(1)).toBe('short');
    expect(historyBucket(10)).toBe('short');
    expect(historyBucket(11)).toBe('long');
  });

  it('nhận ra yêu cầu tiền và mã, kể cả khi viết không dấu', () => {
    expect(requestCues('Cậu chuyển giúp tớ 300k nhé')).toEqual({ money: true, code: false });
    expect(requestCues('doc giup minh ma OTP vua gui')).toEqual({ money: false, code: true });
    expect(requestCues('mai 7h30 mình đón bạn ở cổng trường nhé')).toEqual({
      money: false,
      code: false,
    });
  });

  it('người lạ nhắn lần đầu có yêu cầu tiền: có cờ; cùng câu từ bạn lâu năm: không', () => {
    const t = 'Cậu chuyển giúp tớ 300k nhé';
    expect(contextFlags(t, stranger(0))).toContain('stranger_first_request');
    expect(contextFlags(t, friend(50))).toEqual([]);
  });

  it('người vừa đổi khóa mà xin tiền: có cờ, kể cả là bạn bè và hội thoại dài', () => {
    expect(contextFlags('ck gap giup minh 500k', friend(50, true))).toEqual([
      'key_changed_request',
    ]);
  });

  it('người lạ hỏi mã sau vài tin vẫn có cờ; hội thoại dài thì không', () => {
    expect(contextFlags('doc giup minh ma OTP', stranger(5))).toEqual(['stranger_code_request']);
    expect(contextFlags('doc giup minh ma OTP', stranger(50))).toEqual([]);
  });

  it('không có yêu cầu tiền hoặc mã thì không bao giờ có cờ, dù ngữ cảnh đáng ngờ đến đâu', () => {
    expect(contextFlags('mai đi học nhé', stranger(0, true))).toEqual([]);
  });
});
