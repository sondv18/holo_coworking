# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Coworking

Tiền lưu **số nguyên đồng**. Thời gian lưu **mili-giây UTC**; "ngày" nghiệp vụ (`yyyy-mm-dd`), giờ mở cửa,
lịch phòng họp tính theo **múi giờ của cơ sở** (Cài đặt). Máy chủ luôn tự tính lại tiền, không tin số do giao
diện gửi lên. Trạng thái của gói, hợp đồng, hóa đơn **suy ra** từ ngày và số liệu, không lưu tay, không có
tiến trình chạy nền. Test đặt tên theo mã quy tắc (`tests/cowork.test.ts`, `packages/shared/src/shared.test.ts`).

Lõi thuần (không truy cập cơ sở dữ liệu): `packages/shared/src/cowork.ts`. Schema vào / DTO: `dto.ts`.
Máy chủ: `apps/server/src/app/*.ts`, route ở `apps/server/src/http/routes.ts`.

Mã chứng từ (theo ngày, tăng dần): gói `GT…`, check-in `CI…`, phòng họp `PH…`, hợp đồng `HDT…`, khoản phát
sinh `PS…`, hóa đơn `HD…`, điều chỉnh `DC…`.

---

## 1. Không gian, gói thuê, dịch vụ (BR-S)
- **Không gian** (`spaces`): mã (duy nhất), tên, loại, tầng / khu, sức chứa, diện tích, tiện ích, giá giờ, vé
  ngày, giá tháng tham khảo, thứ tự, `active`.

  | Loại | Ý nghĩa của sức chứa / giá |
  |---|---|
  | `hot_desk` chỗ ngồi linh hoạt | một **khu** nhiều chỗ; sức chứa = số chỗ; vé ngày cho khách không gói; giá giờ = phí vượt giờ của gói theo giờ |
  | `fixed_desk` chỗ ngồi cố định | một chỗ, giữ cho đúng một gói chỗ cố định |
  | `private_office` văn phòng riêng | thuê theo hợp đồng; giá tháng gợi ý khi lập hợp đồng |
  | `meeting_room` phòng họp | đặt theo giờ; sức chứa = số người tối đa; giá giờ |

- **BR-S01** Không gian đã có dữ liệu sử dụng (check-in, lượt đặt, hợp đồng, gói) thì không đổi loại được;
  ngừng dùng bằng `active = false`.
- **Gói thuê** (`plans`): tên, loại chỗ (linh hoạt / cố định), thời hạn (`count` × ngày / tuần / tháng), cách
  dùng `unlimited` (không giới hạn lượt) · `entries` (số lượt vào) · `hours` (số giờ ngồi), phút phòng họp kèm
  gói, trang in kèm gói, lượt khách miễn phí, giá.
- **BR-S02** Hạn mức của gói đã bán theo từng loại số dư: lượt vào (gói theo lượt), phút ngồi (gói theo giờ =
  số giờ × 60), phút phòng họp, trang in, lượt khách. Gói theo lượt / giờ phải có hạn mức > 0.
- Gói đã bán **chụp** điều kiện gói (`plan_json`) lúc bán: sửa gói chỉ áp dụng cho lần bán sau.
- **Dịch vụ** (`services`): tên, loại (`print` in ấn, `drink` đồ uống, `mail` nhận thư, `other`), đơn vị, giá.
- **Bảo trì** (`space_blocks`): khoảng thời gian khóa một không gian, có lý do. **BR-B09** (mục 4).

## 2. Hội viên và công ty
- **Công ty** (`companies`): tên, mã số thuế (duy nhất nếu có), người liên hệ, điện thoại, email, địa chỉ.
- **Hội viên** (`members`): tên, điện thoại, email, mã thẻ (duy nhất nếu có), công ty (tùy chọn), `active`.
  Khách vãng lai mua vé ngày cũng là hội viên (tạo nhanh ở màn check-in).
