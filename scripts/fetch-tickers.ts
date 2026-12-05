/**
 * Nạp đầy đủ danh sách mã chứng khoán 3 sàn (HOSE, HNX, UPCoM + VN30) từ API bảng giá công khai SSI iBoard
 * Lưu vào server/seed-tickers.json gồm { code, name, groups }
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { VN30, ROOT } from '../server/store.ts';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

interface SsiStock {
  stockSymbol: string;
  companyNameVi?: string;
  companyNameEn?: string;
  stockType?: string;
}

const EXCHANGES: { id: string; label: 'HOSE' | 'HNX' | 'UPCoM' }[] = [
  { id: 'hose', label: 'HOSE' },
  { id: 'hnx', label: 'HNX' },
  { id: 'upcom', label: 'UPCoM' },
];

const outFile = path.join(ROOT, 'server', 'seed-tickers.json');
const map = new Map<string, { code: string; name?: string; groups: string[] }>();

// Giữ lại các mã cũ (nếu có mã đặc thù như FUCTVGF3)
try {
  const prev = JSON.parse(await fs.readFile(outFile, 'utf8')) as { code: string; name?: string; groups: string[] }[];
  for (const p of prev) map.set(p.code, { code: p.code, name: p.name, groups: [...p.groups] });
} catch {
  /* ignore */
}

function cleanName(raw?: string): string | undefined {
  if (!raw) return undefined;
  return (
    raw
      .replace(/^Cổ phiếu\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim() || undefined
  );
}

for (const ex of EXCHANGES) {
  const res = await fetch(`https://iboard-query.ssi.com.vn/stock/exchange/${ex.id}?boardId=MAIN`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Lỗi tải sàn ${ex.label}: HTTP ${res.status}`);
  const json = (await res.json()) as { data?: SsiStock[] };
  const items = json.data ?? [];
  let count = 0;
  for (const it of items) {
    const code = String(it.stockSymbol ?? '').toUpperCase().trim();
    if (!/^[A-Z0-9]{2,12}$/.test(code)) continue;
    count++;
    const name = cleanName(it.companyNameVi) ?? cleanName(it.companyNameEn);
    const cur = map.get(code) ?? { code, name, groups: [] };
    if (name) cur.name = name;
    // Đảm bảo chỉ gắn đúng 1 sàn niêm yết hiện tại (+ VN30 nếu có)
    cur.groups = cur.groups.filter((g) => g === 'VN30');
    cur.groups.push(ex.label);
    map.set(code, cur);
  }
  console.log(`${ex.label.padEnd(6)}: ${count} mã`);
}

for (const c of VN30) {
  const cur = map.get(c) ?? { code: c, groups: ['HOSE'] };
  if (!cur.groups.includes('VN30')) cur.groups.unshift('VN30');
  map.set(c, cur);
}

const list = [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
await fs.writeFile(outFile, JSON.stringify(list));
console.log(`Tổng cộng đã lưu: ${list.length} mã -> ${outFile}`);
