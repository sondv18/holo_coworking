// SPDX-License-Identifier: GPL-3.0-or-later
// Schema dữ liệu vào (Zod) và DTO của nghiệp vụ văn phòng chia sẻ: không gian, gói thuê, dịch vụ, hội viên,
// công ty, gói đã bán, check-in, phòng họp, hợp đồng văn phòng, khoản phát sinh, hóa đơn, tiền, ca, báo cáo.
import { z } from 'zod';
import { PERIOD_UNITS, SPACE_KINDS, USAGE_MODES, type BalanceKind, type CancelRule, type PlanSnapshot, type RoomBookingStatus, type SpaceKind, type SubPhase } from './cowork.ts';

const str = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().int().min(0).max(100_000_000_000);
const ms = z.coerce.number().int().min(0);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ');
const period = z.string().regex(/^\d{4}-\d{2}$/, 'Kỳ không hợp lệ (yyyy-mm)');
const reason = str(300).min(3, 'Nhập lý do (tối thiểu 3 ký tự)');
const clientKey = str(64).min(1);
const id = str(64).min(1);
const optId = str(64).nullable().default(null);

export const PAY_METHODS = ['cash', 'transfer', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
/** Hình thức trong sổ tiền: thêm 'deposit' = cấn trừ từ cọc (không qua quầy). */
export type LedgerMethod = PayMethod | 'deposit';
export const PAY_METHOD_LABELS: Record<LedgerMethod, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ', deposit: 'Cấn trừ cọc' };

/** Tài khoản nhận hóa đơn: hội viên (cá nhân) hoặc công ty. */
export const ACCOUNT_TYPES = ['member', 'company'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
const Account = { accountType: z.enum(ACCOUNT_TYPES), accountId: id };

// ---------- không gian, gói thuê, dịch vụ (BR-S)
export const SpaceInput = z.object({
  code: str(20).min(1, 'Nhập mã không gian'),
  name: str(80).min(1, 'Nhập tên không gian'),
  kind: z.enum(SPACE_KINDS),
  floor: str(40).default(''),
  /** Số chỗ (khu linh hoạt) hoặc số người tối đa (phòng họp, văn phòng). */
  capacity: z.coerce.number().int().min(1, 'Sức chứa tối thiểu 1').max(1000),
  areaM2: z.coerce.number().min(0).max(100_000).default(0),
  amenities: str(300).default(''),
  /** Giá giờ: phòng họp; chỗ linh hoạt dùng làm phí vượt giờ ngồi. */
  priceHour: money.default(0),
  /** Vé ngày: chỗ linh hoạt cho khách vãng lai. */
  priceDay: money.default(0),
  /** Giá tháng tham khảo: chỗ cố định, văn phòng riêng. */
  priceMonth: money.default(0),
  sort: z.coerce.number().int().default(0),
  active: z.boolean().default(true),
});
export interface SpaceDto extends z.infer<typeof SpaceInput> {
  id: string;
  /** Đang dùng: số người đang ngồi (chỗ ngồi), phòng đang họp (1/0), văn phòng có hợp đồng hiệu lực (1/0). */
  inUse: number;
  /** Ai đang giữ (chỗ cố định: hội viên; văn phòng: công ty). */
  holder: string;
  /** Đang trong khoảng bảo trì. */
  maintenance: boolean;
}

export const PlanInput = z
  .object({
    name: str(80).min(1, 'Nhập tên gói'),
    seat: z.enum(['hot_desk', 'fixed_desk']),
    unit: z.enum(PERIOD_UNITS),
    count: z.coerce.number().int().min(1).max(36),
    usage: z.enum(USAGE_MODES),
    quota: z.coerce.number().int().min(0).max(10_000).default(0),
    meetingMinutes: z.coerce.number().int().min(0).max(100_000).default(0),
    printPages: z.coerce.number().int().min(0).max(100_000).default(0),
    guestPasses: z.coerce.number().int().min(0).max(1000).default(0),
    price: money,
    sort: z.coerce.number().int().default(0),
    active: z.boolean().default(true),
  })
  .refine((p) => p.usage === 'unlimited' || p.quota > 0, { message: 'Gói theo lượt / giờ cần số lượt / giờ lớn hơn 0', path: ['quota'] });
export interface PlanDto extends PlanSnapshot {
  id: string;
  sort: number;
  active: boolean;
  sold: number;
}

export const SERVICE_KINDS = ['print', 'drink', 'mail', 'other'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const ServiceInput = z.object({
  name: str(80).min(1, 'Nhập tên dịch vụ'),
  kind: z.enum(SERVICE_KINDS),
  unit: str(20).default(''),
  price: money,
  sort: z.coerce.number().int().default(0),
  active: z.boolean().default(true),
});
export interface ServiceDto extends z.infer<typeof ServiceInput> {
  id: string;
}

// ---------- hội viên, công ty
export const CompanyInput = z.object({
  name: str(150).min(1, 'Nhập tên công ty'),
  taxCode: str(20).default(''),
  contactName: str(100).default(''),
  phone: str(30).default(''),
  email: str(120).default(''),
  address: str(300).default(''),
  note: str(500).default(''),
  active: z.boolean().default(true),
});
export interface CompanyDto extends z.infer<typeof CompanyInput> {
  id: string;
  members: number;
  debt: number;
  createdAt: number;
}

export const MemberInput = z.object({
  name: str(100).min(1, 'Nhập tên hội viên'),
  phone: str(30).default(''),
  email: str(120).default(''),
  code: str(30).default(''),
  companyId: optId,
  note: str(500).default(''),
  active: z.boolean().default(true),
});
export interface MemberDto extends z.infer<typeof MemberInput> {
  id: string;
  companyName: string;
  activeSubs: number;
  inHouse: boolean;
  debt: number;
  createdAt: number;
}

// ---------- gói đã bán (BR-P)
const PayNow = z.object({ method: z.enum(PAY_METHODS).default('cash'), amount: money.default(0) });
export const SellInput = z.object({
  clientKey,
  memberId: id,
  planId: id,
  startDay: day,
  /** Chỗ cố định gán cho gói (bắt buộc khi gói là chỗ cố định). */
  seatSpaceId: optId,
  /** Hóa đơn gửi công ty của hội viên thay vì cá nhân. */
  billToCompany: z.boolean().default(false),
  discount: money.default(0),
  discountReason: str(300).default(''),
  pay: PayNow.default({ method: 'cash', amount: 0 }),
  note: str(300).default(''),
});
export const RenewInput = z.object({
  clientKey,
  /** Trống = gia hạn đúng gói cũ (theo bảng giá hiện tại). */
  planId: optId,
  discount: money.default(0),
  discountReason: str(300).default(''),
  pay: PayNow.default({ method: 'cash', amount: 0 }),
});
export const SubCancelInput = z.object({ clientKey, reason, refund: money.default(0), method: z.enum(PAY_METHODS).default('cash') });
export const SubQuery = z.object({ q: str(60).default(''), phase: str(20).default(''), memberId: str(64).default('') });

export interface BalanceDto {
  kind: BalanceKind;
  quota: number | null;
  used: number;
  left: number | null;
}
export interface SubDto {
  id: string;
  code: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  companyName: string;
  plan: PlanSnapshot;
  seatSpaceId: string | null;
  seatName: string;
  startDay: string;
  endDay: string;
  phase: SubPhase;
  balances: BalanceDto[];
  price: number;
  invoiceId: string | null;
  invoiceCode: string;
  renewedFromId: string | null;
  renewedToId: string | null;
  cancelledAt: number | null;
  cancelReason: string;
  refund: number;
  /** Gợi ý hoàn tiền nếu hủy hôm nay (BR-P04). */
  refundSuggest: number;
  paid: number;
  createdAt: number;
}
export interface UsageRowDto {
  id: string;
  subId: string;
  subCode: string;
  memberName: string;
  kind: BalanceKind;
  qty: number;
  refType: string;
  refCode: string;
  note: string;
  userName: string;
  createdAt: number;
}

// ---------- chỗ ngồi: check-in / check-out (BR-V)
export const CheckinInput = z.object({
  clientKey,
  memberId: id,
  /** Gói dùng; null = vé ngày (khách vãng lai / hội viên không có gói). */
  subscriptionId: optId,
  spaceId: id,
  guests: z.coerce.number().int().min(0).max(20).default(0),
  guestNames: str(300).default(''),
  note: str(300).default(''),
});
export const GuestInput = z.object({ clientKey, guests: z.coerce.number().int().min(1).max(20), guestNames: str(300).default('') });
export const VisitVoidInput = z.object({ reason });
export const VisitQuery = z.object({ from: str(10).default(''), to: str(10).default(''), q: str(60).default(''), status: str(10).default('') });
export type VisitStatus = 'in' | 'out' | 'void';
export interface VisitDto {
  id: string;
  code: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  companyName: string;
  subId: string | null;
  subCode: string;
  planName: string;
  spaceId: string;
  spaceName: string;
  spaceKind: SpaceKind;
  checkinAt: number;
  checkoutAt: number | null;
  guests: number;
  guestNames: string;
  status: VisitStatus;
  /** Lượt vào đã trừ (0 nếu cùng ngày đã trừ). */
  entryUsed: number;
  deskMinutes: number;
  overMinutes: number;
  /** Tổng khoản phí phát sinh từ lượt này (vé ngày, khách, vượt giờ). */
  fee: number;
  note: string;
  voidReason: string;
}
export interface FrontDeskDto {
  zones: { id: string; code: string; name: string; kind: SpaceKind; capacity: number; inUse: number; holder: string; maintenance: boolean }[];
  inHouse: VisitDto[];
  serverNow: number;
}

// ---------- phòng họp (BR-B)
export const RoomBookingInput = z.object({
  clientKey,
  spaceId: id,
  start: ms,
  end: ms,
  memberId: optId,
  companyId: optId,
  customerName: str(100).default(''),
  phone: str(30).default(''),
  attendees: z.coerce.number().int().min(1).max(500).default(1),
  /** Trừ phút phòng họp trong gói của hội viên (gói đang hiệu lực còn phút). */
  useSubscription: z.boolean().default(true),
  note: str(300).default(''),
});
export const RoomQuoteQuery = z.object({ spaceId: id, start: ms, end: ms, memberId: str(64).default(''), excludeId: str(64).default('') });
export const RoomRescheduleInput = z.object({ spaceId: id, start: ms, end: ms, reason });
export const RoomCancelInput = z.object({ kind: z.enum(['customer', 'venue']), reason });
export const RoomNoShowInput = z.object({ reason: str(300).default('') });
export const BlockInput = z.object({ spaceId: id, start: ms, end: ms, reason });
export const RoomQuery = z.object({ from: str(10).default(''), to: str(10).default(''), q: str(60).default(''), status: str(20).default('') });
export interface RoomBookingDto {
  id: string;
  code: string;
  spaceId: string;
  spaceName: string;
  memberId: string | null;
  memberName: string;
  companyId: string | null;
  companyName: string;
  customerName: string;
  phone: string;
  attendees: number;
  start: number;
  end: number;
  status: RoomBookingStatus;
  subId: string | null;
  subCode: string;
  includedMinutes: number;
  overageMinutes: number;
  priceHour: number;
  fee: number;
  chargeId: string | null;
  cancelRule: CancelRule | null;
  cancelReason: string;
  checkedInAt: number | null;
  note: string;
  createdAt: number;
  userName: string;
}
export interface RoomQuoteDto {
  minutes: number;
  priceHour: number;
  included: number;
  overage: number;
  fee: number;
  /** Phút phòng họp còn trong gói được chọn (trước đặt). */
  left: number | null;
  subCode: string;
  conflict: string;
  error: string;
}
export interface BlockDto {
  id: string;
  spaceId: string;
  spaceName: string;
  start: number;
  end: number;
  reason: string;
}
export interface CalendarDto {
  day: string;
  rooms: { id: string; code: string; name: string; capacity: number; priceHour: number; amenities: string }[];
  items: RoomBookingDto[];
  blocks: BlockDto[];
  openMin: number;
  closeMin: number;
  slotMinutes: number;
  serverNow: number;
}

// ---------- hợp đồng văn phòng riêng (BR-H)
export const ContractInput = z.object({
  clientKey,
  companyId: id,
  spaceId: id,
  startDay: day,
  endDay: day,
  monthlyRent: money,
  deposit: money.default(0),
  seats: z.coerce.number().int().min(1).max(1000).default(1),
  accessCards: str(500).default(''),
  note: str(500).default(''),
});
export const ContractEditInput = z.object({ endDay: day, seats: z.coerce.number().int().min(1).max(1000), accessCards: str(500).default(''), note: str(500).default(''), reason });
export const DepositInput = z.object({ clientKey, method: z.enum(PAY_METHODS), amount: money.refine((v) => v > 0, 'Nhập số tiền') });
export const GenerateInput = z.object({ period });
export const TerminateInput = z.object({ clientKey, endDay: day, damages: money.default(0), reason, method: z.enum(PAY_METHODS).default('cash'), preview: z.boolean().default(false) });
export type ContractPhase = 'upcoming' | 'active' | 'ended' | 'terminated';
export interface ContractDto {
  id: string;
  code: string;
  companyId: string;
  companyName: string;
  spaceId: string;
  spaceName: string;
  startDay: string;
  endDay: string;
  monthlyRent: number;
  deposit: number;
  depositHeld: number;
  seats: number;
  accessCards: string;
  note: string;
  phase: ContractPhase;
  terminatedOn: string | null;
  debt: number;
  lastPeriod: string;
  createdAt: number;
}
export interface GenerateResultDto {
  created: { contractCode: string; invoiceCode: string; total: number }[];
  skipped: { contractCode: string; reason: string }[];
}
export interface SettlementDto {
  endDay: string;
  debt: number;
  damages: number;
  depositHeld: number;
  applied: number;
  refund: number;
  stillOwed: number;
  invoiceId: string | null;
}

// ---------- khoản phát sinh (BR-D)
export const CHARGE_KINDS = ['plan', 'day_pass', 'desk_over', 'guest', 'meeting', 'cancel_fee', 'print', 'drink', 'mail', 'other', 'rent', 'damage'] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];
export const CHARGE_KIND_LABELS: Record<ChargeKind, string> = {
  plan: 'Gói thuê',
  day_pass: 'Vé ngày',
  desk_over: 'Vượt giờ ngồi',
  guest: 'Khách đi cùng',
  meeting: 'Phòng họp',
  cancel_fee: 'Phí hủy phòng họp',
  print: 'In ấn',
  drink: 'Đồ uống',
  mail: 'Nhận thư',
  other: 'Khác',
  rent: 'Tiền thuê văn phòng',
  damage: 'Bồi thường hư hỏng',
};
export const ChargeInput = z.object({
  clientKey,
  ...Account,
  /** Hội viên dùng dịch vụ (trừ trang in trong gói của hội viên này). */
  memberId: optId,
  serviceId: optId,
  kind: z.enum(['print', 'drink', 'mail', 'other']),
  name: str(120).min(1, 'Nhập tên dịch vụ'),
  qty: z.coerce.number().int().min(1).max(100_000),
  unitPrice: money,
  note: str(300).default(''),
});
export const ChargeQuery = z.object({ status: str(10).default('open'), q: str(60).default(''), from: str(10).default(''), to: str(10).default(''), accountType: str(10).default(''), accountId: str(64).default('') });
export const VoidInput = z.object({ reason });
export interface ChargeDto {
  id: string;
  code: string;
  kind: ChargeKind;
  name: string;
  detail: string;
  qty: number;
  /** Phần trừ vào gói (trang in). */
  planQty: number;
  unitPrice: number;
  amount: number;
  accountType: AccountType;
  accountId: string;
  accountName: string;
  memberName: string;
  spaceName: string;
  invoiceId: string | null;
  invoiceCode: string;
  voided: boolean;
  voidReason: string;
  note: string;
  userName: string;
  createdAt: number;
}

// ---------- hóa đơn, tiền (BR-M)
export const InvoiceCreateInput = z.object({
  clientKey,
  ...Account,
  chargeIds: z.array(id).min(1, 'Chọn ít nhất một khoản').max(500),
  discount: money.default(0),
  discountReason: str(300).default(''),
  note: str(300).default(''),
  pay: PayNow.default({ method: 'cash', amount: 0 }),
});
export const PaymentInput = z.object({ clientKey, method: z.enum(PAY_METHODS), amount: money.refine((v) => v > 0, 'Nhập số tiền'), note: str(300).default('') });
export const RefundInput = z.object({ clientKey, method: z.enum(PAY_METHODS), amount: money.refine((v) => v > 0, 'Nhập số tiền'), reason });
export const AdjustInput = z.object({ clientKey, amount: z.coerce.number().int().min(-100_000_000_000).max(100_000_000_000).refine((v) => v !== 0, 'Số tiền điều chỉnh khác 0'), reason });
export const InvoiceQuery = z.object({ q: str(60).default(''), status: str(10).default(''), kind: str(12).default(''), from: str(10).default(''), to: str(10).default(''), accountId: str(64).default('') });
export type InvoiceKind = 'sale' | 'plan' | 'monthly' | 'settlement';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'void';
export interface InvoiceLineDto {
  chargeId: string | null;
  kind: ChargeKind;
  name: string;
  detail: string;
  qty: number;
  unitPrice: number;
  amount: number;
}
export interface LedgerDto {
  id: string;
  code: string;
  kind: 'payment' | 'refund' | 'deposit_in' | 'deposit_out';
  method: LedgerMethod;
  amount: number;
  note: string;
  invoiceId: string | null;
  invoiceCode: string;
  userName: string;
  createdAt: number;
}
export interface InvoiceRowDto {
  id: string;
  code: string;
  kind: InvoiceKind;
  accountType: AccountType;
  accountId: string;
  accountName: string;
  period: string;
  contractCode: string;
  issuedOn: string;
  dueDate: string;
  total: number;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  overdue: boolean;
  createdAt: number;
}
export interface InvoiceDto extends InvoiceRowDto {
  lines: InvoiceLineDto[];
  subtotal: number;
  discount: number;
  discountReason: string;
  adjustments: { id: string; code: string; amount: number; reason: string; userName: string; createdAt: number }[];
  payments: LedgerDto[];
  voidReason: string;
  note: string;
  createdBy: string;
  customerPhone: string;
  customerTaxCode: string;
  customerAddress: string;
}
export interface DebtRowDto {
  accountType: AccountType;
  accountId: string;
  accountName: string;
  phone: string;
  invoices: number;
  debt: number;
  overdue: number;
  oldestDue: string;
  openCharges: number;
}

// ---------- ca thu ngân (BR-C)
export const OpenShiftInput = z.object({ openingCash: money.default(0), note: str(200).default('') });
export const CloseShiftInput = z.object({ countedCash: money, note: str(200).default('') });
export interface ShiftDto {
  id: string;
  userId: string;
  userName: string;
  status: 'open' | 'closed';
  openedAt: number;
  closedAt: number | null;
  openingCash: number;
  /** Thu ròng theo hình thức (thu − chi). */
  byMethod: Record<PayMethod, number>;
  received: number;
  paidOut: number;
  deposits: number;
  count: number;
  expectedCash: number;
  countedCash: number | null;
  diff: number | null;
  note: string;
}

// ---------- chính sách, báo cáo, nhật ký
export const PolicyInput = z.object({
  slotMinutes: z.coerce.number().int().refine((v) => [15, 30, 60].includes(v), 'Bước lịch 15, 30 hoặc 60 phút'),
  minMinutes: z.coerce.number().int().min(15).max(600),
  freeCancelHours: z.coerce.number().int().min(0).max(720),
  lateCancelFeePct: z.coerce.number().int().min(0).max(100),
  noShowAfterMinutes: z.coerce.number().int().min(0).max(600),
  rescheduleHours: z.coerce.number().int().min(0).max(720),
  deskRoundMinutes: z.coerce.number().int().min(1).max(120),
  guestFee: money,
  invoiceDueDays: z.coerce.number().int().min(0).max(120),
  expiringDays: z.coerce.number().int().min(1).max(60),
});

export const ReportQuery = z.object({ from: str(10).min(10), to: str(10).min(10) });
export interface ReportDto {
  from: string;
  to: string;
  /** Doanh thu ghi nhận theo hóa đơn lập trong kỳ (không tính hóa đơn hủy). */
  revenue: { gross: number; discount: number; adjustments: number; net: number };
  byKind: { kind: ChargeKind; amount: number }[];
  bySpace: { spaceId: string; spaceName: string; kind: SpaceKind | ''; amount: number }[];
  collected: Record<PayMethod, number>;
  refunds: number;
  /** Công suất chỗ ngồi linh hoạt: lượt × ngày so với sức chứa × số ngày. */
  desk: { capacity: number; days: number; visits: number; seatDays: number; pct: number; avgMinutes: number };
  rooms: { spaceId: string; name: string; bookedMinutes: number; openMinutes: number; pct: number; bookings: number; cancelled: number; noShow: number }[];
  offices: { total: number; occupied: number; pct: number };
  renewal: { ended: number; renewed: number; pct: number };
  /** Đối soát sử dụng: phần trừ vào gói theo loại (BR-R04). */
  usage: { kind: BalanceKind; used: number; restored: number }[];
  subsSold: number;
}
export interface DashboardDto {
  today: string;
  deskInUse: number;
  deskCapacity: number;
  fixedTaken: number;
  fixedTotal: number;
  officesTaken: number;
  officesTotal: number;
  roomsInUse: number;
  roomsTotal: number;
  bookingsToday: RoomBookingDto[];
  revenueToday: number;
  collectedToday: number;
  activeSubs: number;
  expiring: SubDto[];
  debt: number;
  overdue: number;
  openCharges: number;
  serverNow: number;
}
export const AuditQuery = z.object({ q: str(60).default(''), action: str(40).default(''), from: str(10).default(''), to: str(10).default(''), limit: z.coerce.number().int().min(1).max(500).default(200) });
export interface AuditRowDto {
  id: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  meta: unknown;
  createdAt: number;
}
