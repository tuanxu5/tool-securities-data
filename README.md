# BCTC Chart – Biểu đồ EPS · Doanh thu · Lợi nhuận theo quý (Excel + Web)

Tool lấy **báo cáo tài chính tóm tắt** từ [finance.vietstock.vn](https://finance.vietstock.vn) (cùng nguồn với file
`HOSE_FINANCE_*.xlsx` / `VN30_FINANCE_*.xlsx` hiện có). Tool vẽ biểu đồ đường trên web (React + Tailwind) và xuất
**file Excel có biểu đồ động**: gõ mã CK, chọn chỉ tiêu là chart tự vẽ lại. Mỗi quý có BCTC mới thì tool **thêm cột**
(không ghi đè), và file Excel được cập nhật tự động theo lịch.

## Chạy nhanh

```bash
npm install
npm run dev          # API :8787 + giao diện :5173  ->  mở http://localhost:5173
```

Bản production (1 cổng duy nhất): `npm start` rồi mở http://localhost:8787

Cập nhật không cần giao diện (đặt trong crontab/Task Scheduler cũng được):

```bash
npm run update                  # đồng bộ danh mục theo dõi + ghi data/exports/BaoCaoTaiChinh.xlsx
npm run update -- ACB FPT HPG   # chỉ các mã chỉ định
npm run update -- --full ACB    # tải lại toàn bộ lịch sử
npm run logos                   # cào & lưu logo tất cả mã vào public/assets/logos/{MA}.png
```

## Chức năng

| Web | Excel (`Xuất Excel`) |
| --- | --- |
| Gõ mã (⌘K / `/`), gợi ý ~260 mã HOSE/VN30, gõ được mã bất kỳ (HNX/UPCoM) | Sheet **Dashboard**: ô vàng C5 gõ mã, C6 chọn chỉ tiêu, C7 Quý/Năm, C8 số kỳ |
| Tích chọn nhiều chỉ tiêu: EPS, Doanh thu, LNST (+ LNST cổ đông mẹ, LN gộp, Tổng TS, Nợ, VCSH, BVPS, P/E, ROE, ROA, ROS) | Biểu đồ đường chính + 3 chart nhỏ EPS/Doanh thu/LNST, tự vẽ lại bằng công thức (không macro) |
| Xem theo Quý / Năm, 8 · 12 · 20 · 40 · tất cả kỳ, tooltip QoQ/YoY, cột tăng trưởng YoY | KPI kỳ gần nhất, so với kỳ trước, so với cùng kỳ |
| Bảng số liệu: mỗi cột là 1 kỳ, kỳ mới ở bên phải, nhãn **MỚI** | **Data_Quy / Data_Nam**: mỗi dòng = mã × chỉ tiêu, mỗi **cột = 1 kỳ**, quý mới thêm cột bên phải |
| Danh mục theo dõi ★, cập nhật cả danh mục, tiến độ realtime | Sheet số liệu gốc từng mã (đúng thứ tự thời gian) |
| Cài đặt lịch tự động, đường dẫn file Excel, nhật ký cập nhật | File tự ghi đè an toàn sau mỗi lần cập nhật theo lịch |

## Dữ liệu luôn mới nhất (không dùng socket)

- **Mỗi lần vào trang / đổi mã / quay lại tab**: web hiện ngay số liệu đã lưu, đồng thời gọi
  `GET /api/stocks/:code?fresh=1` → server lấy lại 5 kỳ gần nhất từ Vietstock (bỏ qua nếu vừa lấy < 60 giây).
  Có quý mới thì thêm cột và báo toast "có BCTC mới".
- **Giá hiện tại** (giá, +/-, P/E, P/B, vốn hoá, KL) lấy từ Vietstock mỗi lần vào trang; trong giờ giao dịch
  (9:00–15:00, T2–T6) tự làm mới mỗi 20 giây khi tab đang mở.
