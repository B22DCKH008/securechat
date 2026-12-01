/**
 * Nấc 2 (THÍ NGHIỆM): đo e5-small (đã cắt từ vựng + int8) trong CHROME THẬT, không nằm trong `npm test`.
 * Kiểm tra điều kiện 3 và 5 của ml/model_card.md mục 7.4:
 *   - p95 không quá 500 ms mỗi lần phân tích khi giả lập CPU chậm 6 lần; model chạy trong Web Worker và không có tác vụ dài
 *     (trên 50 ms) trên luồng chính;
 *   - nạp lần đầu không quá 45 giây với mạng giả lập 9 Mbps xuống, RTT 60 ms (gần preset Fast 4G của DevTools), không bộ nhớ đệm.
 * Mỗi lần phân tích = chuẩn hóa NFKC + tách token (@huggingface/tokenizers) + chạy ONNX (onnxruntime-web/wasm, 1 luồng như ứng
 * dụng) + mean pooling. Chưa gồm lớp phân loại (vài phép nhân, không đáng kể).
 *
 *   1. ml: python -X utf8 scripts/e5_prepare.py && python -X utf8 scripts/e5_export_fixtures.py
 *   2. frontend: npm i --no-save puppeteer-core@23.11.1 @huggingface/tokenizers@0.2.0
 *   3. CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node e2e/e5-bench.mjs
 */
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { coreSource, createNodeE5 } from './e5-core.mjs';

const E5_DIR = resolve(process.env.E5_DIR ?? '../ml/models/e5_work/out');
const ORT_DIR = resolve('node_modules/onnxruntime-web/dist');
const TOK_FILE = resolve('node_modules/@huggingface/tokenizers/dist/tokenizers.min.mjs');
const PORT = Number(process.env.PORT ?? 5199);
const N_TEXTS = 100;
const MODEL = process.env.E5_MODEL ?? 'model_int8.onnx'; // biến thể: model_int8_L12_fused.onnx, model_int8_L6_fused.onnx...
const MAXLEN = Number(process.env.E5_MAXLEN ?? 128);
const QUICK = process.env.BENCH_QUICK === '1'; // chỉ đo máy thường + đối chứng CPU 6x trên luồng chính

// Câu mẫu đo độ trễ: lấy từ mẫu đối chiếu (văn bản train + chuỗi tự tạo), trải đều độ dài.
const fx = JSON.parse(readFileSync(join(E5_DIR, 'parity_fixtures.json'), 'utf8'));
const pool = fx.tokenizer_cases.map((c) => c.text).filter((t) => t.trim().length > 0);
const texts = Array.from({ length: N_TEXTS }, (_, i) => pool[Math.floor((i * pool.length) / N_TEXTS)]);

const CORE_SRC = coreSource(MAXLEN); // cùng mã với Node (e2e/e5-core.mjs)


const WORKER = `
import { init, measure } from '/core.mjs';
self.onmessage = async (ev) => {
  try {
    const t0 = performance.now();
    const dec = new TextDecoder();
    let { tj, tc, bytes } = ev.data;
    if (ev.data.fetchSelf) {  // như ứng dụng thật: Worker tự tải model, luồng chính không đụng tới dữ liệu
      [tj, tc, bytes] = await Promise.all(['tokenizer.json', 'tokenizer_config.json', ev.data.model].map((f) => fetch('/e5/' + f).then((r) => r.arrayBuffer())));
    }
    await init(JSON.parse(dec.decode(tj)), JSON.parse(dec.decode(tc)), bytes);
    const initMs = performance.now() - t0;
    self.postMessage({ initMs, ...(await measure(ev.data.texts)) });
  } catch (e) { self.postMessage({ error: String((e && e.stack) || e) }); }
};`;

