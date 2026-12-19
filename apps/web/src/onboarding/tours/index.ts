// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Coworking. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
// Quyền (perms) lấy theo menu ở components/Layout.tsx và MATRIX ở packages/shared/src/roles.ts.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

/** Chào mừng cho chủ cơ sở / quản lý / kế toán: mở ở Tổng quan (có checklist cho chủ). */
const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Coworking',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, ngôn ngữ và danh sách việc cần làm.',
  routes: ['/dashboard'],
  perms: ['report.view'],
  steps: [
    {
      route: '/dashboard',
      title: 'Chào mừng đến HOLO Coworking',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính của cơ sở, theo đúng thứ tự làm việc: cài đặt, không gian và gói, hội viên, bán gói, check-in, phòng họp, hợp đồng văn phòng, dịch vụ, thu tiền, báo cáo. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Lễ tân, phòng họp, gói thuê, hội viên, hợp đồng, hóa đơn, báo cáo... Mỗi nhân viên chỉ thấy các màn mà vai trò của mình được dùng.',
      side: 'right',
    },
    {
      target: 'lang-switch',
      optional: true,
      title: 'Tiếng Việt / English',
      body: 'Đổi ngôn ngữ giao diện ngay tại đây. Lưu riêng trên từng máy.',
      side: 'top',
    },
    {
      target: 'onb-checklist',
      route: '/dashboard',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của cơ sở). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

/** Lễ tân, nhân viên vận hành: không có Tổng quan, mở ngay ở màn Lễ tân. */
const welcomeDesk: TourDef = {
  id: 'welcome-desk',
  title: 'Bắt đầu làm việc',
  screen: 'Bắt đầu',
  summary: 'Làm quen menu và nút trợ giúp.',
  roles: ['reception', 'staff'],
  routes: ['/desk'],
  steps: [
    {
      route: '/desk',
      title: 'Chào mừng đến HOLO Coworking',
      body: 'Hướng dẫn ngắn đi qua các màn bạn dùng hằng ngày. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu của bạn',
      body: 'Chỉ có các màn vai trò của bạn được dùng. Quản lý duyệt các thao tác như hủy lượt check-in, hoàn tiền, giảm giá.',
      side: 'right',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn của màn đang xem.',
      side: 'left',
    },
  ],
};

const shopInfo: TourDef = {
  id: 'shop-info',
  title: 'Thông tin cơ sở',
  screen: 'Cài đặt',
  summary: 'Tên, địa chỉ, số điện thoại, giờ mở cửa, chính sách phòng họp, tài khoản nhận chuyển khoản.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-shop',
      route: '/settings',
      title: 'Thông tin cơ sở',
      body: 'Điền tên, địa chỉ, số điện thoại và múi giờ. Các thông tin này hiện trên giao diện và in trên hóa đơn.',
      side: 'bottom',
    },
    {
      target: 'settings-ops',
      optional: true,
      title: 'Vận hành',
      body: 'Giờ mở cửa, giờ đóng cửa: dùng vẽ lịch phòng họp và tính công suất chỗ ngồi.',
      side: 'top',
    },
    {
      target: 'settings-bank',
      optional: true,
      title: 'Tài khoản nhận chuyển khoản',
      body: 'Điền ngân hàng và số tài khoản để in trên hóa đơn cho hội viên, công ty chuyển khoản.',
      side: 'top',
    },
    {
      target: 'settings-tabs',
      optional: true,
      title: 'Chính sách vận hành',
      body: 'Thẻ "Chính sách vận hành" đặt cách làm tròn giờ ngồi, phí hủy phòng họp sát giờ, xử lý khách không đến. Chính sách chốt vào từng lượt đặt lúc tạo.',
      side: 'bottom',
    },
    {
      target: 'settings-save',
      title: 'Lưu thay đổi',
      body: 'Bấm "Lưu thay đổi" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const catalog: TourDef = {
  id: 'catalog',
  title: 'Không gian, gói thuê và dịch vụ',
  screen: 'Không gian & gói',
  summary: 'Khu chỗ linh hoạt, chỗ cố định, văn phòng riêng, phòng họp và giá; các gói ngày, tuần, tháng; dịch vụ in ấn, đồ uống.',
  routes: ['/catalog'],
  perms: ['catalog.manage'],
  steps: [
    {
      target: 'catalog-header',
      route: '/catalog',
      title: 'Khai báo cơ sở của bạn',
      body: 'Làm một lần lúc mới dùng, sửa khi đổi giá. Mọi màn khác (check-in, phòng họp, hợp đồng) lấy dữ liệu từ đây.',
      side: 'bottom',
    },
    {
      target: 'catalog-tabs',
      title: 'Không gian, Gói thuê, Dịch vụ, Bảo trì',
      body: 'Làm theo thứ tự: "Không gian" (khu chỗ linh hoạt có sức chứa, chỗ cố định, văn phòng riêng, phòng họp có giá giờ), rồi "Gói thuê" (ngày, tuần, tháng; không giới hạn, theo lượt hoặc theo giờ; kèm phút phòng họp, trang in, lượt khách), rồi "Dịch vụ" (in ấn, đồ uống, nhận thư). "Bảo trì" khóa một không gian trong vài ngày.',
      side: 'bottom',
    },
  ],
};

const members: TourDef = {
  id: 'members',
  title: 'Hội viên và công ty',
  screen: 'Hội viên',
  summary: 'Hồ sơ hội viên, mã thẻ, công ty thuê; công nợ theo từng tài khoản.',
  routes: ['/members'],
  perms: ['member.manage'],
  steps: [
    {
      target: 'members-header',
      route: '/members',
      title: 'Hội viên và công ty',
      body: 'Mỗi người dùng chỗ ngồi là một hội viên (tên, số điện thoại, mã thẻ ra vào). Hội viên của một công ty thì gắn vào công ty đó để hóa đơn, công nợ gom về công ty.',
      side: 'bottom',
    },
    {
      target: 'members-tabs',
      optional: true,
      title: 'Hội viên / Công ty',
      body: 'Thẻ "Công ty" lưu tên, mã số thuế, người liên hệ để xuất hóa đơn và lập hợp đồng văn phòng. Bấm một dòng để xem gói đang dùng và công nợ.',
      side: 'bottom',
    },
  ],
};

const subs: TourDef = {
  id: 'subs',
  title: 'Bán gói thuê',
  screen: 'Gói thuê',
  summary: 'Bán gói cho hội viên, theo dõi số dư, gia hạn, hủy gói.',
  routes: ['/subs'],
  perms: ['member.manage'],
  steps: [
    {
      target: 'subs-header',
      route: '/subs',
      title: 'Gói đã bán',
      body: 'Bấm "Bán gói": chọn hội viên, gói và ngày bắt đầu. Máy lập hóa đơn cho hội viên hoặc công ty; thu ngay hoặc ghi nợ.',
      side: 'bottom',
    },
    {
      target: 'subs-filter',
      optional: true,
      title: 'Tìm và lọc gói',
      body: 'Tìm theo mã gói, hội viên, số điện thoại; lọc gói đang hiệu lực, sắp hết hạn, đã hết. Bấm một gói để xem số dư phút phòng họp, trang in, lượt khách và lịch sử trừ / hoàn; gia hạn nối tiếp hoặc hủy gói có gợi ý hoàn tiền.',
      side: 'bottom',
    },
  ],
};

const desk: TourDef = {
  id: 'desk',
  title: 'Lễ tân check-in',
  screen: 'Lễ tân',
  summary: 'Chỗ còn trống theo khu, check-in trừ gói, khách lẻ vé ngày, check-out tính vượt giờ.',
  routes: ['/desk'],
  perms: ['desk.view'],
  steps: [
    {
      target: 'desk-header',
      route: '/desk',
      title: 'Check-in',
      body: 'Bấm "Check-in": chọn hội viên (gói tự trừ lượt hoặc giờ), hoặc bán vé ngày cho khách lẻ. Khách đi cùng hội viên trừ lượt khách của gói.',
      side: 'bottom',
    },
    {
      target: 'desk-zones',
      optional: true,
      title: 'Chỗ ngồi theo khu',
      body: 'Mỗi ô là một khu chỗ linh hoạt (đang ngồi / sức chứa) hoặc một chỗ cố định (người đang thuê). Ô đỏ là đã kín, ô vàng là đang bảo trì.',
      side: 'bottom',
    },
    {
      target: 'desk-tabs',
      optional: true,
      title: 'Đang ngồi và lượt trong ngày',
      body: '"Đang ngồi" cho biết ai vào lúc nào, ngồi bao lâu; bấm "Check-out" để máy tính phí vượt giờ nếu có. "Lượt trong ngày" xem lại mọi lượt đã ra.',
      side: 'bottom',
    },
  ],
};

const rooms: TourDef = {
  id: 'rooms',
  title: 'Phòng họp',
  screen: 'Phòng họp',
  summary: 'Lịch phòng họp theo ngày, đặt theo giờ, trừ phút trong gói, hủy, không đến; xuất Excel.',
  routes: ['/rooms'],
  perms: ['room.view'],
  steps: [
    {
      target: 'rooms-header',
      route: '/rooms',
      title: 'Phòng họp đặt theo giờ',
      body: 'Hội viên còn phút phòng họp trong gói thì máy trừ gói, hết phút thì tính tiền theo giá giờ của phòng. Đặt cho hội viên hoặc công ty.',
      side: 'bottom',
    },
    {
      target: 'rooms-calendar',
      optional: true,
      title: 'Lịch theo ngày',
      body: 'Mỗi hàng là một phòng, mỗi ô màu là một lượt đặt; vạch đỏ là giờ hiện tại. Bấm vào chỗ trống để đặt, máy chặn trùng giờ. Bấm lượt đặt để nhận phòng, gia hạn, đổi lịch, hủy hoặc đánh dấu không đến.',
      side: 'top',
    },
    {
      target: 'rooms-tabs',
      optional: true,
      title: 'Danh sách lượt đặt',
      body: 'Thẻ "Danh sách lượt đặt" lọc theo khoảng ngày, xem phút trừ gói và phí từng lượt, xuất Excel.',
      side: 'bottom',
    },
  ],
};

const contracts: TourDef = {
  id: 'contracts',
  title: 'Hợp đồng văn phòng riêng',
  screen: 'Hợp đồng',
  summary: 'Hợp đồng thuê văn phòng có cọc, hóa đơn tháng lập hàng loạt, thanh lý cấn trừ cọc.',
  routes: ['/contracts'],
  perms: ['contract.manage'],
  steps: [
    {
      target: 'contracts-header',
      route: '/contracts',
      title: 'Hợp đồng và hóa đơn tháng',
      body: 'Bấm "Lập hợp đồng": công ty, văn phòng, thời hạn, tiền thuê tháng, tiền cọc, số chỗ, thẻ ra vào. Đầu tháng bấm "Lập hóa đơn tháng" để máy lập hóa đơn cho mọi hợp đồng (tháng lẻ tự tính theo ngày). Bấm một hợp đồng để thu cọc, gia hạn hoặc thanh lý cấn trừ cọc.',
      side: 'bottom',
    },
  ],
};

const charges: TourDef = {
  id: 'charges',
  title: 'Dịch vụ phát sinh',
  screen: 'Dịch vụ',
  summary: 'Ghi in ấn, đồ uống, nhận thư vào tài khoản hội viên hoặc công ty, gom lập hóa đơn.',
  routes: ['/charges'],
  perms: ['charge.create'],
  steps: [
    {
      target: 'charges-header',
      route: '/charges',
      title: 'Ghi dịch vụ phát sinh',
      body: 'Bấm "Ghi dịch vụ": chọn tài khoản, dịch vụ, số lượng. Trang in trong gói được trừ trước, vượt mới tính tiền. Thu ngân tick các khoản cùng một tài khoản rồi bấm "Lập hóa đơn".',
      side: 'bottom',
    },
  ],
};

const shifts: TourDef = {
  id: 'shifts',
  title: 'Ca thu ngân',
  screen: 'Ca thu ngân',
  summary: 'Mở ca với tiền đầu ca, đóng ca và đối soát tiền mặt.',
  routes: ['/shifts'],
  perms: ['shift.own'],
  steps: [
    {
      target: 'shifts-mine',
      route: '/shifts',
      title: 'Ca của tôi',
      body: 'Đầu ca nhập tiền mặt trong két rồi bấm "Mở ca"; thu tiền cần có ca đang mở. Cuối ca bấm đóng ca, đếm tiền mặt: máy so với số phải có (gồm cả tiền cọc) và ghi chênh lệch.',
      side: 'bottom',
    },
    {
      target: 'shifts-history',
      optional: true,
      title: 'Lịch sử ca',
      body: 'Xem các ca đã đóng: tiền mặt, chuyển khoản, thẻ, chênh lệch. Quản lý, kế toán xem và đóng hộ ca của người khác.',
      side: 'top',
    },
  ],
};

const invoices: TourDef = {
  id: 'invoices',
  title: 'Hóa đơn và công nợ',
  screen: 'Hóa đơn',
  summary: 'Thu tiền hóa đơn gói, phòng họp, hợp đồng, dịch vụ; công nợ theo hội viên và công ty.',
  routes: ['/invoices'],
  perms: ['payment.process'],
  steps: [
    {
      target: 'invoices-header',
      route: '/invoices',
      title: 'Mọi khoản thu ở một nơi',
      body: 'Gói thuê, vé ngày, phòng họp, tiền thuê văn phòng, dịch vụ đều thành hóa đơn của một hội viên hoặc công ty. Bấm một hóa đơn để thu tiền mặt, chuyển khoản, thẻ (thu một phần được), in hóa đơn.',
      side: 'bottom',
    },
    {
      target: 'invoices-filter',
      optional: true,
      title: 'Tìm hóa đơn',
      body: 'Tìm theo mã, tên tài khoản; lọc còn nợ, đã thu đủ, theo loại và khoảng ngày. Hóa đơn đã lập không sửa: cần sửa thì lập điều chỉnh có lý do.',
      side: 'bottom',
    },
    {
      target: 'invoices-tabs',
      optional: true,
      title: 'Công nợ',
      body: 'Thẻ "Công nợ" gom số còn nợ theo từng hội viên, công ty, có số quá hạn và khoản chưa lập hóa đơn.',
      side: 'bottom',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Doanh thu, tiền thu, công suất chỗ ngồi và phòng họp, đối soát gói; xuất Excel.',
  routes: ['/reports'],
  perms: ['report.view'],
  steps: [
    {
      target: 'reports-filter',
      route: '/reports',
      title: 'Chọn khoảng ngày',
      body: 'Chọn từ ngày, đến ngày để xem báo cáo.',
      side: 'bottom',
    },
    {
      target: 'reports-revenue',
      optional: true,
      title: 'Doanh thu',
      body: 'Tổng phát sinh theo loại khoản (gói, vé ngày, phòng họp, tiền thuê, dịch vụ), giảm giá và tiền đã thu.',
      side: 'bottom',
    },
    {
      target: 'reports-capacity',
      optional: true,
      title: 'Công suất',
      body: 'Tỷ lệ dùng chỗ linh hoạt, chỗ cố định, văn phòng, phòng họp; tỷ lệ gia hạn gói và đối soát sử dụng gói.',
      side: 'top',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để lưu trữ hoặc gửi kế toán.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, welcomeDesk, shopInfo, catalog, members, subs, desk, rooms, contracts, charges, shifts, invoices, reports];

/**
 * Hành trình đầy đủ theo thứ tự nghiệp vụ không gian làm việc chung: chuẩn bị (thông tin cơ sở, không gian, gói, dịch vụ)
 * → hội viên, bán gói → check-in, phòng họp → hợp đồng văn phòng, dịch vụ phát sinh → ca thu ngân, hóa đơn → báo cáo.
 * Màn không có quyền thì tự bỏ qua (lễ tân: Bắt đầu → Hội viên → Gói thuê → Lễ tân → Phòng họp → Dịch vụ → Ca thu ngân
 * → Hóa đơn; nhân viên vận hành: Bắt đầu → Lễ tân → Phòng họp → Dịch vụ).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ cài đặt cơ sở, không gian và gói tới hội viên, check-in, phòng họp, hợp đồng, thu tiền và xem báo cáo.',
  tourIds: ['welcome', 'welcome-desk', 'shop-info', 'catalog', 'members', 'subs', 'desk', 'rooms', 'contracts', 'charges', 'shifts', 'invoices', 'reports'],
  autoStartRoles: ['owner'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ cơ sở, xem CHECKLIST_PERM). Năm việc tính từ dữ liệu thật (facts.ts). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'shop-info', title: 'Điền thông tin cơ sở', tourId: 'shop-info', fact: 'shopInfo' },
  { id: 'first-space', title: 'Khai báo không gian và gói thuê', tourId: 'catalog', fact: 'hasPlan' },
  { id: 'first-member', title: 'Thêm hội viên đầu tiên', tourId: 'members', fact: 'hasMember' },
  { id: 'first-sub', title: 'Bán gói thuê đầu tiên', tourId: 'subs', fact: 'hasSub' },
  { id: 'first-checkin', title: 'Check-in lượt đầu tiên', tourId: 'desk', fact: 'hasVisit' },
  { id: 'reports', title: 'Xem báo cáo doanh thu', tourId: 'reports', events: ['visit:/reports'] },
];

/** Quyền cần có để thấy checklist người mới (chủ cơ sở). */
export const CHECKLIST_PERM = 'settings.manage';
