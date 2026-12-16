// SPDX-License-Identifier: GPL-3.0-or-later
// Vai trò và quyền trong văn phòng chia sẻ (docs/02-dac-ta.md mục Phân quyền).

export type SystemRole = 'owner' | 'manager' | 'accountant' | 'reception' | 'staff';
export const SYSTEM_ROLES: SystemRole[] = ['owner', 'manager', 'accountant', 'reception', 'staff'];

export const ROLE_LABELS: Record<SystemRole, string> = {
  owner: 'Chủ cơ sở',
  manager: 'Quản lý',
  accountant: 'Kế toán',
  reception: 'Lễ tân',
  staff: 'Nhân viên vận hành',
};

/** Quyền. Giao diện ẩn/hiện theo quyền; máy chủ luôn kiểm lại. */
export type Permission =
  | 'desk.view' // xem chỗ ngồi đang dùng, lễ tân
  | 'desk.checkin' // check-in / check-out, khách đi cùng
  | 'desk.void' // hủy lượt check-in nhầm (hoàn lượt / giờ)
  | 'room.view' // xem lịch phòng họp
  | 'room.book' // đặt, đổi lịch, gia hạn, nhận phòng
  | 'room.cancel' // hủy, đánh dấu không đến
  | 'room.override' // đổi lịch sát giờ họp
  | 'space.maintain' // khóa bảo trì không gian
  | 'member.manage' // hội viên, công ty
  | 'sub.sell' // bán gói, gia hạn gói
  | 'sub.cancel' // hủy gói, hoàn tiền gói
  | 'contract.manage' // hợp đồng văn phòng riêng, cọc, thanh lý
  | 'charge.create' // ghi dịch vụ phát sinh (in ấn, đồ uống, nhận thư)
  | 'charge.void' // hủy khoản phát sinh chưa lập hóa đơn
  | 'payment.process' // lập hóa đơn, thu tiền, in hóa đơn
  | 'payment.discount' // giảm giá
  | 'payment.refund' // hoàn tiền
  | 'invoice.adjust' // chứng từ điều chỉnh, hủy hóa đơn chưa thu
  | 'shift.own' // mở / đóng ca của mình
  | 'shift.all' // xem / đóng ca mọi người
  | 'report.view' // tổng quan, báo cáo, xuất Excel
  | 'audit.view' // nhật ký thao tác
  | 'catalog.manage' // không gian, gói thuê, dịch vụ, bảng giá
  | 'backup.manage' // sao lưu
  | 'settings.manage' // cài đặt cơ sở, chính sách
  | 'users.manage'; // tài khoản đăng nhập

const ALL: Permission[] = [
  'desk.view',
  'desk.checkin',
  'desk.void',
  'room.view',
  'room.book',
  'room.cancel',
  'room.override',
  'space.maintain',
  'member.manage',
  'sub.sell',
  'sub.cancel',
  'contract.manage',
  'charge.create',
  'charge.void',
  'payment.process',
  'payment.discount',
  'payment.refund',
  'invoice.adjust',
  'shift.own',
  'shift.all',
  'report.view',
  'audit.view',
  'catalog.manage',
  'backup.manage',
  'settings.manage',
  'users.manage',
];

const MATRIX: Record<SystemRole, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== 'settings.manage' && p !== 'users.manage' && p !== 'backup.manage'),
  accountant: ['desk.view', 'room.view', 'member.manage', 'contract.manage', 'charge.create', 'charge.void', 'payment.process', 'payment.discount', 'payment.refund', 'invoice.adjust', 'shift.own', 'shift.all', 'report.view', 'audit.view'],
  reception: ['desk.view', 'desk.checkin', 'room.view', 'room.book', 'room.cancel', 'member.manage', 'sub.sell', 'charge.create', 'payment.process', 'shift.own'],
  staff: ['desk.view', 'desk.checkin', 'room.view', 'charge.create'],
};

export function roleCan(role: SystemRole, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export function permissionsOf(role: SystemRole): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

export const isOwner = (r: SystemRole) => r === 'owner';