- Tài khoản nhận hóa đơn là **hội viên** hoặc **công ty** (`account_type`, `account_id`).

## 3. Gói đã bán (BR-P) — `subscriptions`, `sub_usage`
Số dư = hạn mức trong `plan_json` − tổng `sub_usage` theo loại (dòng dương là trừ, dòng âm là hoàn). Mỗi
dòng sổ sử dụng ghi nguồn (check-in, phòng họp, khoản in…) để đối soát.

- **BR-P01 Bán gói.** Ngày hết hạn = ngày bắt đầu + thời hạn − 1 (tháng lịch; 31/1 + 1 tháng → hết 28/29/2).
  Giá chốt vào gói; lập **hóa đơn gói** (loại `plan`) cho hội viên hoặc công ty của hội viên; thu ngay một
  phần / đủ hoặc ghi nợ; giảm giá cần quyền `payment.discount` và lý do. Trạng thái suy ra: *Chưa tới ngày*,
  *Đang hiệu lực*, *Hết lượt / giờ*, *Hết hạn*, *Đã hủy*.
- **BR-P02 Chỗ cố định.** Gói chỗ cố định phải gán đúng một chỗ `fixed_desk`; một chỗ không bị hai gói còn
  hiệu lực giữ trùng ngày (kiểm tra trong giao dịch ghi). Gói linh hoạt không gán chỗ.
- **BR-P03 Gia hạn.** Gói mới bắt đầu ngày sau ngày hết hạn của gói cũ (gói cũ đã hết hạn thì từ hôm nay),
  giữ chỗ cố định, theo giá gói hiện tại (hoặc đổi sang gói cùng loại chỗ); số dư **không** cộng dồn. Một gói
  chỉ được gia hạn một lần (`renewed_from_id` duy nhất); gói đã hủy không gia hạn.
- **BR-P04 Hủy gói & hoàn tiền.** Cần `sub.cancel` (hoàn tiền > 0 cần thêm `payment.refund`) và lý do. Gợi ý
  hoàn = giá × tỷ lệ còn lại, lấy **tỷ lệ nhỏ hơn** giữa số ngày còn lại và hạn mức lượt / giờ còn lại; chưa
  tới ngày thì hoàn đủ; không vượt số đã thu; làm tròn xuống 1.000đ. Hóa đơn gói được điều chỉnh về đúng số
  giữ lại (chứng từ điều chỉnh có lý do). Đang check-in bằng gói thì phải check-out trước.
- **BR-P05** Khi hội viên có nhiều gói hợp lệ, check-in / phòng họp dùng gói **sắp hết hạn trước**.

## 4. Chỗ ngồi: check-in / check-out (BR-V) — `visits`
- **BR-V01** Check-in vào khu `hot_desk` hoặc chỗ `fixed_desk` của chính gói. Có gói đang hiệu lực đúng loại
  chỗ thì dùng gói; không có gói (hoặc chọn không dùng) thì tính **vé ngày** theo giá của khu. Một hội viên
  chỉ có **một lượt đang ở** (chỉ mục duy nhất khi `status = 'in'`). Khu đang bảo trì không check-in được.
- **BR-V02** Gói theo lượt: trừ **một lượt mỗi ngày**; vào lại trong cùng ngày không trừ thêm. Hết lượt thì
  không dùng gói được.
- **BR-V03** Gói theo giờ: khi check-out trừ số phút ngồi làm tròn **lên** theo bước của chính sách (mặc
  định 15 phút, tối thiểu một bước); phần vượt số dư tính **phí vượt giờ** theo giá giờ của khu (làm tròn lên
  1.000đ) thành khoản chưa thu.
- **BR-V04** Khu linh hoạt không vượt **sức chứa**, tính cả khách đi cùng đang ở.
- **BR-V05 Khách đi cùng**: trừ lượt khách miễn phí trong gói; hết lượt thì mỗi khách một khoản phí khách
  theo chính sách.
