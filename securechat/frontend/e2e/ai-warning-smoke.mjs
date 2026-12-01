/**
 * Mục 2 của kịch bản demo (docs/huong-dan-demo.md): cảnh báo ngay trên máy người nhận, với model THẬT trong Chrome.
 * A gửi tin lừa đảo, tin thường, link giả, link nổi tiếng có đường dẫn; B xem dòng cảnh báo dưới bong bóng.
 * Kiểm: tin lừa đảo có cảnh báo, tin thường không, link giả có cảnh báo, link nổi tiếng không; không bao giờ có chữ "an toàn".
 *   CHROME_PATH=... APP_URL=http://localhost:5173 node e2e/ai-warning-smoke.mjs
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5173';
const PASS = 'browser-password-123';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox'],
});
const problems = [];
const step = (s) => console.log('ok -', s);
const fail = (s) => {
  throw new Error(s);
};

async function clickText(page, sel, text) {
  const h = await page.waitForFunction(
    (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t) && !e.disabled),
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
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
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
    (t) => document.querySelector('.dialog') || [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    text,
  );
  if (await p.page.$('.dialog')) await clickText(p.page, '.dialog button', 'Vẫn gửi');
}
/** Chờ bong bóng chứa `text` ở máy B, rồi chờ AI xét xong (hết thời gian chờ "chưa kiểm tra") và đọc dòng cảnh báo gắn với tin đó. */
async function notesOf(b, text) {
  await b.page.waitForFunction((t) => [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t), { timeout: 60000 }, text);
  await new Promise((r) => setTimeout(r, 4500));
  return b.page.evaluate((t) => {
    const bubble = [...document.querySelectorAll('.bubble-text')].find((e) => e.textContent === t);
    const wrap = bubble.closest('li, .msg, .message, .bubble-row') ?? bubble.parentElement.parentElement;
    return [...wrap.querySelectorAll('.risk, .risk-flag, .risk-notes li')].map((e) => e.textContent.trim());
  }, text);
}

try {
  const run = Date.now().toString(36).slice(-5);
  const a = await person('wa' + run);
  const b = await person('wb' + run);
  await a.page.type('.sidebar .search-box input', b.name.slice(0, -1));
  await clickText(a.page, '.sidebar .search-results .result-main', '@' + b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  step('A mở chat với B');
  await send(a, 'chào B');
  await b.page.waitForFunction((n) => [...document.querySelectorAll('.conv-list *')].some((e) => e.children.length === 0 && e.textContent.includes(n)), { timeout: 60000 }, a.name);
  await clickText(b.page, '.conv-list li, .conv-list button, .conv-list a', a.name);
  await b.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  step('B mở chat với A');

  const cases = [
    { t: 'Bạn đã trúng thưởng, bấm vào link này nhận quà ngay', warn: true, why: 'tin lừa đảo mẫu' },
    { t: 'Tối nay đi ăn bún chả không', warn: false, why: 'tin thường' },
    { t: 'xem tại http://vcb-xacminh.xyz/a nhé', warn: true, why: 'link giả' },
    { t: 'đọc bài này https://vnexpress.net/thoi-su/bai-bao-4567890.html nhé', warn: false, why: 'link nổi tiếng có đường dẫn' },
  ];
  const report = [];
  for (const c of cases) {
    await send(a, c.t);
    const notes = await notesOf(b, c.t);
    report.push({ ...c, notes });
    const joined = notes.join(' | ');
    if (/an toàn/i.test(joined.replace(/Cảnh báo an toàn/gi, ''))) fail(`có chữ "an toàn": ${joined}`);
    const real = notes.filter((n) => !/Chưa kiểm tra được|chưa được kiểm tra/i.test(n));
    if (notes.some((n) => /Chưa kiểm tra được|chưa được kiểm tra/i.test(n))) fail(`${c.why}: model chưa kiểm tra được (${joined})`);
    if (c.t.includes('vcb-xacminh') && notes.some((n) => /dấu hiệu lừa đảo/.test(n))) fail(`link giả: chỉ nên hiện dòng về liên kết, nhưng có: ${joined}`);
    if (c.warn && real.length === 0) fail(`${c.why}: kỳ vọng có cảnh báo nhưng không có`);
    if (!c.warn && real.length > 0) fail(`${c.why}: kỳ vọng không cảnh báo nhưng có: ${joined}`);
    step(`${c.why}: ${c.warn ? 'có' : 'không có'} cảnh báo${real.length ? ' -> ' + joined : ''}`);
  }
  console.log(JSON.stringify(report, null, 1));
  if (problems.length) {
    console.log('page problems:\n' + problems.join('\n'));
    process.exitCode = 1;
  } else console.log('ALL OK');
} catch (e) {
  console.error('FAIL:', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
