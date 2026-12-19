// SPDX-License-Identifier: GPL-3.0-or-later
// Bản dịch tiếng Anh của module Hướng dẫn. Khóa = câu tiếng Việt gốc (như packages/shared/src/i18n/en).
// Để riêng trong module để chép sang app HOLO khác chỉ cần chép cả thư mục onboarding/.
const en: Record<string, string> = {
  // Giao diện chung
  'Hướng dẫn': 'Guide',
  'Hướng dẫn màn này': 'Guide for this screen',
  'Tiếp': 'Next',
  'Trước': 'Back',
  'Xong': 'Done',
  'Đóng': 'Close',
  'Bước {current}/{total}': 'Step {current}/{total}',
  'Xem': 'Start',
  'Xem lại': 'Replay',
  'Đã xem': 'Viewed',
  'Có cập nhật': 'Updated',
  'Mới': 'New',
  'Tất cả hướng dẫn': 'All guides',
  'Hướng dẫn từng bước': 'Step-by-step guides',
  'Bấm "Xem" để được chỉ từng bước ngay trên màn hình. Chỉ liệt kê các màn tài khoản của bạn được dùng.':
    'Click "Start" for an on-screen walkthrough. Only screens your account can use are listed.',
  'Hiện lại hướng dẫn cho người mới': 'Show beginner guides again',
  'Đã bật lại hướng dẫn cho người mới.': 'Beginner guides are back on.',
  'Bật hướng dẫn và mẹo trên màn hình': 'Show on-screen guides and tips',
  'Tắt thì không tự hiện hướng dẫn, ẩn nút ❓ và danh sách việc cần làm. Lưu riêng trên máy này cho tài khoản của bạn.':
    'When off, guides no longer start on their own and the ❓ button and to-do list are hidden. Saved on this device for your account.',
  'Hướng dẫn đang tắt. Bật lại để dùng nút ❓ và danh sách việc cần làm.': 'Guides are turned off. Turn them on to use the ❓ button and the to-do list.',
  'Hướng dẫn đã bị tắt khi đóng gói phần mềm.': 'Guides were disabled when this build was made.',
  'Hướng dẫn nhanh (văn bản)': 'Quick guide (text)',
  'Bản hướng dẫn dạng chữ hiện có bằng tiếng Việt.': 'The text guide is currently available in Vietnamese only.',
  'Không mở được hướng dẫn trên màn này.': 'Could not open the guide on this screen.',
  'Màn này chưa có hướng dẫn từng bước. Xem tất cả hướng dẫn?': 'This screen has no walkthrough yet. See all guides?',
  // Checklist
  'Việc cần làm để bắt đầu': 'Getting started',
  'Bấm một việc để được hướng dẫn từng bước.': 'Click a task for a step-by-step walkthrough.',
  '{done}/{total} việc': '{done}/{total} tasks',
  'Thu gọn': 'Collapse',
  'Mở rộng': 'Expand',
  'Ẩn': 'Hide',
  'Hiện danh sách việc cần làm': 'Show the to-do list',
  'Đã ẩn danh sách việc cần làm. Mở lại ở trang Hướng dẫn.': 'To-do list hidden. Reopen it from the Guide page.',
  'Tuyệt vời! Bạn đã hoàn thành các bước bắt đầu.': 'Great! You have finished getting started.',
  'Điền thông tin cơ sở': 'Fill in venue details',
  'Khai báo không gian và gói thuê': 'Set up spaces and plans',
  'Thêm hội viên đầu tiên': 'Add your first member',
  'Bán gói thuê đầu tiên': 'Sell your first plan',
  'Check-in lượt đầu tiên': 'Make the first check-in',
  'Xem báo cáo doanh thu': 'View the revenue report',
  // Tour: Chào mừng
  'Chào mừng đến HOLO Coworking': 'Welcome to HOLO Coworking',
  'Làm quen menu, ngôn ngữ và danh sách việc cần làm.': 'Get to know the menu, language and the to-do list.',
  'Hướng dẫn sẽ đi lần lượt qua các màn chính của cơ sở, theo đúng thứ tự làm việc: cài đặt, không gian và gói, hội viên, bán gói, check-in, phòng họp, hợp đồng văn phòng, dịch vụ, thu tiền, báo cáo. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.':
    'The guide walks through the main screens in working order: settings, spaces and plans, members, selling plans, check-in, meeting rooms, office contracts, services, payments, reports. Click "Next" to continue, "Skip" to stop; reopen and continue any time from the Guide page.',
  'Menu chính': 'Main menu',
  'Lễ tân, phòng họp, gói thuê, hội viên, hợp đồng, hóa đơn, báo cáo... Mỗi nhân viên chỉ thấy các màn mà vai trò của mình được dùng.':
    'Front desk, meeting rooms, plans, members, contracts, invoices, reports... Each staff member only sees the screens their role can use.',
  'Tiếng Việt / English': 'Tiếng Việt / English',
  'Đổi ngôn ngữ giao diện ngay tại đây. Lưu riêng trên từng máy.': 'Switch the interface language here. Saved per device.',
  'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của cơ sở). Bấm một việc để được hướng dẫn từng bước.':
    'A list of 6 tasks that tick themselves off when done (based on your venue data). Click a task for a step-by-step walkthrough.',
  'Cần trợ giúp?': 'Need help?',
  'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.':
    'The ❓ button in the corner opens the guide from this screen to the end, or this screen only. The Guide page in the menu replays everything or continues where you left off.',
  // Tour: Bắt đầu (nhân viên)
  'Bắt đầu làm việc': 'Getting started',
  'Bắt đầu': 'Start',
  'Làm quen menu và nút trợ giúp.': 'Get to know the menu and the help button.',
  'Hướng dẫn ngắn đi qua các màn bạn dùng hằng ngày. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại bất cứ lúc nào ở mục Hướng dẫn.':
    'A short guide through the screens you use every day. Click "Next" to continue, "Skip" to stop; reopen any time from the Guide page.',
  'Menu của bạn': 'Your menu',
  'Chỉ có các màn vai trò của bạn được dùng. Quản lý duyệt các thao tác như hủy lượt check-in, hoàn tiền, giảm giá.':
    'Only the screens your role can use. A manager approves actions such as voiding a check-in, refunds and discounts.',
  'Nút ❓ ở góc màn hình mở hướng dẫn của màn đang xem.': 'The ❓ button in the corner opens the guide for the current screen.',
  // Tour: Cài đặt
  'Thông tin cơ sở': 'Venue details',
  'Cài đặt': 'Settings',
  'Tên, địa chỉ, số điện thoại, giờ mở cửa, chính sách phòng họp, tài khoản nhận chuyển khoản.':
    'Name, address, phone, opening hours, meeting room policy, bank account for transfers.',
  'Điền tên, địa chỉ, số điện thoại và múi giờ. Các thông tin này hiện trên giao diện và in trên hóa đơn.':
    'Fill in the name, address, phone number and time zone. They appear in the app and on printed invoices.',
  'Vận hành': 'Operations',
  'Giờ mở cửa, giờ đóng cửa: dùng vẽ lịch phòng họp và tính công suất chỗ ngồi.':
    'Opening and closing hours: used for the meeting room calendar and seat occupancy.',
  'Tài khoản nhận chuyển khoản': 'Bank account for transfers',
  'Điền ngân hàng và số tài khoản để in trên hóa đơn cho hội viên, công ty chuyển khoản.':
    'Enter the bank and account number to print on invoices for members and companies paying by transfer.',
  'Chính sách vận hành': 'Operating policy',
  'Thẻ "Chính sách vận hành" đặt cách làm tròn giờ ngồi, phí hủy phòng họp sát giờ, xử lý khách không đến. Chính sách chốt vào từng lượt đặt lúc tạo.':
    'The "Operating policy" tab sets how seat time is rounded, late meeting room cancellation fees and no-shows. The policy is locked into each booking when it is created.',
  'Lưu thay đổi': 'Save changes',
  'Bấm "Lưu thay đổi" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.':
    'Click "Save changes" after editing. This task is ticked off once a phone number or address is set.',
  // Tour: Không gian & gói
  'Không gian, gói thuê và dịch vụ': 'Spaces, plans and services',
  'Không gian & gói': 'Spaces & plans',
  'Khu chỗ linh hoạt, chỗ cố định, văn phòng riêng, phòng họp và giá; các gói ngày, tuần, tháng; dịch vụ in ấn, đồ uống.':
    'Hot desk zones, fixed desks, private offices, meeting rooms and prices; day, week and month plans; printing and drinks.',
  'Khai báo cơ sở của bạn': 'Set up your venue',
  'Làm một lần lúc mới dùng, sửa khi đổi giá. Mọi màn khác (check-in, phòng họp, hợp đồng) lấy dữ liệu từ đây.':
    'Do this once when you start and edit it when prices change. Every other screen (check-in, meeting rooms, contracts) uses this data.',
  'Không gian, Gói thuê, Dịch vụ, Bảo trì': 'Spaces, Plans, Services, Maintenance',
  'Làm theo thứ tự: "Không gian" (khu chỗ linh hoạt có sức chứa, chỗ cố định, văn phòng riêng, phòng họp có giá giờ), rồi "Gói thuê" (ngày, tuần, tháng; không giới hạn, theo lượt hoặc theo giờ; kèm phút phòng họp, trang in, lượt khách), rồi "Dịch vụ" (in ấn, đồ uống, nhận thư). "Bảo trì" khóa một không gian trong vài ngày.':
    'In order: "Spaces" (hot desk zones with capacity, fixed desks, private offices, meeting rooms with hourly rates), then "Plans" (day, week, month; unlimited, per visit or per hour; with meeting room minutes, print pages, guest passes), then "Services" (printing, drinks, mail handling). "Maintenance" blocks a space for a few days.',
  // Tour: Hội viên
  'Hội viên và công ty': 'Members and companies',
  'Hội viên': 'Members',
  'Hồ sơ hội viên, mã thẻ, công ty thuê; công nợ theo từng tài khoản.': 'Member profiles, card codes, client companies; balances per account.',
  'Mỗi người dùng chỗ ngồi là một hội viên (tên, số điện thoại, mã thẻ ra vào). Hội viên của một công ty thì gắn vào công ty đó để hóa đơn, công nợ gom về công ty.':
    'Everyone who uses a seat is a member (name, phone, access card code). Link members to their company so invoices and balances roll up to the company.',
  'Hội viên / Công ty': 'Members / Companies',
  'Thẻ "Công ty" lưu tên, mã số thuế, người liên hệ để xuất hóa đơn và lập hợp đồng văn phòng. Bấm một dòng để xem gói đang dùng và công nợ.':
    'The "Companies" tab stores the name, tax code and contact person for invoices and office contracts. Click a row to see active plans and balance.',
  // Tour: Gói thuê
  'Bán gói thuê': 'Sell plans',
  'Gói thuê': 'Plans',
  'Bán gói cho hội viên, theo dõi số dư, gia hạn, hủy gói.': 'Sell plans to members, track balances, renew and cancel.',
  'Gói đã bán': 'Plans sold',
  'Bấm "Bán gói": chọn hội viên, gói và ngày bắt đầu. Máy lập hóa đơn cho hội viên hoặc công ty; thu ngay hoặc ghi nợ.':
    'Click "Sell plan": pick the member, plan and start date. An invoice is created for the member or company; collect now or leave it as a balance.',
  'Tìm và lọc gói': 'Search and filter plans',
  'Tìm theo mã gói, hội viên, số điện thoại; lọc gói đang hiệu lực, sắp hết hạn, đã hết. Bấm một gói để xem số dư phút phòng họp, trang in, lượt khách và lịch sử trừ / hoàn; gia hạn nối tiếp hoặc hủy gói có gợi ý hoàn tiền.':
    'Search by plan code, member or phone; filter active, expiring or expired plans. Click a plan to see remaining meeting minutes, print pages, guest passes and usage history; renew back to back or cancel with a suggested refund.',
  // Tour: Lễ tân
  'Lễ tân check-in': 'Front desk check-in',
  'Lễ tân': 'Front desk',
  'Chỗ còn trống theo khu, check-in trừ gói, khách lẻ vé ngày, check-out tính vượt giờ.':
    'Free seats by zone, check-in against plans, day passes for walk-ins, overtime charged at check-out.',
  'Check-in': 'Check-in',
  'Bấm "Check-in": chọn hội viên (gói tự trừ lượt hoặc giờ), hoặc bán vé ngày cho khách lẻ. Khách đi cùng hội viên trừ lượt khách của gói.':
    'Click "Check-in": pick a member (the plan deducts a visit or hours automatically), or sell a day pass to a walk-in. Guests of a member use the plan\'s guest passes.',
  'Chỗ ngồi theo khu': 'Seats by zone',
  'Mỗi ô là một khu chỗ linh hoạt (đang ngồi / sức chứa) hoặc một chỗ cố định (người đang thuê). Ô đỏ là đã kín, ô vàng là đang bảo trì.':
    'Each tile is a hot desk zone (in use / capacity) or a fixed desk (current tenant). Red means full, yellow means under maintenance.',
  'Đang ngồi và lượt trong ngày': 'In house and today\'s visits',
  '"Đang ngồi" cho biết ai vào lúc nào, ngồi bao lâu; bấm "Check-out" để máy tính phí vượt giờ nếu có. "Lượt trong ngày" xem lại mọi lượt đã ra.':
    '"In house" shows who arrived when and for how long; click "Check-out" to charge any overtime. "Today\'s visits" lists every visit that has ended.',
  // Tour: Phòng họp
  'Phòng họp': 'Meeting rooms',
  'Lịch phòng họp theo ngày, đặt theo giờ, trừ phút trong gói, hủy, không đến; xuất Excel.':
    'Daily meeting room calendar, hourly bookings, plan minutes deducted, cancellations, no-shows; Excel export.',
  'Phòng họp đặt theo giờ': 'Meeting rooms by the hour',
  'Hội viên còn phút phòng họp trong gói thì máy trừ gói, hết phút thì tính tiền theo giá giờ của phòng. Đặt cho hội viên hoặc công ty.':
    'If a member has meeting minutes left, they are deducted from the plan; otherwise the room\'s hourly rate is charged. Book for a member or a company.',
  'Lịch theo ngày': 'Daily calendar',
  'Mỗi hàng là một phòng, mỗi ô màu là một lượt đặt; vạch đỏ là giờ hiện tại. Bấm vào chỗ trống để đặt, máy chặn trùng giờ. Bấm lượt đặt để nhận phòng, gia hạn, đổi lịch, hủy hoặc đánh dấu không đến.':
    'Each row is a room, each colored block a booking; the red line is the current time. Click an empty slot to book; overlaps are blocked. Click a booking to start, extend, reschedule, cancel or mark a no-show.',
  'Danh sách lượt đặt': 'Booking list',
  'Thẻ "Danh sách lượt đặt" lọc theo khoảng ngày, xem phút trừ gói và phí từng lượt, xuất Excel.':
    'The "Booking list" tab filters by date range, shows plan minutes used and the fee for each booking, and exports to Excel.',
  // Tour: Hợp đồng
  'Hợp đồng văn phòng riêng': 'Private office contracts',
  'Hợp đồng': 'Contracts',
  'Hợp đồng thuê văn phòng có cọc, hóa đơn tháng lập hàng loạt, thanh lý cấn trừ cọc.':
    'Office leases with deposits, monthly invoices in bulk, termination offset against the deposit.',
  'Hợp đồng và hóa đơn tháng': 'Contracts and monthly invoices',
  'Bấm "Lập hợp đồng": công ty, văn phòng, thời hạn, tiền thuê tháng, tiền cọc, số chỗ, thẻ ra vào. Đầu tháng bấm "Lập hóa đơn tháng" để máy lập hóa đơn cho mọi hợp đồng (tháng lẻ tự tính theo ngày). Bấm một hợp đồng để thu cọc, gia hạn hoặc thanh lý cấn trừ cọc.':
    'Click "New contract": company, office, term, monthly rent, deposit, seats, access cards. At the start of each month click "Create monthly invoices" to bill every contract (partial months are prorated by day). Click a contract to collect the deposit, renew or terminate with the deposit offset.',
  // Tour: Dịch vụ
  'Dịch vụ phát sinh': 'Extra services',
  'Dịch vụ': 'Services',
  'Ghi in ấn, đồ uống, nhận thư vào tài khoản hội viên hoặc công ty, gom lập hóa đơn.':
    'Record printing, drinks and mail handling on a member or company account, then invoice them together.',
  'Ghi dịch vụ phát sinh': 'Record extra services',
  'Bấm "Ghi dịch vụ": chọn tài khoản, dịch vụ, số lượng. Trang in trong gói được trừ trước, vượt mới tính tiền. Thu ngân tick các khoản cùng một tài khoản rồi bấm "Lập hóa đơn".':
    'Click "Record service": pick the account, service and quantity. Print pages in the plan are used first, only the excess is charged. The cashier ticks items of the same account and clicks "Create invoice".',
  // Tour: Ca thu ngân, Hóa đơn
  'Ca thu ngân': 'Cashier shifts',
  'Mở ca với tiền đầu ca, đóng ca và đối soát tiền mặt.': 'Open a shift with a cash float, close it and reconcile cash.',
  'Ca của tôi': 'My shift',
  'Đầu ca nhập tiền mặt trong két rồi bấm "Mở ca"; thu tiền cần có ca đang mở. Cuối ca bấm đóng ca, đếm tiền mặt: máy so với số phải có (gồm cả tiền cọc) và ghi chênh lệch.':
    'At the start enter the cash in the drawer and click "Open shift"; payments need an open shift. At the end close the shift and count cash: it is compared with the expected amount (deposits included) and the difference is recorded.',
  'Lịch sử ca': 'Shift history',
  'Xem các ca đã đóng: tiền mặt, chuyển khoản, thẻ, chênh lệch. Quản lý, kế toán xem và đóng hộ ca của người khác.':
    'Review closed shifts: cash, transfer, card, differences. Managers and accountants can view and close other people\'s shifts.',
  'Hóa đơn và công nợ': 'Invoices and balances',
  'Hóa đơn': 'Invoices',
  'Thu tiền hóa đơn gói, phòng họp, hợp đồng, dịch vụ; công nợ theo hội viên và công ty.':
    'Collect payment for plans, meeting rooms, contracts and services; balances by member and company.',
  'Mọi khoản thu ở một nơi': 'All charges in one place',
  'Gói thuê, vé ngày, phòng họp, tiền thuê văn phòng, dịch vụ đều thành hóa đơn của một hội viên hoặc công ty. Bấm một hóa đơn để thu tiền mặt, chuyển khoản, thẻ (thu một phần được), in hóa đơn.':
    'Plans, day passes, meeting rooms, office rent and services all become invoices for a member or company. Click an invoice to collect cash, transfer or card (partial payments allowed) and print it.',
  'Tìm hóa đơn': 'Find invoices',
  'Tìm theo mã, tên tài khoản; lọc còn nợ, đã thu đủ, theo loại và khoảng ngày. Hóa đơn đã lập không sửa: cần sửa thì lập điều chỉnh có lý do.':
    'Search by code or account name; filter unpaid, paid, by type and date range. Issued invoices are never edited: corrections are adjustments with a reason.',
  'Công nợ': 'Balances',
  'Thẻ "Công nợ" gom số còn nợ theo từng hội viên, công ty, có số quá hạn và khoản chưa lập hóa đơn.':
    'The "Balances" tab totals what each member and company owes, including overdue amounts and uninvoiced charges.',
  // Tour: Báo cáo
  'Báo cáo': 'Reports',
  'Doanh thu, tiền thu, công suất chỗ ngồi và phòng họp, đối soát gói; xuất Excel.':
    'Revenue, collections, seat and meeting room occupancy, plan usage reconciliation; Excel export.',
  'Chọn khoảng ngày': 'Pick a date range',
  'Chọn từ ngày, đến ngày để xem báo cáo.': 'Pick the start and end dates for the report.',
  'Doanh thu': 'Revenue',
  'Tổng phát sinh theo loại khoản (gói, vé ngày, phòng họp, tiền thuê, dịch vụ), giảm giá và tiền đã thu.':
    'Totals by charge type (plans, day passes, meeting rooms, rent, services), discounts and money collected.',
  'Công suất': 'Occupancy',
  'Tỷ lệ dùng chỗ linh hoạt, chỗ cố định, văn phòng, phòng họp; tỷ lệ gia hạn gói và đối soát sử dụng gói.':
    'Usage of hot desks, fixed desks, offices and meeting rooms; plan renewal rate and plan usage reconciliation.',
  'Xuất Excel': 'Export to Excel',
  'Tải báo cáo về máy để lưu trữ hoặc gửi kế toán.': 'Download the report to keep or send to your accountant.',
  'Có gì mới': "What's new",
  // Hành trình
  'Hướng dẫn đầy đủ': 'Complete walkthrough',
  'Đi lần lượt qua các màn chính, từ cài đặt cơ sở, không gian và gói tới hội viên, check-in, phòng họp, hợp đồng, thu tiền và xem báo cáo.':
    'Goes through the main screens in order: venue settings, spaces and plans, then members, check-in, meeting rooms, contracts, payments and reports.',
  'Tổng quan': 'Overview',
  'Tiếp: {screen} →': 'Next: {screen} →',
  'Màn {screen}/{screens} · Bước {current}/{total}': 'Screen {screen}/{screens} · Step {current}/{total}',
  'Bỏ qua': 'Skip',
  'Dừng hướng dẫn': 'Stop the guide',
  'Xem toàn bộ từ đầu': 'Start from the beginning',
  'Tiếp tục từ chỗ dừng': 'Continue where you left off',
  'Đang dừng ở: {screen}': 'Stopped at: {screen}',
  'Từ màn này đến hết': 'From this screen to the end',
  'Chỉ màn này': 'This screen only',
  'Hướng dẫn theo từng màn': 'Guides by screen',
  'Xem lại một màn riêng lẻ.': 'Replay a single screen.',
  'Chạy liền mạch qua {n} màn; màn tài khoản của bạn không dùng sẽ tự bỏ qua.': 'Runs through {n} screens in one go; screens your account cannot use are skipped.',
};

export default en;