- **BR-V06 Hủy lượt** check-in nhầm: cần `desk.void` và lý do; hoàn lượt / phút / lượt khách đã trừ và hủy các
  khoản phí chưa lập hóa đơn của lượt đó.

## 5. Phòng họp (BR-B) — `room_bookings`
Lượt đặt chụp chính sách lúc tạo. Trạng thái: `confirmed` đã đặt → `checked_in` đang họp → `completed`; hoặc
`cancelled`, `no_show`.

- **BR-B01 Khung giờ.** Giờ bắt đầu và thời lượng theo bước lịch (15 / 30 / 60 phút), ≥ thời lượng tối thiểu,
  ≤ 24 giờ, không đặt khung đã qua; số người không vượt sức chứa phòng.
- **BR-B02 Chống trùng.** Kiểm tra giao nhau `[bắt đầu, kết thúc)` với lượt đặt đang hiệu lực và khoảng bảo
  trì của phòng **trong cùng giao dịch ghi** (`BEGIN IMMEDIATE`): hai máy đặt cùng lúc chỉ một bên được, bên
  kia nhận `ROOM_TAKEN` kèm mã lượt trùng. Khung nối tiếp đúng giờ được phép.
- **BR-B03** Báo giá (`/rooms/quote`) trả về số phút, phút trừ gói, phút vượt, phí, lỗi khung giờ, lượt trùng
  — giao diện hiện trước khi đặt; máy chủ tính lại khi ghi.
- **BR-B04 Trừ gói rồi tính phí vượt.** Hội viên có gói còn phút phòng họp: trừ tối đa số phút còn lại; phần
  vượt × giá giờ của phòng, làm tròn lên 1.000đ → **khoản phát sinh** loại `meeting` vào tài khoản hội viên
  (hoặc công ty nếu đặt cho công ty). Khách ngoài / công ty: tính toàn bộ.
- **BR-B05 Hủy.** Cơ sở hủy (bảo trì, sự cố) hoặc khách hủy trước giờ họp ≥ *hủy miễn phí* (mặc định 24 giờ):
  hoàn phút đã trừ, hủy khoản phí. Hủy muộn: phút **không** hoàn, giữ *% phí vượt* (mặc định 50%) thành khoản
  phí hủy, phần còn lại bỏ. Lượt đang họp hoặc đã xong không hủy được.
- **BR-B06 Đổi lịch** (phòng / giờ): chống trùng trừ chính nó, tính lại trừ gói và phí; sát giờ họp hơn
  *đổi lịch trước* (mặc định 2 giờ) cần `room.override`. Có lý do, ghi nhật ký giờ cũ / mới.
- **BR-B07 Gia hạn khi đang họp**: chỉ lùi giờ kết thúc, khi khung sau còn trống.
- **BR-B08 Không đến**: chỉ đánh dấu khi đã quá giờ bắt đầu + *không đến sau* (mặc định 15 phút) và chưa
  nhận phòng; áp như hủy muộn.
- **BR-B09 Bảo trì**: khóa một không gian trong khoảng giờ; không chồng lên lượt đặt đang hiệu lực (báo
  `BOOKED` kèm mã lượt), chặn đặt / check-in trong khoảng khóa; bỏ khóa có ghi nhật ký.

## 6. Hợp đồng văn phòng riêng (BR-H) — `contracts`
Hợp đồng: công ty, văn phòng (`private_office`), từ ngày – đến ngày, tiền thuê tháng, tiền cọc, số chỗ, thẻ
ra vào, ghi chú. Trạng thái suy ra: *Chưa bắt đầu*, *Đang hiệu lực*, *Đã hết hạn*, *Đã thanh lý*.

- **BR-H01** Một văn phòng không có hai hợp đồng chồng ngày (kiểm tra trong giao dịch).
- **BR-H02 Cọc**: thu cọc vào sổ tiền loại `deposit_in` (qua ca), không quá số cọc trên hợp đồng; cọc đang giữ
  = vào − ra.
