// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CONTEXT_TEXT, notesForStored } from '../../src/components/warnings/riskText';
import {
  forgetKeyChanges,
  keyChangedWithin,
  recordKeyChange,
} from '../../src/features/contacts/keyChange';

describe('câu cảnh báo ngữ cảnh', () => {
  it('mỗi cờ có một câu, không nói "an toàn"', () => {
    for (const t of Object.values(CONTEXT_TEXT)) expect(t.toLowerCase()).not.toContain('an toàn');
    const notes = notesForStored(
      { level: 'warn', context: ['stranger_first_request'] },
      'mai đi học',
    );
    expect(notes).toEqual([{ kind: 'danger', text: CONTEXT_TEXT.stranger_first_request }]);
  });

  it('cờ lạ bị bỏ qua, không làm hỏng', () => {
    expect(notesForStored({ level: 'warn', context: ['cờ_không_tồn_tại'] }, null)).toEqual([]);
  });
});

describe('nhớ thời điểm đổi khóa', () => {
  const ME = 'me-1';
  const DAY = 24 * 3600 * 1000;

  it('trong 7 ngày thì tính là vừa đổi, sau đó thì không; chưa từng đổi thì không', () => {
    forgetKeyChanges(ME);
    expect(keyChangedWithin(ME, 'p1', 7)).toBe(false);
    const now = 1_800_000_000_000;
    recordKeyChange(ME, 'p1', now - 3 * DAY);
    expect(keyChangedWithin(ME, 'p1', 7, now)).toBe(true);
    expect(keyChangedWithin(ME, 'p1', 7, now + 5 * DAY)).toBe(false);
    expect(keyChangedWithin(ME, 'p2', 7, now)).toBe(false);
    forgetKeyChanges(ME);
    expect(keyChangedWithin(ME, 'p1', 7, now)).toBe(false);
  });
});
