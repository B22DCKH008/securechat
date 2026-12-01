/**
 * Kiểm tra trong TRÌNH DUYỆT THẬT (không nằm trong `npm test`): hai người dùng cô lập, bản build
 * production, Signal + ảnh + reaction + tải lại trang, và quét mọi request/frame gửi đi.
 * (Mã an toàn không còn nút riêng trong giao diện nên không đối chiếu ở đây.)
 *
 *   1. docker compose -f docker-compose.yml -f compose.media.yml up -d --build
 *   2. cd frontend && npm run build && npx vite preview --port 5173 --strictPort
 *      (đổi backend bằng VITE_BACKEND; origin phải khớp S3_CORS_ORIGINS)
 *   3. npm install --no-save puppeteer-core@23.11.1
 *      CHROME_PATH=/usr/bin/google-chrome node e2e/browser-smoke.mjs
 */
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

/** Ảnh PNG 40x40 một màu, tạo tại chỗ. */
function samplePng() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(40, 0);
  header.writeUInt32BE(40, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(120, 90)]);
  const file = join(mkdtempSync(join(tmpdir(), 'sc-smoke-')), 'pic.png');
  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.concat(Array(40).fill(row)))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
  return file;
}

const BASE = process.env.APP_URL ?? 'http://localhost:5173';
// MARKER cố định được (vd. để chạy scripts/scan-plaintext.sh sau đó); mặc định sinh theo thời gian.
const MARKER = process.env.MARKER ?? 'BROWSERMARK' + Date.now();
// Tùy chọn: Bob dùng giao diện nối backend khác (APP_URL_B), để tin đi giữa hai máy chủ (Kafka khi chạy đầy đủ).
const BASE_B = process.env.APP_URL_B ?? BASE;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
const problems = [];
const sentWire = [];
const step = (s) => console.log('ok -', s);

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

async function person(name, base = BASE) {
  const ctx = await browser.createBrowserContext(); // separate storage = separate device
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (['error', 'warn'].includes(m.type()))
      problems.push(`${name} console.${m.type()}: ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`${name} HTTP ${r.status()} ${r.url().replace(BASE, '')}`);
  });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  cdp.on('Network.webSocketFrameSent', (e) => sentWire.push(e.response.payloadData));
  cdp.on('Network.requestWillBeSent', (e) =>
    sentWire.push(e.request.url + (e.request.postData ?? '')),
  );
  await page.goto(base);
  await clickText(page, 'button', 'Chưa có tài khoản? Đăng ký');
  await page.type('input[autocomplete="username"]', name);
  await page.type('input[type="password"]', 'browser-password-123');
  await clickText(page, 'button[type="submit"]', 'Đăng ký');
  // Đăng ký xong hiện mã khôi phục đúng một lần: xác nhận đã lưu rồi vào ứng dụng.
  await clickText(page, 'button', 'Tôi đã lưu mã');
  await page.waitForSelector('.sidebar');
  return { page, name };
}

const seeText = (p, text) =>
  p.page.waitForFunction(
    (t) => [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    text,
  );

async function send(p, text) {
  await p.page.type('textarea[aria-label="Nhập tin nhắn"]', text);
  await p.page.keyboard.press('Enter');
  // the on-device AI may ask for confirmation
  await p.page.waitForFunction(
    (t) =>
      document.querySelector('.dialog') ||
      [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    text,
  );
  if (await p.page.$('.dialog')) await clickText(p.page, '.dialog button', 'Vẫn gửi');
  await seeText(p, text);
}

const dangerBanners = (p) =>
  p.page.$$eval('.banner-danger', (els) => els.map((e) => e.textContent));

try {
  const run = Date.now().toString(36);
  const alice = await person('bra' + run);
  const bob = await person('brb' + run, BASE_B);
  step('đăng ký hai người dùng; sinh khóa Signal trong trình duyệt');
  const dbs = await alice.page.evaluate(async () =>
    (await indexedDB.databases()).map((d) => d.name),
  );
  if (!dbs.some((n) => n.startsWith('securechat-signal-')))
    throw new Error('không thấy kho khóa Signal: ' + dbs);

  await alice.page.type('.sidebar .search-box input', bob.name.slice(0, -1));
  const found = await alice.page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('.sidebar .search-results .result-main')].find((e) =>
        e.textContent.includes('@' + n),
      ),
    {},
    bob.name,
  );
  await found.asElement().click();
  await alice.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  const hello = `xin chao ${MARKER}`;
  await send(alice, hello);
  await bob.page.waitForSelector('.conv-list a');
  await bob.page.click('.conv-list a');
  await seeText(bob, hello);
  step('bob giải mã được tin mở phiên');
  const reply = `tra loi ${MARKER}`;
  await send(bob, reply);
  await seeText(alice, reply);
  step('trả lời hai chiều qua ratchet');

  const red = [...(await dangerBanners(alice)), ...(await dangerBanners(bob))];
  if (red.length) throw new Error('banner đỏ: ' + red);

  const input = await alice.page.$('input[type="file"]');
  await input.uploadFile(samplePng());
  await clickText(alice.page, 'button[type="submit"]', ''); // file chọn xong chờ bấm Gửi
  await bob.page.waitForFunction(() => {
    const i = document.querySelector('img.bubble-media');
    return i && i.complete && i.naturalWidth === 40;
  });
  step('gửi ảnh: upload và tải cross-origin (CORS thật), bob giải mã và hiển thị 40px');

  const addButtons = await bob.page.$$('button[aria-label="Thả cảm xúc"]');
  await addButtons[0].click();
  await clickText(bob.page, '.reaction-picker button', '👍');
  await alice.page.waitForSelector('button[aria-label="👍 1"]');
  step('reaction hiện trên máy alice');

  await bob.page.reload();
  await bob.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await seeText(bob, hello);
  const after = `sau khi tai lai ${MARKER}`;
  await send(alice, after);
  await seeText(bob, after);
  await send(bob, `bob van gui duoc ${MARKER}`);
  await seeText(alice, `bob van gui duoc ${MARKER}`);
  step('tải lại trang: khóa và phiên còn trong IndexedDB, chat tiếp được');

  const wire = sentWire.join('\n');
  const leaked = [MARKER, Buffer.from(MARKER).toString('base64').slice(0, 20)].filter((m) =>
    wire.includes(m),
  );
  if (leaked.length) throw new Error('plaintext xuất hiện trên đường gửi đi');
  if (!wire.includes('signal-v1') || !wire.includes('"ciphertext"'))
    throw new Error('không bắt được frame gửi đi');
  step(`quét ${sentWire.length} request/frame trình duyệt gửi đi: không thấy plaintext`);
  console.log('BROWSER_PASS');
} catch (e) {
  console.log('BROWSER_FAIL:', e.message);
  for (const ctx of browser.browserContexts())
    for (const p of await ctx.pages())
      if (p.url().startsWith(BASE))
        console.log(
          '  page:',
          (await p.evaluate(() => document.body.innerText)).slice(0, 400).replace(/\n/g, ' | '),
        );
  process.exitCode = 1;
} finally {
  console.log(
    'console/page problems:',
    problems.length ? '\n  ' + [...new Set(problems)].slice(0, 15).join('\n  ') : 'none',
  );
  await browser.close();
}
