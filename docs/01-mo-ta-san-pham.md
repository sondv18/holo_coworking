# 01 · Mô tả sản phẩm — HOLO Coworking

**HOLO Coworking** là phần mềm quản lý **văn phòng chia sẻ** (coworking): khu **chỗ ngồi linh hoạt** (hot desk),
**chỗ ngồi cố định**, **văn phòng riêng** cho doanh nghiệp thuê theo hợp đồng, **phòng họp** đặt theo giờ. Cơ sở
bán **gói thuê** theo ngày / tuần / tháng cho hội viên (cá nhân hoặc nhân viên của công ty), gói kèm giờ phòng
họp, trang in và lượt khách đi cùng; lễ tân check-in trừ lượt / giờ vào gói; dịch vụ phát sinh (in ấn, đồ
uống, nhận thư) ghi vào tài khoản rồi gom thành hóa đơn.

Chạy trên một máy tính tại cơ sở (Windows, bộ cài một tệp) hoặc VPS (Docker); lễ tân, kế toán, quản lý dùng
chung qua trình duyệt trên máy tính, điện thoại, máy tính bảng.

## Ai dùng
| Vai trò | Việc chính |
|---|---|
| Chủ cơ sở | không gian, gói thuê, chính sách, tài khoản nhân viên, báo cáo, sao lưu |
| Quản lý | mọi việc vận hành; duyệt ngoại lệ (đổi lịch sát giờ, hủy gói hoàn tiền, giảm giá, điều chỉnh hóa đơn), bảo trì không gian |
| Kế toán | hợp đồng văn phòng, hóa đơn tháng, thu / hoàn tiền, điều chỉnh, công nợ, đối soát ca, báo cáo |
| Lễ tân | check-in / check-out, bán gói, đặt phòng họp, ghi dịch vụ, thu tiền, ca thu ngân |
| Nhân viên vận hành | xem tình trạng chỗ ngồi, check-in, xem lịch phòng họp, ghi dịch vụ |

## Luồng chính
1. **Bán gói**: chọn hội viên, gói (ví dụ *Gói tháng linh hoạt*, *Gói 10 lượt*, *Gói 40 giờ*, *Gói tháng chỗ
   cố định* kèm chỗ ngồi) → giá gói chốt vào gói đã bán, lập **hóa đơn gói**, thu ngay một phần / đủ hoặc ghi nợ;
   có thể lập hóa đơn cho công ty của hội viên.
2. **Check-in** ở màn *Lễ tân*: chọn hội viên → gói đang hiệu lực (trừ 1 lượt / ngày với gói theo lượt; gói
   theo giờ trừ phút khi check-out) hoặc **vé ngày** nếu không có gói; chọn khu chỗ ngồi (không vượt sức chứa,
   tính cả khách đi cùng). **Khách đi cùng** trừ lượt khách miễn phí trong gói, hết thì tính phí khách.
3. **Đặt phòng họp** trên lịch theo ngày (phòng × giờ): báo giá ngay — trừ phút phòng họp trong gói của hội
   viên, phần vượt tính theo giá giờ của phòng thành khoản chưa thu; chống trùng giờ trong giao dịch; nhận
   phòng, hoàn tất, đổi lịch / gia hạn, hủy theo chính sách (hủy sớm hoàn phút, hủy muộn giữ % phí vượt), không đến.
4. **Hợp đồng văn phòng riêng** cho công ty: tiền thuê tháng, cọc, số chỗ, thẻ ra vào → thu cọc → mỗi tháng
   bấm *Lập hóa đơn tháng* (tháng lẻ tính theo ngày, gộp dịch vụ phát sinh chưa lập của công ty) → thanh lý:
   tính lại tiền thuê tới ngày kết thúc, bồi thường hư hỏng, cấn trừ cọc, hoàn phần dư.
5. **Dịch vụ phát sinh**: in ấn (trừ trang in trong gói trước), đồ uống, nhận thư… ghi vào tài khoản hội viên
   hoặc công ty → chọn các khoản → *Lập hóa đơn* và thu.
6. **Hóa đơn & công nợ**: thu nhiều lần, hoàn tiền, điều chỉnh có lý do (không sửa dòng đã lập), hủy hóa đơn
   chưa thu; công nợ theo tài khoản, quá hạn theo hạn thanh toán.
7. **Ca thu ngân**: mở ca với tiền đầu ca, mọi khoản thu / chi gắn vào ca, đóng ca đếm tiền mặt → chênh lệch.
8. **Báo cáo**: doanh thu theo loại khoản và theo không gian, tiền thu theo hình thức, công suất chỗ ngồi và
   phòng họp, tỷ lệ lấp đầy văn phòng, tỷ lệ gia hạn, đối soát sử dụng gói; xuất Excel.

## Bản 0.1 có
Lễ tân (tình trạng khu chỗ ngồi, check-in / check-out, khách đi cùng, hủy lượt), Phòng họp (lịch ngày, đặt,
báo giá, nhận phòng, đổi lịch, hủy, không đến, danh sách + Excel), Gói thuê (bán, số dư, lịch sử trừ, gia hạn,
hủy có gợi ý hoàn tiền), Hội viên & công ty, Hợp đồng văn phòng (cọc, hóa đơn tháng, sửa / gia hạn, thanh lý),
Dịch vụ phát sinh, Hóa đơn & công nợ (in khổ 58 / 80 mm), Ca thu ngân, Không gian & gói & dịch vụ & bảo trì,
Tổng quan, Báo cáo + Excel, Nhật ký thao tác, Nhân viên, Cài đặt (cơ sở, chính sách vận hành, sao lưu, dữ liệu
mẫu, giao diện sáng / tối, tiếng Việt / English).

## Chưa có (giai đoạn sau)
Cổng tự phục vụ cho hội viên (đặt phòng họp, xem số dư), thanh toán trực tuyến, nhắc gia hạn qua Zalo / email,
khóa cửa / thẻ từ tích hợp, nhiều chi nhánh, hóa đơn điện tử.