// Tải file ở luồng chính (để giả lập mạng chắc chắn áp dụng), rồi chuyển cho Worker. mode 'main' = chạy luôn trên luồng chính
// (chỉ để đối chứng xem giả lập CPU chậm có áp dụng cho Worker không).
const PAGE = `<!doctype html><meta charset="utf-8"><title>e5 bench</title><body>
<script type="module">
  window.MODEL = new URLSearchParams(location.search).get('m');
  let longTasks = 0, longest = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { longTasks++; longest = Math.max(longest, e.duration); } })
    .observe({ type: 'longtask', buffered: true });
  window.embedAllMain = async (texts) => {
    const [tj, tc, bytes] = await Promise.all([
      fetch('/e5/tokenizer.json').then((r) => r.json()),
      fetch('/e5/tokenizer_config.json').then((r) => r.json()),
      fetch('/e5/' + window.MODEL).then((r) => r.arrayBuffer()),
    ]);
    const core = await import('/core.mjs');
    await core.init(tj, tc, bytes);
    return core.embedAll(texts);
  };
  window.runBench = async (texts, mode) => {
    if (mode === 'worker-fetch') {
      longTasks = 0; longest = 0;
      const r = await new Promise((ok, fail) => {
        const w = new Worker('/worker.mjs', { type: 'module' });
        w.onmessage = (e) => ok(e.data);
        w.onerror = (e) => fail(e.message || 'worker error');
        w.postMessage({ texts, fetchSelf: true, model: window.MODEL });
      });
      return { downloadMs: 0, ...r, mainThreadLongTasks: longTasks, mainThreadLongestMs: longest };
    }
    const t0 = performance.now();
    const [tj, tc, bytes] = await Promise.all([
      fetch('/e5/tokenizer.json').then((r) => r.arrayBuffer()),
      fetch('/e5/tokenizer_config.json').then((r) => r.arrayBuffer()),
      fetch('/e5/' + window.MODEL).then((r) => r.arrayBuffer()),
    ]);
    const downloadMs = performance.now() - t0;
    longTasks = 0; longest = 0;
    if (mode === 'main') {
      const core = await import('/core.mjs');
      const dec = new TextDecoder();
      const s = performance.now(); await core.init(JSON.parse(dec.decode(tj)), JSON.parse(dec.decode(tc)), bytes); const initMs = performance.now() - s;
      const r = await core.measure(texts);
      return { downloadMs, initMs, ...r, mainThreadLongTasks: longTasks, mainThreadLongestMs: longest };
    }
    const r = await new Promise((ok, fail) => {
      const w = new Worker('/worker.mjs', { type: 'module' });
      w.onmessage = (e) => ok(e.data);
      w.onerror = (e) => fail(e.message || 'worker error');
      w.postMessage({ texts, tj, tc, bytes }, [tj, tc, bytes]);
    });
    return { downloadMs, ...r, mainThreadLongTasks: longTasks, mainThreadLongestMs: longest };
  };
</script>`;

const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.onnx': 'application/octet-stream' };
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const send = (body, type) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  try {
    if (url === '/') return send(PAGE, 'text/html; charset=utf-8');
    if (url === '/worker.mjs') return send(WORKER, 'text/javascript');
    if (url === '/core.mjs') return send(CORE_SRC, 'text/javascript');
    if (url === '/tok/tokenizers.min.mjs') return send(readFileSync(TOK_FILE), 'text/javascript');
    const [dir, base] = url.startsWith('/ort/') ? [ORT_DIR, url.slice(5)] : url.startsWith('/e5/') ? [E5_DIR, url.slice(4)] : [null, null];
    if (dir && base && !base.includes('..')) return send(readFileSync(join(dir, base)), TYPES[extname(base)] ?? 'application/octet-stream');
  } catch { /* rơi xuống 404 */ }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const BASE = `http://localhost:${PORT}/`;

const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((q / 100) * s.length))]; };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const sizeMb = [MODEL, 'tokenizer.json', 'tokenizer_config.json'].reduce((s, f) => s + statSync(join(E5_DIR, f)).size, 0) / 1e6;

async function run(label, { cpu, net, mode = 'worker' }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(600_000);
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: (9e6 / 8), uploadThroughput: (1.5e6 / 8) });
  // Lệnh giả lập CPU gửi cho trang KHÔNG áp lên Worker (đo được: tỉ lệ 1,0x), nên gửi thêm cho từng Worker khi nó được tạo.
  const workerThrottled = [];
  page.on('workercreated', (w) => {
    if (cpu > 1) workerThrottled.push(w.client.send('Emulation.setCPUThrottlingRate', { rate: cpu }).then(() => true, () => false));
  });
  await page.goto(BASE + '?m=' + encodeURIComponent(MODEL));
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const r = await page.evaluate((t, m) => window.runBench(t, m), texts, mode);
  r.workerThrottled = (await Promise.all(workerThrottled)).every(Boolean) && workerThrottled.length > 0;
  await ctx.close();
  if (r.error) throw new Error(`${label}: ${r.error}`);
  const out = {
    label, mode, cpuThrottle: cpu, network: net ? '9 Mbps / RTT 60 ms' : 'không giới hạn',
    loadSec: +((r.downloadMs + r.initMs) / 1000).toFixed(1), downloadSec: +(r.downloadMs / 1000).toFixed(1), initSec: +(r.initMs / 1000).toFixed(1),
    firstCallMs: Math.round(r.firstCallMs), p50Ms: Math.round(pct(r.lat, 50)), p95Ms: Math.round(pct(r.lat, 95)), maxMs: Math.round(Math.max(...r.lat)),
    meanTokens: +(r.lens.reduce((a, b) => a + b, 0) / r.lens.length).toFixed(1), mainThreadLongTasks: r.mainThreadLongTasks,
    mainThreadLongestMs: Math.round(r.mainThreadLongestMs), workerThrottled: mode === 'worker' && cpu > 1 ? r.workerThrottled : undefined,
  };
  console.log(JSON.stringify(out));
  return out;
}

