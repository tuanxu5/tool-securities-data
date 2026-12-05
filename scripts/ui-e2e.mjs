// Kiểm thử luồng giao diện bằng Chrome headless: node scripts/ui-e2e.mjs [thư-mục-ảnh]
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] ?? '/tmp';
const URL = process.env.WEB ?? 'http://localhost:5173';
const results = [];
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  userDataDir: `/tmp/pptr-e2e-${Date.now()}`,
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

async function step(name, fn) {
  try {
    await fn();
    results.push(`✅ ${name}`);
  } catch (e) {
    failed++;
    results.push(`❌ ${name}: ${e.message}`);
    await page.screenshot({ path: `${OUT}/fail_${results.length}.png` }).catch(() => {});
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
const clickText = (sel, text) =>
  page.evaluate(
    (s, t) => {
      const all = [...document.querySelectorAll(s)];
      const el = all.find((b) => b.textContent.trim() === t) ?? all.find((b) => b.textContent.includes(t));
      el?.click();
      return !!el;
    },
    sel,
    text,
  );
const countDots = (id) => page.$$eval(`#${id} .recharts-line-dots circle, #${id} .recharts-line circle`, (els) => els.length);

await step('Trang ACB tải, có 3 chart mặc định + KPI + bảng', async () => {
  await page.goto(`${URL}/#ACB`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#chart-eps', { timeout: 30000 });
  const charts = await page.$$eval('[id^="chart-"]', (e) => e.map((x) => x.id));
  assert(['chart-eps', 'chart-revenue', 'chart-profit'].every((c) => charts.includes(c)), `charts=${charts}`);
  const h1 = await page.$eval('h1', (h) => h.textContent);
  assert(h1.includes('Á Châu'), `h1=${h1}`);
});

await step('Hiện "Mới nhất lúc" sau khi lấy dữ liệu tươi', async () => {
  await page.waitForFunction(() => document.body.innerText.includes('Mới nhất lúc'), { timeout: 20000 });
});

await step('Ô giá hiện tại có giá và P/E', async () => {
  await page.waitForFunction(() => document.body.innerText.includes('P/E') && /\d{1,3}\.\d{3}/.test(document.body.innerText), {
    timeout: 15000,
  });
});

await step('Bỏ tích LNST → chart LNST biến mất; tích lại → hiện lại', async () => {
  await clickText('button[aria-pressed]', 'LNST');
  await sleep(400);
  assert(!(await page.$('#chart-profit')), 'chart LNST vẫn còn');
  await clickText('button[aria-pressed]', 'LNST');
  await page.waitForSelector('#chart-profit', { timeout: 5000 });
});

await step('Không cho bỏ hết chỉ tiêu (luôn còn ≥1 chart)', async () => {
  for (const t of ['EPS', 'LNST']) await clickText('button[aria-pressed]', t);
  await sleep(300);
  await clickText('button[aria-pressed]', 'Thu nhập lãi thuần');
  await sleep(300);
  const n = (await page.$$('[id^="chart-"]')).length;
  assert(n >= 1, `còn ${n} chart`);
  // khôi phục EPS + DT + LNST
  const pressed = await page.$$eval('button[aria-pressed="true"]', (e) => e.map((x) => x.textContent.trim()));
  for (const t of ['EPS', 'Thu nhập lãi thuần', 'LNST']) if (!pressed.some((p) => p.includes(t))) await clickText('button[aria-pressed]', t);
  await sleep(300);
});

await step('Menu "Thêm chỉ tiêu" nổi trên KPI (z-index) & thêm Tổng tài sản', async () => {
  await clickText('button', 'Thêm chỉ tiêu');
  await sleep(300);
  const onTop = await page.evaluate(() => {
    const items = [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('Tổng tài sản'));
    const it = items.at(-1);
    if (!it) return 'no-item';
    const r = it.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return it.contains(el) ? 'ok' : `covered by ${el?.className}`;
  });
  assert(onTop === 'ok', onTop);
  await clickText('button', 'Tổng tài sản');
  await page.mouse.click(5, 400);
  await page.waitForSelector('#chart-totalAssets', { timeout: 5000 });
});

await step('Đổi số kỳ 8 → 40 → Tất cả: số điểm thay đổi đúng', async () => {
  await clickText('main button', '8');
  await sleep(500);
  const d8 = await countDots('chart-eps');
  await clickText('main button', 'Tất cả');
  await sleep(600);
  const dAll = await countDots('chart-eps');
  await clickText('main button', '20');
  await sleep(500);
  const d20 = await countDots('chart-eps');
  assert(d8 > 0 && d8 <= 9, `8 kỳ -> ${d8} điểm`);
  assert(dAll > d20, `Tất cả (${dAll}) phải > 20 kỳ (${d20})`);
});

await step('Chuyển "Theo năm" → nhãn trục là năm', async () => {
  await clickText('button', 'Theo năm');
  await page.waitForFunction(() => document.querySelector('#chart-eps')?.textContent.includes('năm'), { timeout: 15000 });
  await sleep(800);
  const texts = await page.$$eval('#chart-eps svg text', (e) => e.map((x) => x.textContent));
  const years = texts.filter((t) => /^\d{4}$/.test(t));
  const quarters = texts.filter((t) => /^Q\d\/\d{4}$/.test(t));
  assert(years.length >= 5 && quarters.length === 0, `years=${years.length} quarters=${quarters.length}`);
  await clickText('button', 'Theo quý');
  await sleep(1500);
});

await step('Bảng số liệu: chế độ "Toàn bộ BCTC tóm tắt" có nhóm & nhiều dòng', async () => {
  await clickText('button', 'Toàn bộ BCTC tóm tắt');
  await sleep(500);
  const rows = await page.$$eval('table tbody tr', (e) => e.length);
  assert(rows > 10, `chỉ ${rows} dòng`);
  await clickText('button', 'Chỉ tiêu đã chọn');
});

await step('Tooltip hiển thị khi rê chuột lên chart', async () => {
  const box = await (await page.$('#chart-eps .recharts-surface')).boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await sleep(500);
  const tip = await page.$eval('#chart-eps', (el) => el.innerText);
  assert(/QoQ|YoY/.test(tip), 'không thấy tooltip');
});

await step('Tìm mã "hpg" (viết thường) + Enter → chuyển sang HPG', async () => {
  await page.click('input[aria-label="Tìm mã chứng khoán"]');
  await page.keyboard.type('hpg');
  await sleep(300);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('Hòa Phát'), { timeout: 30000 });
  const hash = await page.evaluate(() => location.hash);
  assert(hash === '#HPG', `hash=${hash}`);
});

await step('Tìm theo tên không dấu "hoa phat" ra HPG', async () => {
  await page.click('input[aria-label="Tìm mã chứng khoán"]');
  await page.keyboard.type('hoa phat');
  await sleep(400);
  const items = await page.$$eval('[role="listbox"] button', (e) => e.map((x) => x.textContent));
  assert(items.some((t) => t.includes('HPG')), 'không có HPG trong gợi ý');
  await page.keyboard.press('Escape');
  await page.$eval('input[aria-label="Tìm mã chứng khoán"]', (i) => i.blur());
});

await step('Mã không tồn tại "ZZZZQ" → báo lỗi thân thiện, không trắng trang', async () => {
  await page.click('input[aria-label="Tìm mã chứng khoán"]');
  await page.evaluate(() => (document.querySelector('input[aria-label="Tìm mã chứng khoán"]').value = ''));
  await page.keyboard.type('ZZZZQ');
  await sleep(300);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.innerText.includes('Không lấy được dữ liệu mã ZZZZQ'), { timeout: 30000 });
});

await step('Click mã ở danh sách bên trái (VN30 -> FPT) → chuyển mã, có logo', async () => {
  await clickText('aside button', 'VN30');
  await sleep(200);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('aside div.group')].find((d) => d.textContent.includes('FPT'));
    row?.click();
  });
  await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('FPT'), { timeout: 30000 });
  const logoOk = await page.$$eval('img[src*="FPT"]', (imgs) => imgs.some((i) => i.complete && i.naturalWidth > 0));
  assert(logoOk, 'logo FPT không tải');
});

