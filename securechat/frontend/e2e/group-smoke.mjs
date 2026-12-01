/**
 * Group chat trong TRÌNH DUYỆT THẬT (không nằm trong `npm test`): ba người dùng cô lập (mỗi người một
 * browser context = một thiết bị), backend thật. Kiểm tra cả 1:1 để chắc chắn không bị ảnh hưởng.
 *
 *   1. backend chạy (docker compose ...), frontend dev/preview ở APP_URL (mặc định :5174)
 *   2. npm install --no-save puppeteer-core@23.11.1
 *   3. CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node e2e/group-smoke.mjs
 *   4. Chéo hai backend: APP_URL=http://localhost:5173 APP_URL_B=http://localhost:5174 (B, C, D ở backend-b)
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.APP_URL ?? 'http://localhost:5174';
// Tùy chọn: người B, C, D dùng giao diện nối BACKEND KHÁC (vd. APP_URL_B=http://localhost:5174 -> backend-b :8082),
// nên tin giữa A và các người còn lại phải đi qua kênh giao tin giữa hai máy chủ (Kafka khi chạy đầy đủ).
const BASE_B = process.env.APP_URL_B ?? BASE;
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

async function person(name, base = BASE) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  // Vừa bị xóa khỏi nhóm thì vòng hỏi trạng thái trực tuyến có thể trúng một lần 403 trước khi máy kịp
  // biết (ứng dụng đã bỏ qua và dừng hỏi nhóm đó): trình duyệt vẫn in một dòng console, không tính là lỗi.
  let presence403At = 0;
  page.on('response', (r) => {
    if (r.status() === 403 && r.url().includes('/presence')) presence403At = Date.now();
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (m.text().includes('403') && Date.now() - presence403At < 2000) return;
    problems.push(`${name} console.error: ${m.text().slice(0, 200)}`);
  });
  // Hộp thoại xác nhận của ứng dụng (xóa/rời nhóm): tự bấm nút xác nhận ngay khi nó xuất hiện.
  await page.evaluateOnNewDocument(() => {
    const click = () => document.querySelector('.confirm-ok')?.click();
    new MutationObserver(click).observe(document, { childList: true, subtree: true });
  });
  page.on('dialog', (d) => void d.accept()); // phòng khi còn hộp thoại gốc nào sót lại
  await page.goto(base);
  await clickText(page, 'button', 'Chưa có tài khoản? Đăng ký');
  await page.type('input[autocomplete="username"]', name);
  await page.type('input[type="password"]', 'browser-password-123');
  await clickText(page, 'button[type="submit"]', 'Đăng ký');
  await clickText(page, 'button', 'Tôi đã lưu mã');
  await page.waitForSelector('.sidebar');
  return { page, name };
}

const bubbles = (p) => p.page.$$eval('.bubble-text', (els) => els.map((e) => e.textContent));
const seeText = (p, text) =>
  p.page.waitForFunction(
    (t) => [...document.querySelectorAll('.bubble-text')].some((e) => e.textContent === t),
    {},
    text,
  );
const seeSystem = (p, text) =>
  p.page.waitForFunction(
    (t) => [...document.querySelectorAll('.system-msg')].some((e) => e.textContent.includes(t)),
    {},
    text,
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
  // đợi server nhận (dấu tick thay cho đồng hồ)
  await p.page.waitForFunction(
    (t) => {
      const row = [...document.querySelectorAll('.bubble-row.mine')].find((r) =>
        r.textContent.includes(t),
      );
      return row && !row.querySelector('.st-sending') && !row.querySelector('.st-failed');
    },
    { timeout: 20000 },
    text,
  );
}

async function openConv(p, label) {
  // Khớp đúng TÊN cuộc trò chuyện: dòng xem trước của hàng khác cũng có thể chứa tên này.
  const h = await p.page.waitForFunction(
    (t) =>
      [...document.querySelectorAll('.conv-list a')].find(
        (e) => e.querySelector('.conv-name')?.textContent.trim() === t,
      ),
    {},
    label,
  );
  await h.asElement().click();
  await p.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"], .left-note');
}

try {
  const run = Date.now().toString(36).slice(-6);
  const a = await person('ga' + run);
  const b = await person('gb' + run, BASE_B);
  const c = await person('gc' + run, BASE_B);
  step('đăng ký ba người dùng (ba thiết bị riêng)');

  // --- 1:1 vẫn chạy như cũ
  await pickUser(a.page, '.sidebar', b.name);
  await a.page.waitForSelector('textarea[aria-label="Nhập tin nhắn"]');
  await send(a, 'chao rieng ' + run);
  await openConv(b, a.name);
  await seeText(b, 'chao rieng ' + run);
  step('1:1: B đọc được tin riêng của A');

  // --- tạo nhóm
  const title = 'Nhom ' + run;
  await a.page.click('button[aria-label="Danh sách nhóm"]');
  await clickText(a.page, 'button', 'Tạo nhóm mới');
  await a.page.type('.dialog input[placeholder^="Để trống"]', title);
  for (const u of [b, c]) {
    await pickUser(a.page, '.dialog', u.name);
    await a.page.waitForFunction(
      (n) =>
        [...document.querySelectorAll('.picked-list li')].some((e) => e.textContent.includes(n)),
      {},
      u.name,
    );
  }
  await clickText(a.page, '.dialog button[type="submit"]', 'Tạo nhóm');
  await a.page.waitForFunction(
    (t) => document.querySelector('.room-title h1')?.textContent === t,
    {},
    title,
  );
  await seeSystem(a, 'đã tạo nhóm');
  step('A tạo nhóm với B và C');

  const g1 = 'xin chao ca nhom ' + run;
  await send(a, g1);
  for (const u of [b, c]) {
    await u.page.waitForFunction(
      (t) => [...document.querySelectorAll('.conv-list a')].some((e) => e.textContent.includes(t)),
      {},
      title,
    );
    await openConv(u, title);
    await seeText(u, g1);
    await seeSystem(u, 'đã tạo nhóm');
  }
  step('B và C thấy nhóm, tin hệ thống và giải mã được tin của A');

  const g2 = 'B tra loi ' + run;
  await send(b, g2);
  for (const u of [a, c]) {
    await seeText(u, g2);
    await u.page.waitForFunction(
      (n) => [...document.querySelectorAll('.sender-name')].some((e) => e.textContent === n),
      {},
      b.name,
    );
  }
  step('B trả lời; A và C thấy tin kèm tên người gửi');

  // --- ảnh nhóm: chủ nhóm đổi, thành viên khác thấy; thành viên thường không có nút đổi
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4YWODFTEMLQkAZZlQAVIPr1MAAAAASUVORK5CYII=',
    'base64',
  );
  const { writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const pngPath = join(tmpdir(), `group-photo-${run}.png`);
  writeFileSync(pngPath, png);
  await b.page.click('button[aria-label="Thông tin nhóm"]');
  await b.page.waitForSelector('.group-panel');
  if (await b.page.$('input[aria-label="Chọn ảnh nhóm"]'))
    problems.push('thành viên thường lại thấy nút đổi ảnh nhóm');
  await b.page.click('.group-panel button[aria-label="Đóng"]');
  await a.page.click('button[aria-label="Thông tin nhóm"]');
  await a.page.waitForSelector('input[aria-label="Chọn ảnh nhóm"]');
  await (await a.page.$('input[aria-label="Chọn ảnh nhóm"]')).uploadFile(pngPath);
  await a.page
    .waitForSelector('.group-panel .avatar-group img', { timeout: 15000 })
    .catch(async (e) => {
      problems.push(
        'ảnh nhóm: ' + (await a.page.$eval('.group-panel', (n) => n.innerText.slice(0, 300))),
      );
      throw e;
    });
  for (const u of [b, c]) await u.page.waitForSelector('.room-head-main .avatar-group img');
  step('chủ nhóm đổi ảnh nhóm; B và C thấy ảnh mới ở đầu cuộc trò chuyện');
  await a.page.click('.group-panel button[aria-label="Đóng"]');

  // --- chủ nhóm xóa C
  await a.page.click('button[aria-label="Thành viên nhóm"]');
  await a.page.waitForFunction(
    (n) => [...document.querySelectorAll('.member-list li')].length === 3,
    {},
  );
  await a.page.evaluate((n) => {
    const li = [...document.querySelectorAll('.member-list li')].find((e) =>
      e.textContent.includes(n),
    );
    [...li.querySelectorAll('button')].find((x) => x.textContent.includes('Xóa')).click();
  }, c.name);
  await a.page.waitForFunction(() => document.querySelectorAll('.member-list li').length === 2);
  await seeSystem(a, 'khỏi nhóm');
  await c.page.waitForSelector('.left-note', { timeout: 30000 });
  step('A xóa C; C thấy mình không còn trong nhóm, ô soạn tin bị khóa');

  const g3 = 'chi con A va B ' + run;
  await send(a, g3);
  await seeText(b, g3);
  await new Promise((r) => setTimeout(r, 2000));
  if ((await bubbles(c)).includes(g3)) throw new Error('C vẫn nhận được tin sau khi bị xóa');
  step('sau khi xóa: B nhận tin mới, C không nhận');

  // --- thêm người mới D: chỉ thấy tin từ lúc được thêm; B gửi ngay khi danh sách vừa đổi
  const d = await person('gd' + run, BASE_B);
  await pickUser(a.page, '.group-panel', d.name);
  await clickText(a.page, '.group-panel button.primary', 'vào nhóm');
  await a.page.waitForFunction(() => document.querySelectorAll('.member-list li').length === 3);
  await seeSystem(a, 'vào nhóm');
  const g4 = 'B gui ngay sau khi D vao ' + run;
  await send(b, g4); // nếu B còn danh sách cũ: server trả membership_changed, client mã hóa lại
  await d.page.waitForFunction(
    (t) => [...document.querySelectorAll('.conv-list a')].some((e) => e.textContent.includes(t)),
    {},
    title,
  );
  await openConv(d, title);
  await seeText(d, g4);
  await seeSystem(d, 'vào nhóm');
  if ((await bubbles(d)).includes(g1)) throw new Error('D thấy tin cũ trước khi được thêm');
  await seeText(a, g4);
  step('A thêm D; D chỉ thấy tin từ lúc vào; tin B gửi ngay sau đó tới đủ A và D');

  // --- B rời nhóm
  await b.page.click('button[aria-label="Thành viên nhóm"]');
  await clickText(b.page, '.leave-btn', 'Rời nhóm');
  await b.page.waitForFunction(() => location.pathname === '/');
  await seeSystem(a, 'đã rời nhóm');
  step('B rời nhóm; A thấy tin hệ thống');

  // --- 1:1 vẫn hoạt động sau tất cả
  await openConv(b, a.name);
  const d2 = 'van chat rieng duoc ' + run;
  await send(b, d2);
  await openConv(a, b.name);
  await seeText(a, d2);
  step('1:1 giữa A và B vẫn hoạt động sau khi dùng nhóm');
} catch (e) {
  problems.push('FAILED: ' + (e?.stack ?? e));
  // Chẩn đoán: trang của từng người lúc lỗi (đường dẫn, hộp thoại đang mở, đầu nội dung).
  for (const ctx of browser.browserContexts())
    for (const pg of await ctx.pages())
      if (pg.url().startsWith(BASE) || pg.url().startsWith(BASE_B))
        problems.push(
          'page ' +
            pg.url().replace(BASE, '').replace(BASE_B, '') +
            ' | confirm=' +
            (await pg.evaluate(() => !!document.querySelector('.confirm-ok')).catch(() => '?')) +
            ' | ' +
            (await pg
              .evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260))
              .catch(() => '?')),
        );
} finally {
  await browser.close();
}
const real = problems.filter((p) => !/favicon|WebSocket connection to/.test(p));
if (real.length) {
  console.log('\nproblems:\n' + real.join('\n'));
  process.exit(1);
}
console.log('\nALL OK');
