/**
 * Sao lưu mã hóa đầu-cuối: B bật sao lưu, rồi đăng nhập ở một trình duyệt MỚI (kho IndexedDB trống, như
 * đổi cổng/đổi trình duyệt/xóa dữ liệu). Sau khi nhập cụm mật khẩu: lịch sử cũ hiện lại, tin mới đọc được,
 * A không thấy "mã an toàn đã thay đổi". Sai cụm mật khẩu thì báo lỗi, không khôi phục.
 *   CHROME_PATH=... APP_URL=http://localhost:5174 node e2e/backup-smoke.mjs
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5174';
const PASS = 'browser-password-123';
const PHRASE = 'cum mat khau sao luu 42';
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

async function browserCtx(name) {
  const ctx = await browser.createBrowserContext(); // kho IndexedDB riêng = một trình duyệt riêng
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(60000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('dialog', (d) => void d.accept());
  await page.goto(BASE);
  return { ctx, page, name };
}

async function register(p) {
  await clickText(p.page, 'button', 'Chưa có tài khoản? Đăng ký');
  await p.page.type('input[autocomplete="username"]', p.name);
  await p.page.type('input[type="password"]', PASS);
  await clickText(p.page, 'button[type="submit"]', 'Đăng ký');
  await clickText(p.page, 'button', 'Tôi đã lưu mã');
  await p.page.waitForSelector('.sidebar');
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
  const a = await browserCtx('ba' + run);
  const b = await browserCtx('bb' + run);
  await register(a);
  await register(b);
  await pickUser(a.page, '.sidebar', b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await send(a, 'tin cu ' + run);
  await clickText(b.page, '.conv-list a', a.name);
  await seeText(b, 'tin cu ' + run);
  await b.page.evaluate(() => {
    localStorage.setItem(`securechat.nicknames.${'x'}`, '{}');
  });
  step('A và B chat được');

  // B bật sao lưu từ lời nhắc ở cột trái
  await clickText(b.page, '.backup-nudge button', 'Bật');
  const inputs = await b.page.$$('.dialog input[type="password"]');
  await inputs[0].type(PHRASE);
  await inputs[1].type(PHRASE);
  await clickText(b.page, '.dialog button[type="submit"]', 'Bật sao lưu');
  await b.page.waitForFunction(() =>
    document.querySelector('.dialog .notice')?.textContent.includes('Lần gần nhất'),
  );
  await clickText(b.page, '.dialog button', 'Xong');
  step('B bật sao lưu; bản mã đã lên server');

  // B mở ở trình duyệt MỚI (kho trống) — trước đây đây là lúc "mất lịch sử"
  await b.ctx.close();
  const b2 = await browserCtx(b.name);
  await b2.page.type('input[autocomplete="username"]', b.name);
  await b2.page.type('input[type="password"]', PASS);
  await clickText(b2.page, 'button[type="submit"]', 'Đăng nhập');
  await b2.page.waitForFunction(() => document.body.innerText.includes('Lấy lại tin nhắn cũ'));
  await b2.page.type('.dialog input[type="password"]', 'sai mat khau roi');
  await clickText(b2.page, '.dialog button[type="submit"]', 'Lấy lại');
  await b2.page.waitForFunction(() =>
    document.body.innerText.includes('Mật khẩu sao lưu chưa đúng'),
  );
  step('trình duyệt mới: hỏi cụm mật khẩu; nhập sai thì báo lỗi');
  await b2.page.$eval('.dialog input[type="password"]', (e) => {
    e.value = '';
  });
  await b2.page.type('.dialog input[type="password"]', PHRASE);
  await clickText(b2.page, '.dialog button[type="submit"]', 'Lấy lại');
  await b2.page.waitForSelector('.sidebar');
  await b2.page.waitForFunction(() => document.body.innerText.includes('Đã lấy lại tin nhắn cũ'));
  await clickText(b2.page, '.conv-list a', a.name);
  await seeText(b2, 'tin cu ' + run);
  step('nhập đúng: khôi phục khóa + lịch sử, tin cũ hiện lại');

  await send(a, 'tin moi sau khoi phuc ' + run);
  await seeText(b2, 'tin moi sau khoi phuc ' + run);
  await send(b2, 'B tra loi tu trinh duyet moi ' + run);
  await seeText(a, 'B tra loi tu trinh duyet moi ' + run);
  const banners = await a.page.$$eval('.banner-danger', (e) => e.map((x) => x.textContent));
  if (banners.some((t) => t.includes('vừa đổi thiết bị')))
    throw new Error('A thấy cảnh báo đổi thiết bị');
  const broken = await b2.page.$$eval('.bubble-broken', (e) => e.length);
  if (broken) throw new Error(`B có ${broken} tin không đọc được`);
  step('tin mới hai chiều đọc được, A không thấy cảnh báo mã an toàn');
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
