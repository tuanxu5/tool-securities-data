/**
 * Tải & lưu logo doanh nghiệp từ https://finance.vietstock.vn/image/{CODE}
 * Lưu chuẩn hoá PNG (tối đa 200px) vào public/assets/logos/{CODE}.png
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ROOT } from './store.ts';

const execFileAsync = promisify(execFile);

export const LOGOS_DIR = path.join(ROOT, 'public', 'assets', 'logos');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** Tập mã đã có sẵn file logo PNG trong public/assets/logos (tra cứu O(1) không chạm đĩa) */
const existingSet = new Set<string>(
  fsSync.existsSync(LOGOS_DIR)
    ? fsSync
        .readdirSync(LOGOS_DIR)
        .filter((f) => f.endsWith('.png'))
        .map((f) => f.slice(0, -4).toUpperCase())
    : [],
);
/** Các mã đã kiểm tra nhưng Vietstock không có logo (tránh gọi lại nhiều lần) */
const missingSet = new Set<string>();
const inflight = new Map<string, Promise<string | null>>();

export function logoFilePath(code: string): string {
  return path.join(LOGOS_DIR, `${code.toUpperCase().trim()}.png`);
}

export function hasLocalLogo(code: string): boolean {
  return existingSet.has(code.toUpperCase().trim());
}

function isPng(buf: Buffer): boolean {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

function isImageBuffer(buf: Buffer): boolean {
  if (buf.length < 64) return false;
  if (isPng(buf)) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true; // GIF
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return true;
  return false;
}

/** Đọc kích thước PNG từ IHDR chunk */
function pngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (!isPng(buf) || buf.length < 24) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Chuẩn hoá ảnh bất kỳ (PNG/JPEG/GIF/WebP) về PNG gọn nhẹ (cạnh dài nhất <= 200px) */
async function normalizeToPng(buf: Buffer, code: string): Promise<Buffer> {
  const dim = pngDimensions(buf);
  if (dim && dim.width <= 240 && dim.height <= 240 && buf.length <= 35_000) {
    return buf;
  }
  const tmpIn = path.join(os.tmpdir(), `vs_logo_in_${process.pid}_${code}_${Date.now()}`);
  const tmpOut = `${tmpIn}.png`;
  try {
    await fs.writeFile(tmpIn, buf);
    await execFileAsync('sips', ['-s', 'format', 'png', '-Z', '200', tmpIn, '--out', tmpOut]);
    return await fs.readFile(tmpOut);
  } catch {
    // Fallback nếu máy không có `sips` (Linux/Windows): giữ nguyên bytes ảnh gốc
    return buf;
  } finally {
    await fs.rm(tmpIn, { force: true }).catch(() => undefined);
    await fs.rm(tmpOut, { force: true }).catch(() => undefined);
  }
}

/**
 * Đảm bảo đã có file logo cho `code` trong `public/assets/logos/{CODE}.png`.
 * Trả về đường dẫn file tuyệt đối nếu có logo, hoặc `null` nếu mã không có logo.
 */
export function ensureLogo(code: string, force = false): Promise<string | null> {
  code = code.toUpperCase().trim();
  if (!/^[A-Z0-9]{2,12}$/.test(code)) return Promise.resolve(null);
  const dest = logoFilePath(code);
  if (!force && existingSet.has(code)) return Promise.resolve(dest);
  if (!force && missingSet.has(code)) return Promise.resolve(null);

  const running = inflight.get(code);
  if (running) return running;

  const p = (async () => {
    await fs.mkdir(LOGOS_DIR, { recursive: true });
    const res = await fetch(`https://finance.vietstock.vn/image/${encodeURIComponent(code)}`, {
      headers: { 'User-Agent': UA, Referer: 'https://finance.vietstock.vn/' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
    // Vietstock redirect sang /content/images/blank.gif (43 bytes) khi không có logo
    if (!res.ok || res.url.includes('blank.gif') || res.url.includes('no-image')) {
      missingSet.add(code);
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!isImageBuffer(buf)) {
      missingSet.add(code);
      return null;
    }
    const png = await normalizeToPng(buf, code);
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, png);
    await fs.rename(tmp, dest);
    existingSet.add(code);
    return dest;
  })()
    .catch(() => null)
    .finally(() => inflight.delete(code));

  inflight.set(code, p);
  return p;
}
