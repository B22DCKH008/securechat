/**
 * Đếm các yêu cầu /v1 mà trình duyệt gửi trong vài giây đầu sau khi TẢI LẠI trang (đã đăng nhập).
 * Mục đích: server giới hạn 20 yêu cầu mỗi giây cho mỗi người dùng, nên lúc khởi động không được bắn
 * trùng lặp hay quá sát giới hạn.
 *
 *   APP_URL=http://localhost:5175 CHROME_PATH=... node e2e/startup-requests.mjs
 *   (bản build: npm run build && VITE_PORT=5175 npx vite preview)
 *
 * In bảng "đường dẫn: số lần" và số yêu cầu lớn nhất trong một giây. Thoát mã 1 nếu có yêu cầu bị 429
 * hoặc vượt MAX_PER_SECOND (mặc định 14, chừa chỗ cho thao tác của người dùng).
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5173';
const MAX_PER_SECOND = Number(process.env.MAX_PER_SECOND ?? 14);
const WINDOW_MS = 4000;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});

async function clickText(page, sel, text) {
  const h = await page.waitForFunction(
    (s, t) =>
      [...document.querySelectorAll(s)].find(
        (e) => e.textContent.trim().includes(t) && !e.disabled,
      ),
    {},
    sel,
    text,
  );
  await h.asElement().click();
}

async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  await page.goto(BASE);
  await clickText(page, 'button', 'Chưa có tài khoản? Đăng ký');
  await page.type('input[autocomplete="username"]', name);
  await page.type('input[type="password"]', 'browser-password-123');
  await clickText(page, 'button[type="submit"]', 'Đăng ký');
  await clickText(page, 'button', 'Tôi đã lưu mã');
  await page.waitForSelector('.sidebar');
  return { page, name };
}

let code = 0;
try {
  const run = Date.now().toString(36);
  const a = await person('sra' + run);
  const b = await person('srb' + run);
  // A mở chat với B và nhắn vài tin để có hội thoại thật.
  await a.page.type('.sidebar .search-box input', b.name.slice(0, -1));
  const found = await a.page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('.sidebar .search-results .result-main')].find((e) =>
        e.textContent.includes('@' + n),
      ),
    {},
    b.name,
  );
  await found.asElement().click();
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  for (const t of ['xin chao', 'toi la A']) {
    await a.page.type('textarea[aria-label="Nhập tin nhắn"]', t);
    await a.page.keyboard.press('Enter');
    await new Promise((r) => setTimeout(r, 600));
  }
  await new Promise((r) => setTimeout(r, 2500));

  // Ghi lại mọi yêu cầu /v1 của A trong WINDOW_MS đầu sau khi tải lại.
  const cdp = await a.page.createCDPSession();
  await cdp.send('Network.enable');
  const events = [];
  let t0 = 0;
  cdp.on('Network.requestWillBeSent', (e) => {
    const u = new URL(e.request.url);
    if (!u.pathname.startsWith('/v1/')) return;
    events.push({
      t: Date.now() - t0,
      key: `${e.request.method} ${u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '{id}')}`,
    });
  });
  const statuses = [];
  cdp.on('Network.responseReceived', (e) => {
    if (e.response.status >= 400) statuses.push(`${e.response.status} ${e.response.url}`);
  });
  a.page.on('console', (m) => {
    if (m.text().startsWith('SYNCALL')) console.log(m.text().slice(0, 500));
  });
  t0 = Date.now();
  await a.page.reload();
  await a.page.waitForSelector('.sidebar');
  await new Promise((r) => setTimeout(r, WINDOW_MS));

  const counts = new Map();
  for (const e of events) counts.set(e.key, (counts.get(e.key) ?? 0) + 1);
  console.log(`Yêu cầu /v1 trong ${WINDOW_MS / 1000} giây đầu sau khi tải lại (${BASE}):`);
  for (const [k, n] of [...counts].sort((x, y) => y[1] - x[1])) {
    const at = events.filter((e) => e.key === k).map((e) => e.t);
    console.log(`  ${String(n).padStart(3)}  ${k}   (ms: ${at.join(', ')})`);
  }
  const perSec = new Map();
  for (const e of events) {
    const s = Math.floor(e.t / 1000);
    perSec.set(s, (perSec.get(s) ?? 0) + 1);
  }
  const peak = Math.max(0, ...perSec.values());
  console.log(`Tổng ${events.length} yêu cầu; nhiều nhất ${peak} yêu cầu trong một giây.`);
  if (statuses.length) {
    console.log('Phản hồi lỗi:', statuses.join('\n  '));
    code = 1;
  }
  if (peak > MAX_PER_SECOND) {
    console.log(`Vượt ${MAX_PER_SECOND} yêu cầu/giây.`);
    code = 1;
  }
  console.log(code ? 'STARTUP_FAIL' : 'STARTUP_PASS');
} catch (e) {
  console.log('STARTUP_ERROR:', e.message);
  code = 1;
} finally {
  await browser.close();
}
process.exit(code);
