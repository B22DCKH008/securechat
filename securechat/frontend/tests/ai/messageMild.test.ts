import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MessageModel, type MessageModelJson } from '../../src/ai/runtime/messageModel';
import { CAUTION_MESSAGE_TEXT, notesForSent, notesForStored } from '../../src/components/warnings/riskText';
import { toStoredRisk } from '../../src/features/messages/model';
import type { RiskAssessment } from '../../src/ai';

const json = JSON.parse(
  readFileSync('tests/fixtures/ai-real/message_model.json', 'utf-8'),
) as MessageModelJson;

describe('nhắc nhẹ cho tin nhắn (hai ngưỡng)', () => {
  it('model có hai ngưỡng, mild thấp hơn strong', () => {
    expect(json.thresholdMild).toBeDefined();
    expect(json.thresholdMild as number).toBeLessThan(json.threshold);
  });

  it('caution chỉ bật khi điểm nằm giữa hai ngưỡng', () => {
    const base = new MessageModel(json);
    const probe = (t: number, tm?: number) => {
      const m = new MessageModel({ ...json, threshold: t, thresholdMild: tm });
      return m.predict('alo tối nay ăn gì');
    };
    const s = base.predict('alo tối nay ăn gì').riskyScore;
    // điểm dưới ngưỡng nhẹ: không gì
    expect(probe(s + 0.2, s + 0.1)).toMatchObject({ warn: false, caution: false });
    // điểm giữa hai ngưỡng: nhắc nhẹ, nhãn vẫn benign
    expect(probe(s + 0.2, s - 0.01)).toMatchObject({ warn: false, caution: true, label: 'benign' });
    // điểm trên ngưỡng mạnh: cảnh báo, không còn là nhắc nhẹ
    expect(probe(s - 0.01, s - 0.02)).toMatchObject({ warn: true, caution: false });
    // không có ngưỡng nhẹ: không bao giờ caution
    expect(probe(s + 0.2, undefined).caution).toBe(false);
  });

  it('một dòng nhắc nhẹ, chữ ngắn, không dùng chữ lừa đảo hay an toàn', () => {
    const n = notesForStored({ level: 'none', cautionMessage: true });
    expect(n).toEqual([{ kind: 'warning', text: CAUTION_MESSAGE_TEXT }]);
    expect(CAUTION_MESSAGE_TEXT).toBe('Hãy cân nhắc trước khi làm theo tin này.');
    expect(CAUTION_MESSAGE_TEXT).not.toMatch(/lừa đảo|an toàn|AI/i);
  });

  it('tin nhẹ và link lạ gộp thành một dòng', () => {
    const n = notesForStored({ level: 'none', cautionMessage: true, cautionUrls: ['http://a.top'] });
    expect(n).toHaveLength(1);
    expect(n[0]?.text).toBe(CAUTION_MESSAGE_TEXT);
  });

  it('không chồng: cảnh báo mạnh, link xấu, cờ ngữ cảnh đều che dòng nhẹ', () => {
    const strong = notesForStored({ level: 'warn', label: 'scam', cautionMessage: true });
    expect(strong.map((x) => x.text)).not.toContain(CAUTION_MESSAGE_TEXT);
    const bad = notesForStored({ level: 'warn', badUrls: ['http://x.top'], cautionMessage: true });
    expect(bad.map((x) => x.text)).not.toContain(CAUTION_MESSAGE_TEXT);
    const ctx = notesForStored({ level: 'none', cautionMessage: true, context: ['unknown_sender_request'] });
    expect(ctx.map((x) => x.text)).not.toContain(CAUTION_MESSAGE_TEXT);
  });

  it.each(['scam', 'spam'] as const)('tin %s kèm link lạ: chỉ một dòng cảnh báo mạnh', (label) => {
    const n = notesForStored({ level: 'warn', label, cautionUrls: ['http://a.top'] });
    expect(n).toHaveLength(1);
    expect(n[0]?.text).toMatch(/^Tin nhắn có dấu hiệu/);
  });

  it('phía người gửi không hiện gì', () => {
    expect(notesForSent({ level: 'none', cautionMessage: true })).toHaveLength(0);
  });

  it('toStoredRisk chỉ lưu cautionMessage khi tin benign và có caution', () => {
    const mk = (label: 'benign' | 'scam', caution?: boolean): RiskAssessment => ({
      level: label === 'scam' ? 'warn' : 'none',
      message: { status: 'ok', label, caution },
      urls: [],
      sensitive: [],
      incomplete: false,
      skippedUrls: 0,
    });
    expect(toStoredRisk(mk('benign', true)).cautionMessage).toBe(true);
    expect(toStoredRisk(mk('benign', false)).cautionMessage).toBeUndefined();
    expect(toStoredRisk(mk('scam', true)).cautionMessage).toBeUndefined();
  });
});
