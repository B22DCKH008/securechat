/**
 * Chạy trang /bench trong Chrome thật và in tóm tắt (không cần bấm tay). Không nằm trong `npm test`.
 *
 *   CHROME_PATH=... APP_URL=http://localhost:5173 node e2e/bench-run.mjs
 *   MODE=main-thread CPU=6 node e2e/bench-run.mjs   # bỏ Web Worker + giả lập CPU chậm 6 lần
 *
 * VÌ SAO có chế độ main-thread: giả lập CPU chậm của Chrome (CDP và DevTools) KHÔNG áp dụng cho Web Worker (đã đo trong Nấc 2: tỉ lệ chậm
 * 1,0 lần). Khi model chạy trong Worker, con số "CPU chậm 6 lần" vì thế thực ra là số của máy thường. Bỏ Worker để model chạy trên luồng
 * chính thì giả lập mới áp dụng; đó là cận trên bi quan (thiết bị chậm 6 lần chạy trong Worker) cho độ trễ mỗi lần phân tích.
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5173';
const MODE = process.env.MODE ?? 'worker'; // worker | main-thread
const CPU = Number(process.env.CPU ?? 1);
const OUT = process.env.OUT; // đường dẫn lưu báo cáo JSON (tùy chọn)

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
try {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(900_000);
  await page.evaluateOnNewDocument((mode) => {
    if (mode === 'main-thread') delete window.Worker;
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => {
      if (b instanceof Blob && b.type === 'application/json') window.__benchBlob = b;
      return orig(b);
    };
  }, MODE);
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.goto(`${BASE}/bench`);
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Chạy đo') && !b.disabled));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Chạy đo')).click());
  // Chờ cả hai pha (đo chính, rồi bật/tắt AI) xong: nút "Chạy đo" hoạt động lại và có nút tải báo cáo.
  await page.waitForFunction(() => {
    const bs = [...document.querySelectorAll('button')];
    const run = bs.find((b) => /Chạy đo|Đo lại/.test(b.textContent));
    return bs.some((b) => b.textContent.includes('Tải báo cáo JSON')) && run && !run.disabled;
  });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Tải báo cáo JSON')).click());
  const text = await page.evaluate(() => window.__benchBlob.text());
  const r = JSON.parse(text);
  if (OUT) (await import('node:fs')).writeFileSync(OUT, JSON.stringify(r, null, 2));
  console.log(`chế độ ${MODE}, CPU chậm ${CPU}x | workerAvailable=${r.workerAvailable} | model tin nhắn ${r.meta.messageVersion} (${(r.meta.modelBytes / 1e6).toFixed(2)} MB), nạp trong engine ${Math.round(r.meta.engineLoadMs)} ms`);
  console.log(`nạp lần đầu ${Math.round(r.coldLoadMs)} ms | không ra kết quả ok: ${r.notOkTotal} | p95 tệ nhất ${r.worstP95Ms.toFixed(1)} ms | tác vụ dài >50ms trên luồng chính: ${JSON.stringify(r.longTasks)}`);
  console.log('lần gọi đầu (ms):', JSON.stringify(r.firstCallMs));
  for (const c of r.cases) console.log(`  ${c.kind.padEnd(8)} ${c.name.padEnd(34)} p50 ${c.stats.p50.toFixed(1)} ms, p95 ${c.stats.p95.toFixed(1)} ms, max ${c.stats.max.toFixed(1)} ms, không ok ${c.notOk}`);
  for (const o of r.onOff ?? []) console.log('  bật/tắt:', JSON.stringify(o).slice(0, 400));
} finally {
  await browser.close();
}
