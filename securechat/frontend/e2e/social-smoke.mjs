/**
 * Kết bạn, tìm người theo từ khóa (danh sách thả xuống), tạo nhóm từ chat 1:1 (chọn sẵn người đang chat),
 * nhóm chưa đặt tên hiện tên thành viên, tên gợi nhớ đi theo tài khoản sang thiết bị khác.
 *   CHROME_PATH=... APP_URL=http://localhost:5174 node e2e/social-smoke.mjs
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
const waitText = (page, sel, text, timeout = 45000) =>
  page.waitForFunction(
    (s, t) => [...document.querySelectorAll(s)].some((e) => e.textContent.includes(t)),
    { timeout },
    sel,
    text,
  );

async function ctx(name) {
  const c = await browser.createBrowserContext();
  const page = await c.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('dialog', (d) => void d.accept());
  await page.goto(BASE);
  return { page, name };
}
async function register(p) {
  await clickText(p.page, 'button', 'Chưa có tài khoản? Đăng ký');
  await p.page.type('input[autocomplete="username"]', p.name);
  await p.page.type('input[type="password"]', PASS);
  await clickText(p.page, 'button[type="submit"]', 'Đăng ký');
  await clickText(p.page, 'button', 'Tôi đã lưu mã');
  await p.page.waitForSelector('.sidebar');
}

try {
  const run = Date.now().toString(36).slice(-5);
  const a = await ctx('sa' + run);
  const b = await ctx('sb' + run);
  const c = await ctx('sc' + run);
  for (const p of [a, b, c]) await register(p);
  step('đăng ký 3 người');

  // --- tìm theo từ khóa nằm GIỮA tên: "b<run>" khớp "sb<run>"
  const kw = 'b' + run;
  await a.page.type('.sidebar .search-box input', kw);
  await waitText(a.page, '.sidebar .search-results', '@' + b.name);
  const listed = await a.page.$$eval('.sidebar .search-results .result-sub', (e) =>
    e.map((x) => x.textContent),
  );
  if (listed.some((t) => t.includes('@' + a.name))) throw new Error('kết quả có chính mình');
  step(`gõ "${kw}" (giữa tên) → danh sách thả xuống có @${b.name}`);

  // --- kết bạn từ danh sách
  await a.page.evaluate((n) => {
    const li = [...document.querySelectorAll('.sidebar .search-results li')].find((e) =>
      e.textContent.includes('@' + n),
    );
    li.querySelector('.friend-btn').click();
  }, b.name);
  await waitText(a.page, '.sidebar .search-results', 'Đã mời');
  step('A gửi lời mời kết bạn → hiện "Đã mời"');

  await b.page.waitForSelector('button[aria-label^="Bạn bè ("]', { timeout: 40000 });
  await b.page.click('button[aria-label^="Bạn bè"]');
  await waitText(b.page, '.friends-panel', 'Lời mời kết bạn');
  await clickText(b.page, '.friends-panel .friend-btn', 'Đồng ý');
  await waitText(b.page, '.friends-panel', 'Bạn bè (1)');
  await a.page.keyboard.press('Escape');
  await a.page.click('button[aria-label^="Bạn bè"]');
  await waitText(a.page, '.friends-panel', 'Bạn bè (1)', 40000);
  step('B thấy lời mời (có huy hiệu), đồng ý; cả hai đều thấy nhau trong Bạn bè');

  // --- mở chat 1:1 từ danh sách bạn bè, đặt tên gợi nhớ
  await clickText(a.page, '.friends-panel .result-main', b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await a.page.click('button[aria-label="Đặt tên gợi nhớ"]');
  await a.page.type('.dialog input', 'Ban B than');
  await clickText(a.page, '.dialog button', 'Lưu');
  await waitText(a.page, '.room-title h1', 'Ban B than');
  step('A mở chat 1:1 với B từ danh sách bạn bè, đặt tên gợi nhớ');

  // --- tạo nhóm từ chat 1:1: B được chọn sẵn, thêm C, không đặt tên
  await a.page.click('button[aria-label="Tạo nhóm với người này"]');
  await waitText(a.page, '.dialog .picked-list', 'Ban B than');
  await a.page.type('.dialog .search-box input', c.name.slice(1));
  await clickText(a.page, '.dialog .search-results .result-main', '@' + c.name);
  await waitText(a.page, '.dialog .picked-list', c.name);
  await clickText(a.page, '.dialog button[type="submit"]', 'Tạo nhóm');
  await a.page.waitForFunction(
    (n) => document.querySelector('.room-title h1')?.textContent.includes(n),
    {},
    c.name,
  );
  const title = await a.page.$eval('.room-title h1', (e) => e.textContent);
  if (!title.includes('Ban B than') || !title.includes(c.name))
    throw new Error('tên nhóm mặc định sai: ' + title);
  const ellipsis = await a.page.$eval('.room-title h1', (e) => getComputedStyle(e).textOverflow);
  if (ellipsis !== 'ellipsis') throw new Error('tên dài không cắt bằng "..."');
  step(`tạo nhóm từ chat 1:1 (B chọn sẵn) + C, không đặt tên → hiện "${title}"`);

  await waitText(c.page, '.conv-list', b.name, 40000);
  step('C thấy nhóm chưa đặt tên, hiện theo tên thành viên');

  // --- tên gợi nhớ theo tài khoản: A đăng nhập ở trình duyệt khác vẫn thấy
  const a2 = await ctx(a.name);
  await a2.page.type('input[autocomplete="username"]', a.name);
  await a2.page.type('input[type="password"]', PASS);
  await clickText(a2.page, 'button[type="submit"]', 'Đăng nhập');
  await a2.page.waitForSelector('.sidebar');
  await waitText(a2.page, '.conv-list', 'Ban B than');
  step('A đăng nhập ở trình duyệt khác: tên gợi nhớ "Ban B than" vẫn hiện');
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
