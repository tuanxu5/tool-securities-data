// Kiểm thử giao diện bằng Chrome headless (puppeteer-core) – chụp màn hình các bước chính
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] ?? '.';
const URL = process.argv[3] ?? 'http://localhost:5173/#ACB';
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--hide-scrollbars'],
  userDataDir: '/tmp/pptr-ui-test',
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => {
  if (['error', 'warning', 'warn'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.evaluateOnNewDocument(() => localStorage.clear());
await page.goto(URL, { waitUntil: 'networkidle0' });
await page.waitForSelector('#chart-eps', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: `${OUT}/ui_1_full.png`, fullPage: true });

// tooltip
const box = await (await page.$('#chart-eps .recharts-surface')).boundingBox();
await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
await new Promise((r) => setTimeout(r, 600));
await page.screenshot({ path: `${OUT}/ui_2_tooltip.png`, clip: { x: box.x - 40, y: box.y - 120, width: box.width + 80, height: box.height + 140 } });

// theo năm
const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
    if (el) el.click();
    return !!el;
  }, text);
  if (!ok) logs.push(`[test] không thấy nút "${text}"`);
};
await clickText('Theo năm');
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: `${OUT}/ui_3_year.png` });
await clickText('Theo quý');

// tìm FPT
await page.click('input[aria-label="Tìm mã chứng khoán"]');
await page.keyboard.type('FPT');
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${OUT}/ui_4_search.png`, clip: { x: 300, y: 0, width: 840, height: 520 } });
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('h1')?.textContent?.includes('FPT'), { timeout: 60000 });
await new Promise((r) => setTimeout(r, 2500));
const name = await page.$eval('h1', (h) => h.textContent);
// thêm chỉ tiêu Tổng tài sản
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Thêm chỉ tiêu'))?.click());
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: `${OUT}/ui_5_more.png` });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Tổng tài sản'))?.click());
await page.mouse.click(5, 300);
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: `${OUT}/ui_6_fpt_full.png`, fullPage: true });
const charts = await page.$$eval('[id^="chart-"]', (els) => els.map((e) => e.id));

// settings
await page.click('button[title="Cài đặt"]');
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: `${OUT}/ui_7_settings.png` });

// mobile
await page.keyboard.press('Escape');
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
await page.goto('http://localhost:5173/#ACB', { waitUntil: 'networkidle0' });
await page.waitForSelector('#chart-eps', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 2000));
await page.screenshot({ path: `${OUT}/ui_8_mobile.png`, fullPage: false });

console.log(JSON.stringify({ name, charts, logs }, null, 2));
await browser.close();
