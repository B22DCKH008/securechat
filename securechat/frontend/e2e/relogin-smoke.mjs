/**
 * Đăng xuất rồi đăng nhập lại trên CÙNG trình duyệt: khóa Signal phải được giữ, nên tin mới gửi sau đó
 * vẫn đọc được và người kia không thấy cảnh báo "mã an toàn đã thay đổi".
 *   CHROME_PATH=... APP_URL=http://localhost:5174 node e2e/relogin-smoke.mjs
 */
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

/** Gõ một phần tên vào ô tìm kiếm (trong `scope`) rồi chọn đúng người trong danh sách thả xuống. */
async function pickUser(page, scope, name) {
  await page.type(`${scope} .search-box input`, name.slice(0, -1));
  const h = await page.waitForFunction(
    (sc, n) =>
      [...document.querySelectorAll(`${sc} .search-results .result-main`)].find((e) =>
        e.textContent.includes('@' + n),
      ),
    {},
    scope,
    name,
  );
  await h.asElement().click();
}

async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  await page.goto(BASE);
  await clickText(page, 'button', 'Chưa có tài khoản? Đăng ký');
  await page.type('input[autocomplete="username"]', name);
  await page.type('input[type="password"]', PASS);
  await clickText(page, 'button[type="submit"]', 'Đăng ký');
  await clickText(page, 'button', 'Tôi đã lưu mã');
  await page.waitForSelector('.sidebar');
  return { page, name };
}

const seeText = (p, t) =>
  p.page.waitForFunction(
    (x) => [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === x),
    {},
    t,
  );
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
  await seeText(p, text);
}

try {
  const run = Date.now().toString(36).slice(-6);
  const a = await person('ra' + run);
  const b = await person('rb' + run);
  await pickUser(a.page, '.sidebar', b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await send(a, 'truoc ' + run);
  await clickText(b.page, '.conv-list a', a.name);
  await seeText(b, 'truoc ' + run);
  step('A và B chat được');

  // B đăng xuất thường rồi đăng nhập lại
  await b.page.click('button[aria-label="Tài khoản và giao diện"]');
  await clickText(b.page, '.menu-item', 'Đăng xuất');
  await b.page.waitForSelector('input[autocomplete="username"]');
  await b.page.type('input[autocomplete="username"]', b.name);
  await b.page.type('input[type="password"]', PASS);
  await clickText(b.page, 'button[type="submit"]', 'Đăng nhập');
  await b.page.waitForSelector('.sidebar');
  step('B đăng xuất rồi đăng nhập lại trên cùng trình duyệt');

  await send(a, 'sau khi dang nhap lai ' + run);
  await clickText(b.page, '.conv-list a', a.name);
  await seeText(b, 'sau khi dang nhap lai ' + run);
  await seeText(b, 'truoc ' + run); // lịch sử cũ vẫn còn
  const broken = await b.page.$$eval('.bubble-broken', (e) => e.length);
  if (broken) throw new Error(`B có ${broken} tin không đọc được`);
  step('B đọc được tin mới gửi sau khi đăng nhập lại, lịch sử cũ vẫn còn');

  await send(b, 'B tra loi ' + run);
  await seeText(a, 'B tra loi ' + run);
  const banners = await a.page.$$eval('.banner-danger', (e) => e.map((x) => x.textContent));
  if (banners.some((t) => t.includes('vừa đổi thiết bị')))
    throw new Error('A thấy cảnh báo đổi thiết bị');
  step('A nhận được trả lời của B, không có cảnh báo mã an toàn');
} catch (e) {
  problems.push('FAILED: ' + (e?.stack ?? e));
} finally {
  await browser.close();
}
if (problems.length) {
  console.log('\nproblems:\n' + problems.join('\n'));
  process.exit(1);
}
console.log('\nALL OK');