await step('Các tab sàn (VN30 / HOSE / HNX / UPCoM) & ô lọc theo tên hoạt động', async () => {
  const headerText = () => page.$eval('aside h2', (h) => h.parentElement.textContent);
  assert((await headerText()).includes('(30)'), `VN30 header=${await headerText()}`);
  await clickText('aside button', 'HNX');
  await sleep(200);
  assert(/\(\d{3}\)/.test(await headerText()), `HNX header=${await headerText()}`);
  await clickText('aside button', 'UPCoM');
  await sleep(200);
  assert(/\(\d{3}\)/.test(await headerText()), `UPCoM header=${await headerText()}`);
  await clickText('aside button', 'VN30');
  await sleep(200);
  await page.type('aside input', 'ngân hàng');
  await sleep(300);
  const m = await page.$$eval('aside div.group', (e) => e.length);
  assert(m > 0 && m < 30, `lọc "ngân hàng" còn ${m}`);
  await page.click('aside button[aria-label="Xoá bộ lọc"]');
  await clickText('aside button', 'Tất cả');
});

await step('Quỹ FUCVREIT: trang không lỗi, có chart Doanh thu/LN', async () => {
  await page.evaluate(() => (location.hash = '#FUCVREIT'));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('h1')?.textContent.length > 3, { timeout: 30000 });
  await sleep(1500);
  assert(await page.$('#chart-revenue'), 'không có chart doanh thu');
  assert(await page.$('#chart-profit'), 'không có chart lợi nhuận');
});

