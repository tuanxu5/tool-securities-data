/** Lỗi có mã HTTP để API trả đúng status (400 dữ liệu sai, 404 không tìm thấy, ...) */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CODE_RE = /^[A-Z0-9]{2,12}$/;

/** Chuẩn hoá & kiểm tra mã chứng khoán (chỉ chữ in hoa và số, 2–12 ký tự) */
export function normalizeCode(raw: unknown): string {
  const code = String(raw ?? '').toUpperCase().trim();
  if (!CODE_RE.test(code)) throw new HttpError(400, `Mã chứng khoán không hợp lệ: "${String(raw ?? '').slice(0, 20)}"`);
  return code;
}

export function isValidCode(raw: unknown): boolean {
  return CODE_RE.test(String(raw ?? '').toUpperCase().trim());
}
