# HOLO Coworking — ghi chú cho Claude

- Phần mềm quản lý văn phòng chia sẻ: chỗ ngồi linh hoạt / cố định, văn phòng riêng thuê theo hợp đồng,
  phòng họp đặt theo giờ, gói thuê ngày / tuần / tháng kèm giờ phòng họp, trang in, lượt khách. Dựng từ khuôn
  HOLO Sport (+ HOLO Motel cho hợp đồng / hóa đơn kỳ). Nghiệp vụ và mã quy tắc (BR-S không gian, BR-P gói,
  BR-V check-in, BR-B phòng họp, BR-H hợp đồng, BR-D dịch vụ, BR-M tiền, BR-C ca, BR-K kiểm soát, BR-R báo cáo)
  ở `docs/02-dac-ta.md`. Test đặt tên theo mã (`tests/cowork.test.ts`, `packages/shared/src/shared.test.ts`).
- **Lõi thuần** `packages/shared/src/cowork.ts` (ngày, hạn gói, số dư, làm tròn giờ ngồi, phí phòng họp, chính
  sách hủy, tính tiền thuê theo ngày); schema / DTO `dto.ts`; vai trò `roles.ts`; giờ `time.ts`.
- Máy chủ `apps/server/src/app/`: `catalog` (không gian, gói, dịch vụ), `members`, `subs` (gói đã bán, sổ
  `sub_usage`), `visits` (check-in), `rooms` (phòng họp, bảo trì), `contracts`, `charges`, `billing` (khoản,
  hóa đơn, thu / hoàn / điều chỉnh, công nợ, ca), `reports`, `demo`. Kiểm tra trùng (`assertRoomFree`,
  chỗ cố định, văn phòng) luôn chạy **trong** `ctx.db.tx` cùng lệnh ghi.
- Mọi khoản phải thu là một dòng `charges`; hóa đơn gom khoản của một tài khoản (hội viên / công ty). Hóa đơn
  đã lập không sửa dòng: điều chỉnh bằng `invoice_adjustments`, tiền ở `payments` (payment / refund /
  deposit_in / deposit_out; hình thức `deposit` = cấn trừ cọc, không qua ca).
- Số dư gói = hạn mức trong `plan_json` − tổng `sub_usage` (dương là trừ, âm là hoàn). Trạng thái gói, hợp
  đồng, hóa đơn **suy ra**, không lưu; không có tiến trình nền. Gói chụp `plan_json`, lượt đặt phòng chụp
  chính sách lúc tạo.
- Thao tác tạo dữ liệu / tiền mang `clientKey` (web: `useStableKey`). Máy chủ báo thay đổi qua SSE `/events`
  với loại `desk | rooms | subs | money | catalog` (`ctx.notify`, web `lib/live.ts`).
- Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite 7 + Tailwind 4),
  `packages/shared` (alias `@coworking/shared`).
- Tên kỹ thuật `CoworkingHoloAI`; tiền tố biến `CK_`; cổng 48140 (Vite 48141); localStorage `ck.`; cookie phiên
  `cksid`. Xem `docs/03-ke-hoach.md`.
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (dạng `D:/` không
  chạy trong Git Bash). `npx` không chạy với node portable: dùng `pnpm exec vitest run <file>`.
  Sửa hàng loạt nhiều tệp bằng script Node (sed + xargs trong Git Bash dễ treo).
- Kiểm tra trước khi commit: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
- Giao diện tiếng Việt qua `t()`; câu mới phải có bản tiếng Anh: `node scripts/i18n.mjs missing f.json` rồi `merge f.json`.
- Mọi route API ở `apps/server/src/http/routes.ts`; kiểm quyền bằng `requirePerm` theo `packages/shared/src/roles.ts`.
- Tiền lưu số nguyên đồng. Thời gian lưu mili-giây UTC; ngày nghiệp vụ `yyyy-mm-dd` và lịch phòng họp theo múi giờ cơ sở.
- Migration chỉ thêm mới trong `db/migrations.ts`, không sửa migration đã phát hành (bản 0.1 chưa phát hành).
- Máy chủ đọc `index.html` một lần lúc khởi động: build lại web thì phải khởi động lại máy chủ.
- Không font-weight 800 (dùng 700). Không nhúng khóa / mật khẩu mặc định vào mã. Giấy phép & miễn trừ
  bắt buộc (MIEN-TRU-TRACH-NHIEM / DIEU-KHOAN-BO-SUNG / SECURITY + ô đồng ý Thiết lập lần đầu).
