import { describe, expect, it, vi } from 'vitest';
import { createRiskAnalyzer } from '../../src/ai/runtime/analyzer';
import { ModelNotLoadedError, type InferenceEngine } from '../../src/ai/runtime/engine';
import { assessRisk } from '../../src/ai/risk';

const okMsg = (label: 'benign' | 'scam' | 'spam' = 'benign') => ({
  label,
  confidence: 0.9,
  riskyScore: label === 'benign' ? 0.1 : 0.9,
  warn: label !== 'benign',
  modelVersion: 'v-test',
});
const okUrl = (label: 'benign' | 'malicious' = 'benign') => ({
  label,
  confidence: 0.9,
  score: label === 'benign' ? 0.1 : 0.9,
  modelVersion: 'u-test',
});

function fakeEngine(over: Partial<InferenceEngine> = {}): InferenceEngine & { resets: number } {
  const e = {
    resets: 0,
    init: async () => ({ loadMs: 1 }),
    analyzeMessage: async () => okMsg(),
    analyzeUrl: async () => okUrl(),
    reset() {
      e.resets++;
    },
    dispose() {},
    ...over,
  };
  return e as InferenceEngine & { resets: number };
}

describe('createRiskAnalyzer', () => {
  it('chạy được: status ok kèm modelVersion và latency', async () => {
    const a = createRiskAnalyzer(fakeEngine(), { timeoutMs: 500 });
    const r = await a.analyzeMessage('xin chào');
    expect(r).toMatchObject({ status: 'ok', label: 'benign', modelVersion: 'v-test' });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(a.getState().phase).toBe('ready');
  });

  it('nạp model lỗi => unavailable (KHÔNG BAO GIỜ ok/benign)', async () => {
    const a = createRiskAnalyzer(
      fakeEngine({
        init: async () => {
          throw new Error('404');
        },
      }),
      { timeoutMs: 500 },
    );
    expect(await a.analyzeMessage('x')).toEqual({ status: 'unavailable' });
    expect(await a.analyzeUrl('https://a.com')).toEqual({
      status: 'unavailable',
      url: 'https://a.com',
    });
    expect(a.getState()).toMatchObject({ phase: 'failed', reason: '404' });
  });

  it('thiếu model con (ví dụ chưa có model URL) => unavailable', async () => {
    const a = createRiskAnalyzer(
      fakeEngine({
        analyzeUrl: async () => {
          throw new ModelNotLoadedError('x');
        },
      }),
      { timeoutMs: 500 },
    );
    expect((await a.analyzeUrl('https://a.com')).status).toBe('unavailable');
    expect((await a.analyzeMessage('x')).status).toBe('ok');
  });

  it('quá hạn => timeout, hủy engine và nạp lại ở lần sau', async () => {
    let slow = true;
    const engine = fakeEngine({
      analyzeMessage: () => (slow ? new Promise(() => {}) : Promise.resolve(okMsg())),
    });
    const a = createRiskAnalyzer(engine, { timeoutMs: 20 });
    expect((await a.analyzeMessage('x')).status).toBe('timeout');
    expect(engine.resets).toBe(1);
    slow = false;
    expect((await a.analyzeMessage('x')).status).toBe('ok');
  });

  it('engine ném lỗi bất kỳ => error', async () => {
    const a = createRiskAnalyzer(
      fakeEngine({
        analyzeMessage: async () => {
          throw new Error('boom');
        },
      }),
      { timeoutMs: 500 },
    );
    expect((await a.analyzeMessage('x')).status).toBe('error');
  });

  it('AI tắt => unavailable và không gọi engine', async () => {
    const engine = fakeEngine();
    const spy = vi.spyOn(engine, 'analyzeMessage');
    const a = createRiskAnalyzer(engine, { timeoutMs: 500, enabled: false });
    expect(await a.analyzeMessage('x')).toEqual({ status: 'unavailable' });
    expect(spy).not.toHaveBeenCalled();
    a.setEnabled(true);
    expect((await a.analyzeMessage('x')).status).toBe('ok');
  });

  it('init chỉ chạy một lần dù gọi đồng thời', async () => {
    const init = vi.fn(async () => ({ loadMs: 1 }));
    const a = createRiskAnalyzer(fakeEngine({ init }), { timeoutMs: 500 });
    await Promise.all([
      a.analyzeMessage('a'),
      a.analyzeMessage('b'),
      a.analyzeUrl('https://x.com'),
    ]);
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('retryInit sau khi lỗi', async () => {
    let fail = true;
    const a = createRiskAnalyzer(
      fakeEngine({
        init: async () => {
          if (fail) throw new Error('x');
          return { loadMs: 1 };
        },
      }),
      { timeoutMs: 500 },
    );
    expect((await a.analyzeMessage('x')).status).toBe('unavailable');
    fail = false;
    await a.retryInit();
    expect((await a.analyzeMessage('x')).status).toBe('ok');
  });

  it('model đang nạp lâu => unavailable ngay sau initWaitMs, nạp vẫn tiếp tục ở nền', async () => {
    let finishLoad!: () => void;
    const loaded = new Promise<void>((r) => (finishLoad = r));
    const init = vi.fn(async () => {
      await loaded;
      return { loadMs: 4000 };
    });
    const engine = fakeEngine({ init });
    const a = createRiskAnalyzer(engine, { timeoutMs: 500, initWaitMs: 20 });

    const t0 = performance.now();
    expect(await a.analyzeMessage('x')).toEqual({ status: 'unavailable' });
    expect(performance.now() - t0).toBeLessThan(400); // không chờ đến khi model nạp xong
    expect(a.getState().phase).toBe('loading');
    expect(engine.resets).toBe(0); // đang nạp thì không hủy engine

    finishLoad();
    await a.init();
    expect(a.getState().phase).toBe('ready');
    expect((await a.analyzeMessage('x')).status).toBe('ok');
    expect(init).toHaveBeenCalledTimes(1); // các lần gọi dùng chung một lần nạp
  });

  it('model nạp xong trong initWaitMs => vẫn phân tích bình thường ở lần gọi đầu', async () => {
    const init = async () => {
      await new Promise((r) => setTimeout(r, 10));
      return { loadMs: 10 };
    };
    const a = createRiskAnalyzer(fakeEngine({ init }), { timeoutMs: 500, initWaitMs: 300 });
    expect((await a.analyzeMessage('x')).status).toBe('ok');
  });

  it('initWaitMs mặc định bằng timeoutMs', async () => {
    const init = () => new Promise<{ loadMs: number }>(() => {}); // không bao giờ xong
    const a = createRiskAnalyzer(fakeEngine({ init }), { timeoutMs: 30 });
    const t0 = performance.now();
    expect(await a.analyzeMessage('x')).toEqual({ status: 'unavailable' });
    expect(performance.now() - t0).toBeLessThan(400);
  });
});

describe('tắt cảnh báo lúc model đang nạp', () => {
  /** Engine mà mỗi lần init treo tới khi bị reset, như WorkerEngine. */
  const hanging = () => {
    const rejects: Array<(e: Error) => void> = [];
    const reset = vi.fn(() => rejects.splice(0).forEach((r) => r(new Error('reset'))));
    const init = () => new Promise<never>((_, reject) => rejects.push(reject));
    return { engine: fakeEngine({ init, reset }), reset };
  };
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it('vẫn là "disabled", không chuyển thành "failed"', async () => {
    const a = createRiskAnalyzer(hanging().engine, { timeoutMs: 50 });
    void a.init();
    a.setEnabled(false);
    await settle();
    expect(a.getState().phase).toBe('disabled');
  });
  it('bật lại ngay: lần nạp cũ không phá lần nạp mới', async () => {
    const { engine, reset } = hanging();
    const a = createRiskAnalyzer(engine, { timeoutMs: 50 });
    void a.init();
    a.setEnabled(false);
    a.setEnabled(true);
    void a.init();
    await settle();
    expect(a.getState().phase).toBe('loading');
    expect(reset).toHaveBeenCalledTimes(1);
  });
});

describe('assessRisk', () => {
  const analyzerWith = (e: Partial<InferenceEngine>) =>
    createRiskAnalyzer(fakeEngine(e), { timeoutMs: 500 });

  it('benign, không URL => none', async () => {
    expect((await assessRisk(analyzerWith({}), 'hẹn 9h nhé', { outgoing: true })).level).toBe(
      'none',
    );
  });
  it('hơn 5 liên kết: link thừa không được kiểm tra và được báo lại', async () => {
    const text = 'a.top b.top c.top d.top e.top f.top'
      .split(' ')
      .map((d) => `https://${d}/x`)
      .join(' ');
    const r = await assessRisk(analyzerWith({}), text, { outgoing: false });
    expect(r.urls).toHaveLength(5);
    expect(r.skippedUrls).toBe(1);
  });
  it('model lỗi nhưng đã có cảnh báo khác: incomplete vẫn true', async () => {
    const r = await assessRisk(
      analyzerWith({
        analyzeUrl: async () => okUrl('malicious'),
        analyzeMessage: async () => {
          throw new ModelNotLoadedError('x');
        },
      }),
      'vào https://a.top/x',
      { outgoing: false },
    );
    expect(r.level).toBe('warn');
    expect(r.incomplete).toBe(true);
  });
  it('nhãn scam => warn', async () => {
    const r = await assessRisk(
      analyzerWith({ analyzeMessage: async () => okMsg('scam') }),
      'bạn đã trúng thưởng',
      {
        outgoing: false,
      },
    );
    expect(r.level).toBe('warn');
  });
  it('URL độc hại => warn, chạy model URL cho từng link', async () => {
    const analyzeUrl = vi.fn(async () => okUrl('malicious'));
    const r = await assessRisk(
      analyzerWith({ analyzeUrl }),
      'vào https://a.top/x và https://b.top/y',
      { outgoing: false },
    );
    expect(r.level).toBe('warn');
    expect(analyzeUrl).toHaveBeenCalledTimes(2);
  });
  it.each([
    'alo',
    'Hello!',
    'chào bạn',
    'alo alo!',
    '???',
    'https://google.com',
    'https://google.com nhé',
    'https://a.vn/x https://b.vn/y',
  ])('tin quá ngắn: bỏ nhãn của model tin nhắn (%s)', async (text) => {
    const a = analyzerWith({ analyzeMessage: async () => okMsg('scam') });
    const r = await assessRisk(a, text, { outgoing: false });
    expect(r.level).toBe('none');
    expect(r.message.label).toBe('benign');
  });
  it('tin chỉ có liên kết: liên kết xấu vẫn cảnh báo, model lỗi vẫn là unknown', async () => {
    const bad = analyzerWith({
      analyzeMessage: async () => okMsg('scam'),
      analyzeUrl: async () => okUrl('malicious'),
    });
    expect((await assessRisk(bad, 'https://a.top/x', { outgoing: false })).level).toBe('warn');
    const broken = analyzerWith({
      analyzeMessage: async () => {
        throw new Error('x');
      },
    });
    expect((await assessRisk(broken, 'https://a.vn', { outgoing: false })).level).toBe('unknown');
  });
  it('mọi liên kết đều tin cậy: chỉ chấm phần chữ, bỏ mức nhắc nhẹ, vẫn giữ cảnh báo mạnh', async () => {
    const mild = vi.fn(async () => ({ ...okMsg('benign'), caution: true }));
    const text = 'gửi bạn nha https://www.google.com';
    const r = await assessRisk(analyzerWith({ analyzeMessage: mild }), text, { outgoing: false });
    expect(mild).toHaveBeenCalledWith('gửi bạn nha  ');
    expect(r.message.caution).toBeUndefined();
    const strong = analyzerWith({ analyzeMessage: async () => okMsg('scam') });
    expect((await assessRisk(strong, text, { outgoing: false })).level).toBe('warn');
  });
  it.each([
    'xem link này nhé https://www.google.com https://a.top',
    'xem link này nhé http://www.google.com',
    'xem link này nhé https://google.com.a.top',
    'xem link này nhé https://www.google.com hoặc a.vip/login',
  ])('có liên kết không tin cậy: vẫn chấm nguyên tin (%s)', async (text) => {
    const analyzeMessage = vi.fn(async () => ({ ...okMsg('benign'), caution: true }));
    const r = await assessRisk(analyzerWith({ analyzeMessage }), text, { outgoing: false });
    expect(analyzeMessage).toHaveBeenCalledWith(text);
    expect(r.message.caution).toBe(true);
  });
  it('tin chỉ là lời chào: bỏ nhãn; chào kèm nội dung khác thì vẫn xét', async () => {
    const a = analyzerWith({ analyzeMessage: async () => okMsg('scam') });
    const level = async (t: string) => (await assessRisk(a, t, { outgoing: false })).level;
    for (const t of ['em chào cô ạ', 'Chào mọi người!', 'alo bạn ơi 👋', 'chào buổi sáng cả nhà'])
      expect(await level(t), t).toBe('none');
    for (const t of [
      'chào bạn nhận quà nhé',
      'chào bạn, chuyển tiền',
      'chào em 0912345678 nhé',
      'chào cả nhà https://a.top',
      'chào bạn нажми сюда',
      'mình con bạn mẹ',
    ])
      expect(await level(t), t).toBe('warn');
  });
  it('tin một từ: bỏ cả mức nhắc nhẹ', async () => {
    const a = analyzerWith({ analyzeMessage: async () => ({ ...okMsg('benign'), caution: true }) });
    const r = await assessRisk(a, 'hello', { outgoing: false });
    expect(r.message.caution).toBeUndefined();
  });
  it.each(['chuyển tiền ngay', 'vietcombank.vip/login', 'vào vietcombank.vip'])(
    'ba từ trở lên hoặc tên miền viết trần: vẫn dùng nhãn của model tin nhắn (%s)',
    async (text) => {
      const a = analyzerWith({ analyzeMessage: async () => okMsg('scam') });
      expect((await assessRisk(a, text, { outgoing: false })).level).toBe('warn');
    },
  );
  it('liên kết kèm từ hai từ trở lên: vẫn dùng nhãn của model tin nhắn', async () => {
    const a = analyzerWith({ analyzeMessage: async () => okMsg('scam') });
    const r = await assessRisk(a, 'nhận quà https://a.vn', { outgoing: false });
    expect(r.level).toBe('warn');
  });
  it('dữ liệu nhạy cảm khi gửi đi => warn (kể cả AI tắt)', async () => {
    const a = createRiskAnalyzer(fakeEngine(), { timeoutMs: 500, enabled: false });
    const r = await assessRisk(a, 'mã OTP của tôi là 123456', { outgoing: true });
    expect(r.level).toBe('warn');
    expect(r.sensitive.map((s) => s.kind)).toContain('otp');
  });
  it('tin nhận về: không chạy luật nhạy cảm', async () => {
    const r = await assessRisk(analyzerWith({}), 'mã OTP là 123456', { outgoing: false });
    expect(r.sensitive).toEqual([]);
  });
  it('AI lỗi => unknown, KHÔNG phải none (không ngầm coi là an toàn)', async () => {
    const r = await assessRisk(
      analyzerWith({
        init: async () => {
          throw new Error('x');
        },
      }),
      'chào',
      { outgoing: false },
    );
    expect(r.level).toBe('unknown');
  });
  it('model tin nhắn ok nhưng model URL lỗi => unknown', async () => {
    const r = await assessRisk(
      analyzerWith({
        analyzeUrl: async () => {
          throw new Error('x');
        },
      }),
      'xem https://a.com',
      { outgoing: false },
    );
    expect(r.level).toBe('unknown');
  });
});