- **BR-H03 Hóa đơn tháng**: *Lập hóa đơn tháng* cho kỳ `yyyy-mm` lập **một hóa đơn / hợp đồng / kỳ** (chỉ mục
  duy nhất), chạy lại không tạo trùng. Đủ tháng = giá tháng; tháng lẻ (bắt đầu / kết thúc giữa tháng) tính theo
  số ngày / số ngày của tháng, làm tròn 1.000đ. Hóa đơn gộp thêm các khoản phát sinh chưa lập của công ty. Hạn
  thanh toán = ngày lập + *hạn thanh toán* (mặc định 7 ngày).
- **BR-H04 Sửa / gia hạn**: đổi ngày kết thúc, số chỗ, thẻ ra vào, ghi chú — có lý do, ghi nhật ký; không đổi
  ngày kết thúc thành chồng lên hợp đồng khác.
- **BR-H05 Thanh lý**: chọn ngày kết thúc thực tế (trong thời hạn), bồi thường hư hỏng, lý do. *Xem quyết toán*
  chạy cùng mã rồi hoàn tác. Khi ghi: tiền thuê đã lập vượt ngày kết thúc được **điều chỉnh giảm** (chứng từ),
  bồi thường thành khoản `damage`, công nợ của hợp đồng được **cấn trừ từ cọc** (hình thức `deposit`, không qua
  ca), cọc còn dư hoàn cho công ty (`deposit_out`, qua ca); cọc không đủ thì công ty còn nợ.

## 7. Khoản phát sinh (BR-D) — `charges`
Mọi khoản phải thu đều là một dòng `charges` gắn tài khoản: gói, vé ngày, vượt giờ ngồi, khách đi cùng, phòng
họp, phí hủy, in ấn, đồ uống, nhận thư, khác, tiền thuê, bồi thường. Khoản chưa có `invoice_id` là **chưa lập
hóa đơn**.

- **BR-D01 In ấn**: trừ trang in còn trong gói của hội viên (hội viên của tài khoản, hoặc hội viên được chọn
  khi ghi cho công ty) trước, phần vượt tính tiền; khoản ghi số trang trừ gói.
- **BR-D02 Hủy khoản**: chỉ khoản chưa lập hóa đơn, cần `charge.void` và lý do; khoản gói / tiền thuê không
  hủy ở đây (hủy gói, điều chỉnh hợp đồng). Hủy khoản in thì hoàn trang in đã trừ.

## 8. Hóa đơn và tiền (BR-M) — `invoices`, `invoice_adjustments`, `payments`
Hóa đơn gom các khoản của **một** tài khoản; loại `sale` (dịch vụ), `plan` (gói), `monthly` (tiền thuê),
`settlement` (thanh lý). Tổng = cộng dòng − giảm giá + điều chỉnh; đã thu = thu − hoàn; còn nợ = tổng − đã thu.
Trạng thái suy ra: *Chưa thu*, *Thu một phần*, *Đã thu đủ*, *Đã hủy*; *Quá hạn* khi còn nợ và quá hạn thanh toán.

- **BR-M01** Hóa đơn đã lập **không sửa dòng**: mọi thay đổi bằng chứng từ liên kết (điều chỉnh, thu, hoàn).
- **BR-M02** Thu nhiều lần, mỗi lần một dòng sổ tiền; **không thu quá** số còn nợ.
- **BR-M03** Giảm giá khi lập hóa đơn / bán gói cần `payment.discount` và lý do ≥ 3 ký tự; không vượt số tiền.
- **BR-M04** Điều chỉnh (+ tăng, − giảm) cần `invoice.adjust` và lý do; không làm tổng âm. **Hủy hóa đơn** chỉ
  khi chưa thu đồng nào, trả các khoản về *chưa lập*; hóa đơn gói không hủy (hủy gói thay thế).