await step('Cài đặt: không còn mục theo dõi, lưu cron sai → toast lỗi, Esc đóng drawer', async () => {
  await page.evaluate(() => (location.hash = '#ACB'));
  await page.reload({ waitUntil: 'networkidle0' });
  const hasStarBtn = await page.$('button[aria-label="Theo dõi mã này"]');
  assert(!hasStarBtn, 'vẫn còn nút ngôi sao Theo dõi');
  await page.click('button[title="Cài đặt"]');
  await page.waitForFunction(() => document.body.innerText.includes('Cài đặt & tự động cập nhật'));
  const hasWatchTextarea = await page.evaluate(() => document.body.innerText.includes('Danh mục theo dõi'));
  assert(!hasWatchTextarea, 'vẫn còn mục Danh mục theo dõi trong Cài đặt');
  const input = await page.$('input[placeholder^="cron"]');
  await input.click({ clickCount: 3 });
  await input.type('abc');
  await clickText('button', 'Lưu cài đặt');
  await page.waitForFunction(() => document.body.innerText.includes('Lưu thất bại'), { timeout: 5000 });
  await page.keyboard.press('Escape');
  await sleep(300);
  const open = await page.evaluate(() => document.body.innerText.includes('Cài đặt & tự động cập nhật'));
  assert(!open, 'drawer không đóng');
});

await step('Responsive mobile 390px: không tràn ngang', async () => {
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#chart-eps', { timeout: 30000 });
  await sleep(800);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${OUT}/e2e_mobile.png` });
  assert(overflow <= 1, `tràn ngang ${overflow}px`);
});

await step('Không có lỗi console', async () => {
  const real = consoleErrors.filter((e) => !/ZZZZQ|404|400|Failed to load resource/.test(e));
  assert(real.length === 0, real.slice(0, 3).join(' | '));
});

await browser.close();
console.log(results.join('\n'));
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