- **Excel**: nút "Excel …" luôn lấy số liệu + giá mới nhất trước khi tạo file (dải giá ở dòng 4 của Dashboard).
  File trên đĩa được **ghi lại tự động mỗi khi số liệu 1 mã trong danh mục thay đổi** và theo lịch, nên mở ra
  là bản mới nhất. Excel không tự kéo dữ liệu từ Vietstock khi file đang mở (cần Power Query, khác nhau theo
  phiên bản Excel).

## Tự động cập nhật

- Server chạy lịch cron (mặc định **30 phút/lần từ 7h–22h**, giờ VN – đổi trong ⚙ Cài đặt).
- Mỗi lần chạy: với từng mã trong danh mục, tải 5 kỳ gần nhất → kỳ mới được **thêm cột**, kỳ cũ được cập nhật
  lại (số liệu soát xét/kiểm toán có thể điều chỉnh). Lần đầu và mỗi 90 ngày tải lại toàn bộ lịch sử.
- Xong thì ghi lại file Excel tại `data/exports/BaoCaoTaiChinh.xlsx` (đổi được) và ghi nhật ký.

> Mùa BCTC ở VN: quý (20–30 ngày sau khi hết quý: tháng 1, 4, 7, 10), bán niên soát xét (tháng 8), năm kiểm toán
> (tháng 3). Lịch chạy hằng ngày sẽ bắt được ngay khi Vietstock có số liệu.

## Kiến trúc

```
shared/      types + chuẩn hoá chỉ tiêu (dùng chung server & web)
server/
  vietstock.ts  client Vietstock: cookie + token → POST /data/financeinfo (BCTQ), phân trang 5 kỳ/trang
  sync.ts       đồng bộ (full / incremental), merge "thêm cột", job chạy nền
  store.ts      lưu JSON mỗi mã: data/stocks/{MA}.json, settings.json, update-log.json
  excel.ts      ExcelJS + chèn DrawingML chart, dynamic named range (OFFSET) → chart đổi theo ô nhập
  scheduler.ts  node-cron, ghi Excel ra đĩa
  index.ts      REST API (Express 5) + phục vụ bản build
src/         React 19 + Tailwind v4 + lucide-react + Recharts
```

### Ghi chú dữ liệu quan trọng

- API Vietstock trả mảng kỳ theo thứ tự **cũ → mới** nhưng `Value1..Value5` theo thứ tự **mới → cũ**; ánh xạ đúng là
  `Value{period.ID}`. File `HOSE_FINANCE_*/VN30_FINANCE_*` cũ ghép theo vị trí nên **bị đảo thứ tự quý trong từng
  nhóm 5 kỳ** (ví dụ ACB "Q3-2024" thực ra là Q4-2024: tổng tài sản 864.006 tỷ). Tool này đã sửa lỗi đó.
- Đơn vị gốc: triệu đồng; web/Excel hiển thị **tỷ đồng**. EPS = EPS 4 quý gần nhất (trailing), VNĐ.
- Ngân hàng không có "doanh thu thuần" → dùng **Thu nhập lãi thuần**; CTCK dùng **DT từ KD chứng khoán**.

## API

| Method | Path | Mô tả |
| --- | --- | --- |
| GET | `/api/tickers` | danh sách mã gợi ý + trạng thái dữ liệu |
| GET | `/api/stocks/:code?term=quarter\|year[&fresh=1]` | dữ liệu đã chuẩn hoá; `fresh=1` lấy mới nhất từ Vietstock |
| GET | `/api/quote/:code` | giá hiện tại, P/E, P/B, vốn hoá |
| GET | `/api/logo/:code` | logo doanh nghiệp (lấy từ `public/assets/logos/`, thiếu thì tự tải từ Vietstock) |
| POST | `/api/stocks/:code/sync[?full=1]` | đồng bộ ngay 1 mã |
| POST | `/api/sync/watchlist` · GET `/api/sync/status` | cập nhật cả danh mục (chạy nền) |
| GET | `/api/export/excel?codes=ACB,FPT&focus=ACB&metric=eps` | tải file Excel |
| GET/PUT | `/api/settings` | lịch tự động, danh mục, đường dẫn Excel |