- **BR-M05** Hoàn tiền cần `payment.refund`, lý do, không vượt số đã thu.
- **BR-M06 Chống gửi trùng**: mọi thao tác tạo dữ liệu / tiền mang `clientKey` (giao diện giữ cùng khóa tới khi
  thành công); gửi lại khi mất kết nối trả kết quả cũ, không tạo bản ghi thứ hai.
- Hình thức: tiền mặt, chuyển khoản, thẻ; `deposit` = cấn trừ cọc (chỉ khi thanh lý).

## 9. Ca thu ngân (BR-C) — `shifts`
- **BR-C01** Khi bật *bắt buộc mở ca* (mặc định), mọi khoản thu / hoàn / cọc bằng tiền mặt, chuyển khoản, thẻ
  phải có ca đang mở của người thu (`NO_SHIFT`); mỗi người một ca mở. Cấn trừ cọc không qua ca.
- **BR-C02** Đóng ca: tiền mặt phải có = đầu ca + thu tiền mặt − chi tiền mặt (hoàn, trả cọc) ± cọc tiền mặt;
  nhập tiền đếm được → chênh lệch. Quản lý / kế toán (`shift.all`) xem và đóng ca của người khác.

## 10. Kiểm soát chung (BR-K)
- **BR-K01 Nhật ký** (`audit_log`): người, thời điểm, hành động, đối tượng, giá trị trước / sau, lý do — cho bán /
  gia hạn / hủy gói, check-in / hủy lượt, đặt / đổi / hủy phòng, hợp đồng, khoản, hóa đơn, thu / hoàn, điều chỉnh,
  giảm giá, ca, danh mục, tài khoản. Màn *Nhật ký* lọc theo loại, ngày, từ khóa.
- **BR-K02 Phân quyền** theo vai trò (mục 12); máy chủ luôn kiểm lại (`requirePerm`), giao diện chỉ ẩn nút.
- Tìm kiếm, lọc ở mọi danh sách; xuất Excel lượt đặt phòng họp và báo cáo; sao lưu tự động hằng ngày, trước
  nâng cấp, khi thoát và sao lưu tay; đối soát cuối ca (BR-C02) và cuối kỳ (BR-R04).
- Cập nhật tức thời: máy chủ báo loại dữ liệu vừa đổi qua SSE `/events` (`desk`, `rooms`, `subs`, `money`,
  `catalog`), màn hình đang mở tự tải lại.

## 11. Báo cáo (BR-R)
Theo khoảng ngày; xuất Excel cùng nội dung.
- **BR-R01 Doanh thu** ghi nhận theo hóa đơn lập trong kỳ (không tính hóa đơn hủy): tổng, giảm giá, điều chỉnh,
  thuần; theo **loại khoản** và theo **không gian**. Tiền thu theo hình thức, tiền hoàn.
- **BR-R02 Công suất**: chỗ linh hoạt = lượt × ngày / (sức chứa × số ngày), thời gian ngồi trung bình; phòng
  họp = phút đã đặt / phút mở cửa, số lượt, hủy, không đến; văn phòng lấp đầy = văn phòng có hợp đồng hiệu lực.
- **BR-R03 Tỷ lệ gia hạn** = gói hết hạn trong kỳ đã được gia hạn / gói hết hạn trong kỳ.
- **BR-R04 Đối soát sử dụng gói**: tổng trừ và tổng hoàn theo loại số dư (lượt, phút ngồi, phút phòng họp, trang
  in, lượt khách) — khớp với sổ `sub_usage`.

