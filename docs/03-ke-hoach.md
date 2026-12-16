# 03 · Kế hoạch xây dựng — HOLO Coworking

Nguyên tắc:
- **Dựng từ khuôn HOLO Sport** (`D:/ai_code/holo_sport`, nhóm đặt chỗ): giữ đăng nhập, phân quyền, i18n, giao
  diện sáng / tối, launcher Windows, bộ cài, Docker, CI, sao lưu, ca thu ngân, nhật ký, cách chống trùng lịch
  trong giao dịch. Tham khảo **HOLO Motel** (`D:/ai_code/holo_motel`) cho hợp đồng, cọc, hóa đơn theo kỳ và
  thanh lý.
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.**
- Quy tắc nghiệp vụ theo mã trong `02-dac-ta.md`; test đặt tên theo mã (ví dụ `BR-B02 chống trùng khung giờ…`).
- Giấy phép & miễn trừ bắt buộc theo khuôn (mục 9 `KHUON-DU-AN.md`): `MIEN-TRU-TRACH-NHIEM.md`,
  `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Coworking |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `CoworkingHoloAI` |
| Repo | GitHub `sondv18/holo_coworking` (chưa tạo) — thư mục máy `D:/ai_code/holo_coworking` |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\CoworkingHoloAI\data` (tệp `coworking.db`, bản sao lưu `coworking-*.db`) |
| Tiền tố biến môi trường | `CK_` (`CK_DATA_DIR`, `CK_WEB_DIR`, `CK_PORT`, `CK_MODE`, `CK_ALLOW_LAN`, `CK_PUBLIC_HOSTS`) |
| Khóa localStorage | `ck.` |
| Cookie phiên | `cksid` |
| Gói | `@coworking/shared`, `@coworking/web`, `@coworking/server` |
| Cổng mặc định | 48140 (Vite khi phát triển: 48141) |
| Ảnh Docker | `ghcr.io/sondv18/holo_coworking` |

> Đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry) — máy đã cài sẽ mất dữ
> liệu. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung ✅
- Sao chép HOLO Sport (bỏ node_modules, release, .git, .devdata) → đổi tên theo bảng trên, phiên bản 0.1.0 ở
  cả 4 `package.json`, cookie phiên `cksid`, biểu tượng tòa nhà (favicon, màn đăng nhập, `launcher/assets/app.ico`),
  quét chữ của ngành cũ (giao diện, `en.ts`, tài liệu, miễn trừ, bảo mật, bộ cài).
- Bỏ nghiệp vụ sân (đặt sân, phiên chơi tính giờ, quầy nước, bảng giá giờ); lõi mới `cowork.ts`, `dto.ts`.
- Vai trò Chủ cơ sở / Quản lý / Kế toán / Lễ tân / Nhân viên vận hành và ma trận quyền (mục 12 `02-dac-ta.md`).
- Migration `0001`…`0007` viết lại (chưa phát hành).

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Chỗ ngồi, phòng họp, gói, hợp đồng, hóa đơn → bản 0.1 ✅

| STT | Màn hình | Ghi chú |
|---|---|---|
| 1 | Lễ tân | tình trạng khu / chỗ, check-in theo gói hoặc vé ngày, khách đi cùng, check-out, hủy lượt (BR-V01..V06) |
| 2 | Phòng họp | lịch theo ngày, đặt + báo giá, trừ gói + phí vượt, nhận phòng, đổi lịch, gia hạn, hủy, không đến; danh sách + Excel (BR-B01..B09) |
| 3 | Gói thuê | bán, số dư, lịch sử trừ / hoàn, gia hạn, hủy có gợi ý hoàn tiền (BR-P01..P05) |
| 4 | Hội viên & công ty | hồ sơ, công ty, gói đang dùng, công nợ |
| 5 | Hợp đồng văn phòng | lập, thu cọc, hóa đơn tháng hàng loạt, sửa / gia hạn, thanh lý cấn trừ cọc (BR-H01..H05) |
| 6 | Dịch vụ phát sinh | in ấn trừ gói, đồ uống, nhận thư; hủy khoản; gom lập hóa đơn (BR-D01..D02) |
| 7 | Hóa đơn & công nợ | thu nhiều lần, hoàn, điều chỉnh, hủy, in 58 / 80 mm; công nợ theo tài khoản (BR-M01..M06) |
| 8 | Ca thu ngân | mở / đóng ca, đối soát tiền mặt (BR-C01..C02) |
| 9 | Không gian & gói | không gian, gói thuê, dịch vụ, bảo trì (BR-S01..S02, B09) |
| 10 | Tổng quan, Báo cáo | công suất, doanh thu theo loại / không gian, tỷ lệ gia hạn, đối soát sử dụng, Excel (BR-R01..R04) |
| 11 | Nhật ký, Nhân viên, Cài đặt | giữ từ khuôn; Cài đặt thêm **chính sách vận hành**, dữ liệu mẫu coworking (BR-K01..K02) |

**Xong khi:** typecheck, lint, test, build qua; chạy thử trên cổng 48140 với dữ liệu mẫu.

## Giai đoạn 2
Cổng hội viên tự phục vụ (xem số dư, đặt phòng họp, tải hóa đơn); nhắc gia hạn / hóa đơn đến hạn qua Zalo /
email; thanh toán QR tự đối soát; gói theo công ty (nhiều hội viên dùng chung hạn mức); in phiếu check-in / thẻ
khách; giá phòng họp theo khung giờ cao điểm; báo cáo theo hội viên / công ty.

## Giai đoạn 3
Nhiều chi nhánh (hội viên dùng gói ở mọi chi nhánh); tích hợp khóa cửa / thẻ từ ra vào; hóa đơn điện tử; kế
toán tổng hợp.

## Đổi tên khi sao chép tiếp

Bản sao **phải đổi tên cookie phiên** `SESSION_COOKIE` ở `apps/server/src/http/app.ts` (HOLO Coworking dùng
`cksid`): cookie không phân biệt cổng, hai phần mềm chạy cùng `127.0.0.1` mà trùng tên cookie sẽ đăng xuất lẫn
nhau. Đổi cùng lúc với tên kỹ thuật, tiền tố biến môi trường, khóa localStorage và cổng.
