// Kiểm thử API end-to-end trên server đang chạy (mặc định http://localhost:8787)
/* eslint-disable @typescript-eslint/no-explicit-any */
// npx tsx scripts/test-api.ts
const BASE = process.env.API ?? 'http://localhost:8787';
let pass = 0;
let fail = 0;
const results: string[] = [];

async function check(name: string, fn: () => Promise<void>) {
  const t = Date.now();
  try {
    await fn();
    pass++;
    results.push(`✅ ${name} (${Date.now() - t}ms)`);
  } catch (e) {
    fail++;
    results.push(`❌ ${name} (${Date.now() - t}ms): ${(e as Error).message}`);
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
async function get(path: string, init?: RequestInit) {
  const res = await fetch(BASE + path, init);
  const ct = res.headers.get('content-type') ?? '';
  const body = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { res, body: body as any, ct };
}

await check('GET /api/tickers trả ≥261 mã, có nhóm VN30/HOSE', async () => {
  const { res, body } = await get('/api/tickers');
  assert(res.ok, `HTTP ${res.status}`);
  assert(body.length >= 261, `chỉ có ${body.length}`);
  assert(body.filter((t: any) => t.groups.includes('VN30')).length === 30, 'VN30 != 30 mã');
});

await check('Mã viết thường "acb" được chuẩn hoá', async () => {
  const { res, body } = await get('/api/stocks/acb?term=quarter');
  assert(res.ok, `HTTP ${res.status}`);
  assert(body.code === 'ACB', `code=${body.code}`);
  assert(body.series.eps && body.series.revenue && body.series.profit, 'thiếu EPS/DT/LN');
});

await check('Theo năm trả kỳ dạng năm', async () => {
  const { body } = await get('/api/stocks/ACB?term=year');
  assert(body.periods.every((p: any) => /^\d{4}$/.test(p.key)), 'kỳ không phải năm');
});

await check('fresh=1 trả justAdded (mảng)', async () => {
  const { res, body } = await get('/api/stocks/ACB?term=quarter&fresh=1');
  assert(res.ok, `HTTP ${res.status}`);
  assert(Array.isArray(body.justAdded), 'không có justAdded');
});

await check('Chuỗi quý liên tục (không nhảy cóc khi thiếu quý) – GEL', async () => {
  const { body } = await get('/api/stocks/GEL?term=quarter');
  const keys: string[] = body.periods.map((p: any) => p.key);
  const toIdx = (k: string) => Number(k.slice(0, 4)) * 4 + Number(k.slice(-1)) - 1;
  for (let i = 1; i < keys.length; i++) assert(toIdx(keys[i]) - toIdx(keys[i - 1]) === 1, `nhảy từ ${keys[i - 1]} sang ${keys[i]}`);
});

await check('Quỹ đóng (FUCVREIT) có Doanh thu/LN chuẩn hoá', async () => {
  const { body } = await get('/api/stocks/FUCVREIT?term=quarter');
  assert(body.series.revenue && body.series.profit, `series: ${Object.keys(body.series).join(',')}`);
});

await check('Mã không tồn tại → lỗi rõ ràng, không treo', async () => {
  const { res, body } = await get('/api/stocks/ZZZZQ?fresh=1');
  assert(res.status >= 400 && res.status < 600, `HTTP ${res.status}`);
  assert(typeof body.error === 'string' && body.error.length > 0, 'không có thông báo lỗi');
});

await check('Mã chứa ký tự lạ bị từ chối (400)', async () => {
  const { res } = await get('/api/stocks/A%3CB%3E?fresh=1');
  assert(res.status === 400, `HTTP ${res.status}`);
});

await check('Quote mã hợp lệ', async () => {
  const { res, body } = await get('/api/quote/FPT');
  assert(res.ok, `HTTP ${res.status}`);
  assert(typeof body.price === 'number' && body.price > 0, `price=${body.price}`);
});

await check('Quote ký tự lạ bị từ chối (400)', async () => {
  const { res } = await get('/api/quote/..%2F..%2Fx');
  assert(res.status === 400, `HTTP ${res.status}`);
});

await check('Logo ACB → PNG', async () => {
  const { res, body } = await get('/api/logo/ACB');
  assert(res.ok, `HTTP ${res.status}`);
  assert(body[0] === 0x89 && body[1] === 0x50, 'không phải PNG');
});

await check('Logo không tồn tại → 404, path traversal → 400/404', async () => {
  const a = await get('/api/logo/ZZZZQ');
  const b = await get('/api/logo/..%2F..%2Fpackage.json');
  assert(a.res.status === 404 && [400, 404].includes(b.res.status), `${a.res.status}/${b.res.status}`);
});

await check('Excel 1 mã → file xlsx hợp lệ', async () => {
  const { res, body } = await get('/api/export/excel?codes=ACB&focus=ACB&metric=revenue');
  assert(res.ok, `HTTP ${res.status}`);
  assert(body[0] === 0x50 && body[1] === 0x4b, 'không phải zip/xlsx');
});

await check('Excel với metric không hợp lệ không lỗi 500', async () => {
  const { res } = await get('/api/export/excel?codes=ACB&metric=hacker');
  assert(res.ok, `HTTP ${res.status}`);
});

await check('Excel lẫn mã sai vẫn xuất các mã đúng', async () => {
  const { res } = await get('/api/export/excel?codes=ACB,FPT,ZZZZQ');
  assert(res.ok, `HTTP ${res.status}`);
});

await check('Excel chỉ toàn mã sai → 404', async () => {
  const { res } = await get('/api/export/excel?codes=ZZZZQ');
  assert(res.status === 404, `HTTP ${res.status}`);
});

await check('Lịch quá dày (mỗi phút) bị từ chối', async () => {
  const { res } = await get('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cron: '* * * * *' }) });
  assert(res.status === 400, `HTTP ${res.status}`);
});

await check('Excel cả danh mục (≥200 mã) xuất < 15 giây', async () => {
  const t = Date.now();
  const { res, body } = await get('/api/export/excel');
  assert(res.ok, `HTTP ${res.status}`);
  assert(Date.now() - t < 15000, `mất ${Date.now() - t}ms`);
  assert(body.length > 100_000, `file quá nhỏ ${body.length}`);
});

await check('Cron không hợp lệ bị từ chối (400), không lưu', async () => {
  const before = (await get('/api/settings')).body.cron;
  const { res } = await get('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cron: 'abc' }) });
  const after = (await get('/api/settings')).body.cron;
  assert(res.status === 400, `HTTP ${res.status}`);
  assert(before === after, `cron bị đổi thành ${after}`);
});

await check('requestDelayMs quá nhỏ bị chặn ≥150ms', async () => {
  const before = (await get('/api/settings')).body.requestDelayMs;
  await get('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestDelayMs: 0 }) });
  const after = (await get('/api/settings')).body.requestDelayMs;
  await get('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestDelayMs: before }) });
  assert(after >= 150, `requestDelayMs=${after}`);
});

await check('Watchlist lọc mã rác / trùng', async () => {
  const before = (await get('/api/settings')).body.watchlist;
  const { body } = await get('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ watchlist: ['acb', 'ACB', '../x', '', 'fpt'] }),
  });
  await get('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ watchlist: before }) });
  assert(JSON.stringify(body.watchlist) === JSON.stringify(['ACB', 'FPT']), `watchlist=${JSON.stringify(body.watchlist)}`);
});

await check('excelPath ngoài thư mục data hoặc không phải .xlsx bị từ chối', async () => {
  const before = (await get('/api/settings')).body.excelPath;
  const { res } = await get('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ excelPath: '/etc/passwd' }),
  });
  const after = (await get('/api/settings')).body.excelPath;
  assert(res.status === 400, `HTTP ${res.status}`);
  assert(after === before, `excelPath bị đổi thành ${after}`);
});

await check('Nhiều request đồng thời cùng mã chỉ đồng bộ 1 lần', async () => {
  const rs = await Promise.all(Array.from({ length: 6 }, () => get('/api/stocks/VNM?term=quarter&fresh=1')));
  assert(rs.every((r) => r.res.ok), 'có request lỗi');
  const syncs = new Set(rs.map((r) => r.body.lastSyncAt));
  assert(syncs.size === 1, `lastSyncAt khác nhau: ${[...syncs].join(',')}`);
});

await check('GET /api/sync/status?id=khong-co → null', async () => {
  const { body } = await get('/api/sync/status?id=khong-co');
  assert(body === null, `body=${JSON.stringify(body)}`);
});

await check('Trang SPA / không lỗi', async () => {
  const { res } = await get('/');
  assert(res.status === 200 || res.status === 404, `HTTP ${res.status}`);
});

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
