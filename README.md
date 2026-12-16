# HOLO Coworking

Phần mềm quản lý **văn phòng chia sẻ (coworking)**: chỗ ngồi linh hoạt và chỗ cố định, văn phòng riêng thuê theo hợp đồng, phòng họp đặt theo giờ. Bán **gói thuê** ngày / tuần / tháng (không giới hạn, theo lượt hoặc theo giờ ngồi) kèm giờ phòng họp, trang in, lượt khách đi cùng; check-in trừ lượt / giờ vào gói hoặc bán vé ngày; đặt phòng họp chống trùng giờ trong giao dịch, trừ giờ trong gói rồi tính phí vượt, hủy / đổi lịch theo chính sách; hợp đồng văn phòng có cọc, hóa đơn tháng tính theo ngày cho tháng lẻ, thanh lý cấn trừ cọc; dịch vụ phát sinh (in ấn, đồ uống, nhận thư); hóa đơn, công nợ, ca thu ngân, báo cáo công suất, doanh thu theo không gian và tỷ lệ gia hạn. Chạy trên máy Windows không cần mạng (điện thoại, máy tính bảng ở quầy vào qua Wi-Fi) hoặc trên VPS gắn tên miền.

Giấy phép: GPL-3.0-or-later. Dựng từ khuôn HOLO Sport (đặt chỗ) và HOLO Motel (hợp đồng, hóa đơn kỳ).

## Cách cơ sở dùng

```
Bán gói (hóa đơn gói, thu ngay / ghi nợ) → khách đến: Lễ tân check-in (trừ lượt / giờ, khách đi cùng) → check-out (vượt giờ)
Phòng họp: chọn ô trống trên lịch → báo giá (trừ phút trong gói + phí vượt) → nhận phòng → hoàn tất / đổi lịch / hủy
Văn phòng riêng: lập hợp đồng → thu cọc → hằng tháng lập hóa đơn tiền thuê → thanh lý cấn trừ cọc
Dịch vụ phát sinh (in, đồ uống, nhận thư) → gom thành hóa đơn → thu tiền trong ca thu ngân
```

Lõi nghiệp vụ: [packages/shared/src/cowork.ts](packages/shared/src/cowork.ts). Đặc tả: [docs/02-dac-ta.md](docs/02-dac-ta.md). Kế hoạch: [docs/03-ke-hoach.md](docs/03-ke-hoach.md).

## Trạng thái

Bản 0.1: lễ tân check-in / check-out, phòng họp (lịch, đặt, đổi lịch, hủy, không đến, bảo trì, Excel), gói thuê (bán, số dư, gia hạn, hủy hoàn tiền), hội viên & công ty, hợp đồng văn phòng (cọc, hóa đơn tháng, thanh lý), dịch vụ phát sinh, hóa đơn + chứng từ điều chỉnh, công nợ, ca thu ngân & đối soát, tổng quan, báo cáo + Excel, nhật ký thao tác, sao lưu, dữ liệu mẫu; vai trò Chủ cơ sở / Quản lý / Kế toán / Lễ tân / Nhân viên vận hành; giao diện sáng/tối, tiếng Việt/English; bản Windows và VPS. Cổng hội viên tự phục vụ, nhắc gia hạn, thanh toán trực tuyến: giai đoạn 2.

## Chạy khi phát triển

Cần Node 26 và pnpm 10.

```bash
pnpm install
pnpm dev          # máy chủ :48140 (tsx watch) + giao diện Vite :48141
pnpm typecheck && pnpm lint && pnpm test
pnpm build        # apps/web/dist + apps/server/dist/main.cjs
```

Chạy bản đã build:

```bash
CK_WEB_DIR=apps/web/dist node apps/server/dist/main.cjs
```

Mở trình duyệt tại địa chỉ máy chủ in ra, tạo tài khoản chủ cơ sở.

## Cài trên VPS

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_coworking/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Docker + Caddy (HTTPS tự động), sao lưu hằng ngày. Chi tiết: [docs/04-cai-dat-vps.md](docs/04-cai-dat-vps.md).

## Biến môi trường

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `CK_DATA_DIR` | Thư mục dữ liệu (`coworking.db`, `secret.key`, log) | `%LOCALAPPDATA%\CoworkingHoloAI\data` hoặc `~/.local/share/CoworkingHoloAI/data` |
| `CK_PORT` | Cổng | 48140 (chế độ máy tự tìm cổng trống) |
| `CK_WEB_DIR` | Thư mục giao diện đã build | — |
| `CK_SECRET` | Chuỗi bí mật để mã hóa thông tin nhạy cảm (nên đặt trên VPS); nếu trống tự sinh `secret.key` | — |
| `CK_MODE` | `desktop` hoặc `server` (VPS) | desktop |
| `CK_PUBLIC_HOSTS` | Tên miền được phép (chế độ server) | — |
| `CK_SETUP_TOKEN` | Mã bắt buộc khi tạo tài khoản chủ trên VPS | sinh ngẫu nhiên, in ra log và file `setup-token.txt` |
| `CK_HOST`, `CK_ALLOW_LAN` | Địa chỉ lắng nghe (server); cho máy khác trong LAN truy cập (desktop) | 127.0.0.1 ở desktop, 0.0.0.0 ở server |
| `CK_SECURE_COOKIE`, `CK_TRUST_PROXY` | Cookie chỉ qua HTTPS; IP proxy tin cậy (sau Caddy/Nginx) | 1; loopback,uniquelocal |
| `CK_BACKUP_DIR`, `CK_BACKUP_KEEP` | Thư mục sao lưu hằng ngày; số bản giữ lại | `<dữ liệu>/backups`; 14 |

## Cấu trúc

```
apps/server     Fastify 5 + node:sqlite, API /api/v1
apps/web        React 19 + Vite + Tailwind 4 + TanStack Query
packages/shared Kiểu dữ liệu, Zod, vai trò/quyền, bản dịch
tests           Test API bằng vitest
docs            Mô tả, đặc tả, kế hoạch
```

Tài liệu chi tiết: [docs/README.md](docs/README.md).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Coworking được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
