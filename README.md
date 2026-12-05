# BCTC Chart – Biểu đồ EPS · Doanh thu · Lợi nhuận theo quý (Excel + Web)

Ứng dụng lấy **báo cáo tài chính tóm tắt** từ [finance.vietstock.vn](https://finance.vietstock.vn), hiển thị biểu đồ đường trực quan trên web (React 19 + Tailwind CSS v4 + Recharts) cho toàn bộ **1.521 mã chứng khoán 3 sàn (HOSE · HNX · UPCoM · VN30)** và xuất **file Excel có biểu đồ động**: gõ mã CK, chọn chỉ tiêu là biểu đồ tự vẽ lại bằng công thức. Mỗi quý có BCTC mới, hệ thống tự động **thêm cột** (không ghi đè cột cũ) và cập nhật lại file Excel theo lịch.

## Chạy nhanh

```bash
npm install
npm run dev          # API :8787 + giao diện :5173  ->  mở http://localhost:5173
```

Bản production (1 cổng duy nhất): `npm start` rồi mở `http://localhost:8787`.

Các lệnh tiện ích CLI:

```bash
npm run update                  # đồng bộ toàn bộ mã 3 sàn + ghi data/exports/BaoCaoTaiChinh.xlsx
npm run update -- ACB FPT HPG   # chỉ đồng bộ các mã chỉ định
npm run update -- --full ACB    # tải lại toàn bộ lịch sử
npm run tickers                 # làm mới danh mục 3 sàn HOSE/HNX/UPCoM/VN30 vào server/seed-tickers.json
npm run logos                   # cào & chuẩn hoá logo tất cả mã vào public/assets/logos/{MA}.png
```

## Chức năng

| Web | Excel (`Xuất Excel`) |
| --- | --- |
| Tìm nhanh (`⌘K` / `/`) và danh sách ảo hoá 1.521 mã theo tab `Tất cả` · `VN30` · `HOSE` · `HNX` · `UPCoM` | Sheet **Dashboard**: ô vàng `C5` gõ mã, `C6` chọn chỉ tiêu, `C7` Quý/Năm, `C8` số kỳ |
| Tích chọn nhiều chỉ tiêu: EPS, Doanh thu, LNST (+ LNST cổ đông mẹ, LN gộp, Tổng TS, Nợ, VCSH, BVPS, P/E, ROE, ROA, ROS) | Biểu đồ đường chính + 3 chart nhỏ EPS/Doanh thu/LNST, tự vẽ lại bằng công thức (không macro) |
| Xem theo Quý / Năm, 8 · 12 · 20 · 40 · tất cả kỳ, tooltip QoQ/YoY, cột tăng trưởng YoY | KPI kỳ gần nhất, so với kỳ trước, so với cùng kỳ |
| Bảng số liệu: mỗi cột là 1 kỳ, kỳ mới ở bên phải, nhãn **MỚI** | **Data_Quy / Data_Nam**: mỗi dòng = mã × chỉ tiêu, mỗi **cột = 1 kỳ**, quý mới thêm cột bên phải |
| Cập nhật toàn bộ nền với hàng đợi ưu tiên (không nghẽn thao tác xem mã) | Sheet số liệu gốc từng mã (đúng thứ tự thời gian) |
| Cài đặt lịch tự động, đường dẫn file Excel, nhật ký cập nhật | File tự ghi đè nguyên tử (atomic write) sau mỗi lần cập nhật |

## Kiến trúc

```
shared/           kiểu dữ liệu + chuẩn hoá chỉ tiêu dùng chung server & web
server/
  errors.ts       HttpError & chuẩn hoá mã chứng khoán
  vietstock.ts    client Vietstock: cookie + token → POST /data/financeinfo, hàng đợi ưu tiên 2 tầng
  sync.ts         đồng bộ nhanh 2 giai đoạn, merge "thêm cột", cache giá, job chạy nền
  store.ts        lưu JSON mỗi mã (data/stocks/{MA}.json) + chỉ mục summaries.json + LRU cache
  logos.ts        chuẩn hoá & phục vụ logo PNG tĩnh trong public/assets/logos/
  excel.ts        ExcelJS + DrawingML chart động qua công thức INDEX/MATCH/OFFSET
  scheduler.ts    node-cron theo giờ Việt Nam + tự ghi lại Excel khi dữ liệu đổi
  index.ts        REST API (Express 5 + gzip + ETag) + phục vụ bản build dist/
src/
  components/     TopBar, TickerList, TickerSearch, StockHeader, Controls, KpiCard, MetricChart, DataTable...
  hooks/          useApi (RAM cache đồng bộ, prefetch khi rê chuột, realtime quote)
  lib/            api, format, series
```

## API

| Method | Path | Mô tả |
| --- | --- | --- |
| GET | `/api/tickers` | danh sách 1.521 mã + nhóm sàn + trạng thái dữ liệu (hỗ trợ ETag) |
| GET | `/api/stocks/:code?term=quarter\|year[&fresh=1]` | dữ liệu đã chuẩn hoá; `fresh=1` lấy mới nhất từ Vietstock |
| GET | `/api/quote/:code` | giá hiện tại, P/E, P/B, vốn hoá |
| GET | `/api/logo/:code` | logo doanh nghiệp (tự tải & lưu vào `public/assets/logos/` nếu thiếu) |
| POST | `/api/stocks/:code/sync[?full=1]` | đồng bộ ngay 1 mã |
| POST | `/api/sync/all` · GET `/api/sync/status` | cập nhật toàn bộ mã chạy nền |
| POST | `/api/sync/:id/cancel` | dừng job đồng bộ đang chạy |
| GET | `/api/export/excel?codes=ACB,FPT&focus=ACB&metric=eps` | tải file Excel biểu đồ động |
| POST | `/api/export/excel/disk` | ghi file Excel ra đĩa ngay |
| GET/PUT | `/api/settings` | lịch tự động, đường dẫn Excel, giãn cách request |
| GET | `/api/log` | nhật ký các lần cập nhật |
