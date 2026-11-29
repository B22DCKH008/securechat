/**
 * Ảnh đại diện + danh sách chat kiểu WhatsApp: tin mới nhất hiện ngay ở danh sách (chưa cần mở), kèm số
 * tin chưa đọc; mở cuộc trò chuyện thì số đó biến mất; cuộc trò chuyện có tin mới lên đầu.
 *   CHROME_PATH=... APP_URL=http://localhost:5174 node e2e/inbox-smoke.mjs
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5174';
const PASS = 'browser-password-123';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
const problems = [];
const step = (s) => console.log('ok -', s);

/** PNG 300x200 một màu, tạo tại chỗ (không cần file mẫu). */
function samplePng() {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const w = 300;
  const h = 200;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 120)]);
  const file = join(mkdtempSync(join(tmpdir(), 'sc-avatar-')), 'me.png');
  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
  return file;
}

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
async function pickUser(page, scope, name) {
  await page.type(`${scope} .search-box input`, name.slice(0, -1));
  await clickText(page, `${scope} .search-results .result-main`, '@' + name);
}
async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name} console.error: ${m.text().slice(0, 160)}`);
  });
  page.on('dialog', (d) => void d.accept());
  await page.goto(BASE);
  await clickText(page, 'button', 'Chưa có tài khoản? Đăng ký');
  await page.type('input[autocomplete="username"]', name);
  await page.type('input[type="password"]', PASS);
  await clickText(page, 'button[type="submit"]', 'Đăng ký');
  await clickText(page, 'button', 'Tôi đã lưu mã');
  await page.waitForSelector('.sidebar');
  return { page, name };
}
async function send(p, text) {
  await p.page.type('textarea[aria-label="Nhập tin nhắn"]', text);
  await p.page.keyboard.press('Enter');
  await p.page.waitForFunction(
    (t) =>
      document.querySelector('.dialog') ||
      [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    text,
  );
  if (await p.page.$('.dialog')) await clickText(p.page, '.dialog button', 'Vẫn gửi');
}
const row = (p, name) =>
  p.page.evaluate((n) => {
    const a = [...document.querySelectorAll('.conv-list a')].find((e) =>
      e.querySelector('.conv-name')?.textContent.includes(n),
    );
    if (!a) return null;
    return {
      sub: a.querySelector('.conv-sub')?.textContent ?? '',
      badge: a.querySelector('.unread-badge')?.textContent ?? '',
      time: a.querySelector('.conv-time')?.textContent ?? '',
      photo: !!a.querySelector('.avatar img'),
      index: [...document.querySelectorAll('.conv-list a')].indexOf(a),
    };
  }, name);

try {
  const run = Date.now().toString(36).slice(-5);
  const a = await person('ia' + run);
  const b = await person('ib' + run);
  const c = await person('ic' + run);
  step('đăng ký 3 người');

  // --- A đổi ảnh đại diện
  await a.page.click('button[aria-label="Tài khoản và giao diện"]');
  const input = await a.page.waitForSelector('input[aria-label="Chọn ảnh đại diện"]');
  await input.uploadFile(samplePng());
  await a.page.waitForSelector('button.photo-btn .avatar img');
  await a.page.keyboard.press('Escape');
  step('A đổi ảnh đại diện; nút tài khoản hiện ảnh mới');

  // --- B có 2 cuộc trò chuyện: với C (cũ hơn) rồi A nhắn 2 tin
  await pickUser(c.page, '.sidebar', b.name);
  await c.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await send(c, 'tin tu C ' + run);
  await pickUser(a.page, '.sidebar', b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await send(a, 'tin thu nhat ' + run);
  await send(a, 'tin moi nhat ' + run);

  await b.page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('.conv-list a')].some(
        (e) => e.textContent.includes(n) && e.querySelector('.unread-badge')?.textContent === '2',
      ),
    {},
    a.name,
  );
  const r = await row(b, a.name);
  if (!r.sub.includes('tin moi nhat ' + run)) throw new Error('không hiện tin mới nhất: ' + r.sub);
  if (!/^\d{2}:\d{2}$/.test(r.time)) throw new Error('giờ sai: ' + r.time);
  if (r.index !== 0) throw new Error('cuộc trò chuyện có tin mới không lên đầu');
  const rc = await row(b, c.name);
  if (rc?.badge !== '1' || !rc.sub.includes('tin tu C')) throw new Error('hàng của C sai: ' + JSON.stringify(rc));
  step(`B chưa mở chat: hàng của A hiện "${r.sub}", ${r.time}, huy hiệu ${r.badge}, đứng đầu danh sách`);

  await b.page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('.conv-list a')].some(
        (e) => e.textContent.includes(n) && e.querySelector('.avatar img'),
      ),
    {},
    a.name,
  );
  step('B thấy ảnh đại diện của A ở danh sách chat');

  // --- mở chat thì hết "chưa đọc"; hàng của C vẫn còn 1
  await clickText(b.page, '.conv-list a', a.name);
  await b.page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('.conv-list a')].some(
        (e) => e.textContent.includes(n) && !e.querySelector('.unread-badge'),
      ),
    {},
    a.name,
  );
  if ((await row(b, c.name))?.badge !== '1') throw new Error('mở chat A làm mất số chưa đọc của C');
  step('B mở chat với A: số chưa đọc của A biến mất, của C vẫn còn');

  // --- B trả lời: phía A hiện "Bạn: ..." khi A ở cuộc khác
  await send(b, 'B tra loi ' + run);
  await a.page.waitForFunction(
    (t) => [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    'B tra loi ' + run,
  );
  const mine = await row(b, a.name);
  if (!mine.sub.startsWith('Bạn: B tra loi')) throw new Error('tin của mình không có "Bạn:": ' + mine.sub);
  step(`tin của chính mình hiện "${mine.sub}"`);
} catch (e) {
  problems.push('FAILED: ' + (e?.stack ?? e));
} finally {
  await browser.close();
}
const real = problems.filter((p) => !/WebSocket connection to/.test(p));
if (real.length) {
  console.log('\nproblems:\n' + real.join('\n'));
  process.exit(1);
}
console.log('\nALL OK');