async function parity() {
  // Đối chiếu: embedding trong Chrome so với Node (cùng lõi), trên 200 câu của mẫu đối chiếu.
  const pt = fx.embedding_cases.map((c) => c.text);
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(600_000);
  await page.goto(BASE + '?m=' + encodeURIComponent(MODEL));
  const chrome = await page.evaluate((t) => window.embedAllMain(t), pt);
  await ctx.close();
  const node = await createNodeE5({ dir: E5_DIR, model: MODEL, maxlen: MAXLEN });
  let maxDiff = 0, identical = 0;
  for (let i = 0; i < pt.length; i++) {
    const v = (await node.embed(pt[i])).v;
    let same = true;
    for (let j = 0; j < v.length; j++) { const d = Math.abs(v[j] - chrome[i][j]); maxDiff = Math.max(maxDiff, d); if (d !== 0) same = false; }
    if (same) identical++;
  }
  console.log(`đối chiếu Chrome và Node: ${identical}/${pt.length} câu trùng từng bit; lệch tối đa ${maxDiff.toExponential(2)}`);
  return maxDiff;
}

try {
  if (process.env.BENCH_PARITY === '1') {
    const d = await parity();
    console.log(d <= 1e-6 ? 'E5_BROWSER_PARITY_PASS' : 'E5_BROWSER_PARITY_FAIL');
    process.exitCode = d <= 1e-6 ? 0 : 1;
  } else {
  console.log(`model ${MODEL}, tối đa ${MAXLEN} token; tổng dung lượng tải: ${sizeMb.toFixed(1)} MB; ${N_TEXTS} câu đo`);
  const fast = await run('máy thường', { cpu: 1, net: false });
  const slow = QUICK ? { ...fast, loadSec: NaN, mainThreadLongTasks: 0 } : await run('CPU chậm 6 lần + mạng 9 Mbps', { cpu: 6, net: true });
  const slowMain = await run('đối chứng: CPU chậm 6 lần, chạy trên luồng chính', { cpu: 6, net: false, mode: 'main' });
  const ratio = slow.p50Ms / Math.max(fast.p50Ms, 1);
  console.log(`tỉ lệ chậm đi (Worker, CPU 6x so với thường): ${ratio.toFixed(1)}x; luồng chính đối chứng p95 ${slowMain.p95Ms} ms`);
  if (ratio < 2) console.log('CẢNH BÁO: giả lập CPU chậm có vẻ không áp dụng cho Worker: dùng số đối chứng trên luồng chính cho điều kiện 3.');
  const p95ForCriterion = ratio < 2 ? slowMain.p95Ms : slow.p95Ms;
  // Tác vụ dài trên luồng chính: đo ở lần Worker tự tải model (như ứng dụng), CPU chậm 6 lần. Ở lần đo mạng chậm, trang đo tự tải
  // ở luồng chính để giả lập mạng chắc chắn áp dụng, nên tác vụ dài ở lần đó là do cách đo, không phải do model.
  const appLike = await run('như ứng dụng: Worker tự tải, CPU chậm 6 lần', { cpu: 6, net: false, mode: 'worker-fetch' });
  const ok3 = p95ForCriterion <= 500 && appLike.mainThreadLongTasks === 0 && fast.mainThreadLongTasks === 0;
  const ok5 = slow.loadSec <= 45;
  console.log(`điều kiện 3 (p95 ≤ 500 ms ở CPU 6x, không tác vụ dài trên luồng chính): ${ok3 ? 'ĐẠT' : 'KHÔNG ĐẠT'}`);
  console.log(`điều kiện 5 (nạp lần đầu ≤ 45 s ở mạng 9 Mbps): ${ok5 ? 'ĐẠT' : 'KHÔNG ĐẠT'}`);
  console.log(ok3 && ok5 ? 'E5_BENCH_PASS' : 'E5_BENCH_FAIL');
  }
} finally {
  await browser.close();
  server.close();
}