## 12. Phân quyền (`packages/shared/src/roles.ts`)
| Quyền | Chủ cơ sở | Quản lý | Kế toán | Lễ tân | Nhân viên vận hành |
|---|:-:|:-:|:-:|:-:|:-:|
| `desk.view` xem lễ tân, hội viên, gói | ✓ | ✓ | ✓ | ✓ | ✓ |
| `desk.checkin` check-in / out, khách | ✓ | ✓ | | ✓ | ✓ |
| `desk.void` hủy lượt check-in | ✓ | ✓ | | | |
| `room.view` xem lịch phòng họp | ✓ | ✓ | ✓ | ✓ | ✓ |
| `room.book` đặt, nhận phòng, đổi lịch | ✓ | ✓ | | ✓ | |
| `room.cancel` hủy, không đến | ✓ | ✓ | | ✓ | |
| `room.override` đổi lịch sát giờ | ✓ | ✓ | | | |
| `space.maintain` bảo trì không gian | ✓ | ✓ | | | |
| `member.manage` hội viên, công ty | ✓ | ✓ | ✓ | ✓ | |
| `sub.sell` bán / gia hạn gói | ✓ | ✓ | | ✓ | |
| `sub.cancel` hủy gói | ✓ | ✓ | | | |
| `contract.manage` hợp đồng, hóa đơn tháng | ✓ | ✓ | ✓ | | |
| `charge.create` ghi dịch vụ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `charge.void` hủy khoản | ✓ | ✓ | ✓ | | |
| `payment.process` lập hóa đơn, thu tiền | ✓ | ✓ | ✓ | ✓ | |
| `payment.discount` giảm giá | ✓ | ✓ | ✓ | | |
| `payment.refund` hoàn tiền | ✓ | ✓ | ✓ | | |
| `invoice.adjust` điều chỉnh, hủy hóa đơn | ✓ | ✓ | ✓ | | |
| `shift.own` / `shift.all` ca của mình / mọi ca | ✓ / ✓ | ✓ / ✓ | ✓ / ✓ | ✓ / | |
| `report.view`, `audit.view` | ✓ | ✓ | ✓ | | |
| `catalog.manage` không gian, gói, dịch vụ | ✓ | ✓ | | | |
| `backup.manage`, `settings.manage`, `users.manage` | ✓ | | | | |

Chính sách vận hành (Cài đặt): bước lịch phòng họp, thời lượng đặt tối thiểu, hủy miễn phí trước (giờ), % phí
giữ khi hủy muộn / không đến, không đến sau (phút), đổi lịch trước (giờ), làm tròn giờ ngồi (phút), phí khách đi
cùng, hạn thanh toán hóa đơn (ngày), báo gói sắp hết hạn trước (ngày).

## 13. Dữ liệu (`apps/server/src/db/migrations.ts`)
`0001_init` (users, sessions, audit_log, settings) · `0002_catalog` (spaces, plans, services, space_blocks) ·
`0003_members` (companies, members) · `0004_subscriptions` (subscriptions, sub_usage) · `0005_usage` (visits,
room_bookings) · `0006_contracts` · `0007_money` (shifts, charges, invoices, invoice_adjustments, payments).
Chỉ mục duy nhất giữ bất biến: một lượt đang ở / hội viên, một lần gia hạn / gói, một khoản tiền thuê và một hóa
đơn tháng / hợp đồng / kỳ. Migration chỉ thêm mới; bản 0.1 chưa phát hành nên còn sửa tại chỗ.

## 14. API (`/api/v1`, `apps/server/src/http/routes.ts`)
`spaces`, `plans`, `services`, `blocks` · `members`, `companies` · `subs` (+ `/renew`, `/cancel`), `usage` ·
`desk`, `visits` (+ `/guests`, `/checkout`, `/void`) · `calendar`, `rooms` (+ `quote`, `export`, `/reschedule`,
`/checkin`, `/complete`, `/cancel`, `/no-show`) · `contracts` (+ `/deposit`, `/terminate`, `generate`) ·
`charges` (+ `/void`) · `invoices` (+ `/pay`, `/refund`, `/adjust`, `/void`), `debts` · `shifts` · `dashboard`,
`reports` (+ `export`) · `audit`, `backups`, `policy`, `shop`, `users`, `demo/seed`, `events` (SSE).
