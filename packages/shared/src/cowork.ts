// SPDX-License-Identifier: GPL-3.0-or-later
// LÕI NGHIỆP VỤ VĂN PHÒNG CHIA SẺ — hàm thuần (không phụ thuộc cơ sở dữ liệu), dùng chung máy chủ và giao diện.
// Hiệu lực gói thuê, số dư gói, chống trùng khoảng thời gian, khung đặt phòng họp, trừ giờ trong gói và
// phí vượt, chính sách hủy, làm tròn giờ ngồi, gợi ý hoàn tiền khi hủy gói, tiền thuê tháng theo ngày.
// Quy tắc: docs/02-dac-ta.md (BR-S, BR-P, BR-V, BR-B, BR-H, BR-D, BR-M).
import { localClock, MINUTE } from './time.ts';

// ---------- ngày

export const pad2 = (n: number) => String(n).padStart(2, '0');
const dayIdx = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
};
const fromIdx = (i: number) => new Date(i * 86_400_000).toISOString().slice(0, 10);

/** Ngày cộng n ngày (yyyy-mm-dd). */
export const addDays = (day: string, n: number): string => fromIdx(dayIdx(day) + n);
/** Số ngày từ a tới b (b − a). */
export const daysBetween = (a: string, b: string): number => dayIdx(b) - dayIdx(a);
export const monthOf = (day: string): string => day.slice(0, 7);
export function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
export function addMonthsYm(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const t = y! * 12 + (m! - 1) + n;
  return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`;
}
/** Cộng n tháng theo lịch, ngày vượt cuối tháng thì lấy ngày cuối tháng (31/01 + 1 tháng = 28/02). */
export function addMonths(day: string, n: number): string {
  const ym = addMonthsYm(monthOf(day), n);
  const d = Math.min(Number(day.slice(8, 10)), daysInMonth(ym));
  return `${ym}-${pad2(d)}`;
}
export const firstDayOf = (ym: string) => `${ym}-01`;
export const lastDayOf = (ym: string) => `${ym}-${pad2(daysInMonth(ym))}`;

/** Làm tròn lên tới bội số `step` đồng. */
export const ceilTo = (n: number, step = 1000) => (n <= 0 ? 0 : Math.ceil(n / step) * step);
/** Làm tròn xuống tới bội số `step` đồng. */
export const floorTo = (n: number, step = 1000) => (n <= 0 ? 0 : Math.floor(n / step) * step);

// ---------- không gian, gói thuê

export const SPACE_KINDS = ['hot_desk', 'fixed_desk', 'private_office', 'meeting_room'] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];
export const SPACE_KIND_LABELS: Record<SpaceKind, string> = {
  hot_desk: 'Chỗ ngồi linh hoạt',
  fixed_desk: 'Chỗ ngồi cố định',
  private_office: 'Văn phòng riêng',
  meeting_room: 'Phòng họp',
};

export const PERIOD_UNITS = ['day', 'week', 'month'] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];
export const PERIOD_UNIT_LABELS: Record<PeriodUnit, string> = { day: 'ngày', week: 'tuần', month: 'tháng' };

/** Cách tính sử dụng chỗ ngồi của gói: không giới hạn trong hạn / theo lượt check-in / theo giờ ngồi. */
export const USAGE_MODES = ['unlimited', 'entries', 'hours'] as const;
export type UsageMode = (typeof USAGE_MODES)[number];
export const USAGE_MODE_LABELS: Record<UsageMode, string> = { unlimited: 'Không giới hạn lượt', entries: 'Theo lượt', hours: 'Theo giờ ngồi' };

/** Gói thuê (bảng giá gói). Được CHỐT vào từng gói đã bán (plan_json). */
export interface PlanSnapshot {
  name: string;
  seat: 'hot_desk' | 'fixed_desk';
  unit: PeriodUnit;
  count: number;
  usage: UsageMode;
  /** Số lượt check-in (usage = entries) hoặc số giờ ngồi (usage = hours). */
  quota: number;
  /** Phút phòng họp kèm gói. */
  meetingMinutes: number;
  /** Số trang in kèm gói. */
  printPages: number;
  /** Số lượt khách đi cùng miễn phí. */
  guestPasses: number;
  price: number;
}

/** Ngày kết thúc (gồm cả ngày đó) của gói bắt đầu `start` (BR-P01). */
export function planEndDay(start: string, unit: PeriodUnit, count: number): string {
  const n = Math.max(1, count);
  if (unit === 'day') return addDays(start, n - 1);
  if (unit === 'week') return addDays(start, 7 * n - 1);
  return addDays(addMonths(start, n), -1);
}

/** Loại số dư theo dõi trên gói. */
export const BALANCE_KINDS = ['entry', 'desk_minutes', 'meeting_minutes', 'print', 'guest'] as const;
export type BalanceKind = (typeof BALANCE_KINDS)[number];
export const BALANCE_LABELS: Record<BalanceKind, string> = {
  entry: 'Lượt vào',
  desk_minutes: 'Phút ngồi',
  meeting_minutes: 'Phút phòng họp',
  print: 'Trang in',
  guest: 'Lượt khách đi cùng',
};

/** Hạn mức ban đầu của gói theo từng loại số dư; null = không giới hạn / không theo dõi. */
export function quotaOf(p: PlanSnapshot, kind: BalanceKind): number | null {
  switch (kind) {
    case 'entry':
      return p.usage === 'entries' ? p.quota : null;
    case 'desk_minutes':
      return p.usage === 'hours' ? p.quota * 60 : null;
    case 'meeting_minutes':
      return p.meetingMinutes;
    case 'print':
      return p.printPages;
    case 'guest':
      return p.guestPasses;
  }
}

export type SubPhase = 'upcoming' | 'active' | 'used_up' | 'expired' | 'cancelled';
export const SUB_PHASE_LABELS: Record<SubPhase, string> = {
  upcoming: 'Chưa tới ngày',
  active: 'Đang hiệu lực',
  used_up: 'Hết lượt / giờ',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
};

/** Trạng thái gói suy ra từ ngày và số dư (BR-P01) — không lưu tay. */
export function subPhase(s: { cancelled: boolean; startDay: string; endDay: string; usage: UsageMode; seatLeft: number | null }, today: string): SubPhase {
  if (s.cancelled) return 'cancelled';
  if (today < s.startDay) return 'upcoming';
  if (today > s.endDay) return 'expired';
  if (s.usage !== 'unlimited' && (s.seatLeft ?? 0) <= 0) return 'used_up';
  return 'active';
}

/** Ngày bắt đầu gói gia hạn (BR-P03): ngày sau ngày hết hạn của gói cũ; gói cũ đã hết hạn thì từ hôm nay. */
export function renewalStart(oldEnd: string, today: string): string {
  const next = addDays(oldEnd, 1);
  return next > today ? next : today;
}

/**
 * Gợi ý hoàn tiền khi hủy gói (BR-P04): giá × tỷ lệ còn lại, lấy tỷ lệ nhỏ hơn giữa số ngày chưa dùng và
 * hạn mức chưa dùng (nếu gói tính theo lượt / giờ), làm tròn xuống 1.000đ, không vượt số đã thu.
 */
export function refundSuggestion(a: { price: number; paid: number; startDay: string; endDay: string; today: string; quota: number | null; left: number | null }): number {
  const total = daysBetween(a.startDay, a.endDay) + 1;
  const from = a.today < a.startDay ? a.startDay : addDays(a.today, 1);
  const daysLeft = Math.max(0, Math.min(total, daysBetween(from, a.endDay) + 1));
  let ratio = total > 0 ? daysLeft / total : 0;
  if (a.today < a.startDay) ratio = 1;
  if (a.quota && a.quota > 0 && a.left != null) ratio = Math.min(ratio, Math.max(0, a.left) / a.quota);
  return Math.min(Math.max(0, a.paid), floorTo(a.price * ratio));
}

// ---------- chỗ ngồi (check-in / check-out)

/** Số phút ngồi tính trừ gói (BR-V03): làm tròn lên bội số `step` phút, tối thiểu một bước. */
export function deskMinutes(ms: number, step: number): number {
  const s = Math.max(1, step);
  const m = Math.max(0, ms) / MINUTE;
  return Math.max(s, Math.ceil(m / s - 1e-9) * s);
}

/** Tách số lượng cần dùng thành phần trừ vào gói và phần vượt (BR-V03, BR-V05, BR-B04, BR-D01). */
export function splitQuota(need: number, left: number | null): { fromPlan: number; over: number } {
  const avail = Math.max(0, left ?? 0);
  const fromPlan = Math.min(Math.max(0, need), avail);
  return { fromPlan, over: Math.max(0, need) - fromPlan };
}

/** Tiền theo phút với giá giờ, làm tròn lên 1.000đ. */
export const minutesFee = (minutes: number, pricePerHour: number) => ceilTo((Math.max(0, minutes) * pricePerHour) / 60);

// ---------- phòng họp

/** Chính sách đặt phòng họp, dùng chỗ ngồi, khách đi cùng (Cài đặt → Chính sách). */
export interface CoworkPolicy {
  /** Bước của lưới lịch phòng họp và bội số thời lượng đặt (phút). */
  slotMinutes: number;
  /** Thời lượng đặt phòng họp tối thiểu (phút). */
  minMinutes: number;
  /** Hủy trước giờ họp ít nhất N giờ: hoàn phút đã trừ, bỏ phí vượt. */
  freeCancelHours: number;
  /** Hủy muộn / không đến: giữ bấy nhiêu % phí vượt; phút đã trừ không hoàn. */
  lateCancelFeePct: number;
  /** Quá giờ bắt đầu N phút chưa đến thì được đánh dấu không đến. */
  noShowAfterMinutes: number;
  /** Đổi lịch trước giờ họp ít nhất N giờ; muộn hơn cần quyền room.override. */
  rescheduleHours: number;
  /** Làm tròn giờ ngồi của gói theo giờ (phút). */
  deskRoundMinutes: number;
  /** Phí một lượt khách đi cùng khi gói hết lượt khách. */
  guestFee: number;
  /** Số ngày cho hạn thanh toán hóa đơn. */
  invoiceDueDays: number;
  /** Báo gói sắp hết hạn trước N ngày. */
  expiringDays: number;
}

export const DEFAULT_POLICY: CoworkPolicy = {
  slotMinutes: 30,
  minMinutes: 30,
  freeCancelHours: 24,
  lateCancelFeePct: 50,
  noShowAfterMinutes: 15,
  rescheduleHours: 2,
  deskRoundMinutes: 15,
  guestFee: 50_000,
  invoiceDueDays: 7,
  expiringDays: 7,
};

export type RoomBookingStatus = 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'no_show';
export const ROOM_STATUS_LABELS: Record<RoomBookingStatus, string> = {
  confirmed: 'Đã đặt',
  checked_in: 'Đang họp',
  completed: 'Đã xong',
  cancelled: 'Đã hủy',
  no_show: 'Không đến',
};
/** Lượt đặt còn chiếm phòng (BR-B02). */
export const isRoomActive = (s: RoomBookingStatus) => s === 'confirmed' || s === 'checked_in';

/** Hai khoảng [a1,a2) và [b1,b2) giao nhau (nối tiếp đúng giờ thì không giao). */
export const overlaps = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && b1 < a2;
/** Hai khoảng ngày [a1,a2], [b1,b2] (gồm cả hai đầu) giao nhau. */
export const daysOverlap = (a1: string, a2: string, b1: string, b2: string) => a1 <= b2 && b1 <= a2;

/** Kiểm tra khung đặt phòng họp (BR-B01). Trả về câu lỗi hoặc ''. */
export function validateWindow(start: number, end: number, policy: Pick<CoworkPolicy, 'slotMinutes' | 'minMinutes'>, tz?: string): string {
  if (!(end > start)) return 'Giờ kết thúc phải sau giờ bắt đầu';
  const step = Math.max(1, policy.slotMinutes);
  const lc = localClock(start, tz);
  if (lc.msInMinute !== 0 || lc.minute % step !== 0) return `Giờ bắt đầu phải theo bước ${step} phút`;
  const minutes = (end - start) / MINUTE;
  if (Math.abs(minutes - Math.round(minutes)) > 1e-9 || Math.round(minutes) % step !== 0) return `Thời lượng phải là bội số của ${step} phút`;
  if (minutes < policy.minMinutes) return `Thời lượng tối thiểu ${policy.minMinutes} phút`;
  if (minutes > 24 * 60) return 'Một lượt đặt tối đa 24 giờ';
  return '';
}

export interface MeetingCharge {
  minutes: number;
  /** Phút trừ vào gói. */
  included: number;
  /** Phút vượt phải trả. */
  overage: number;
  /** Phí vượt (làm tròn lên 1.000đ). */
  fee: number;
}

/** Trừ giờ phòng họp trong gói rồi tính phí vượt (BR-B04). `left` = phút phòng họp còn trong gói (null = không có gói). */
export function meetingCharge(minutes: number, left: number | null, pricePerHour: number): MeetingCharge {
  const { fromPlan, over } = splitQuota(minutes, left);
  return { minutes, included: fromPlan, overage: over, fee: minutesFee(over, pricePerHour) };
}

export type CancelRule = 'free' | 'late' | 'venue' | 'no_show';
export interface CancelOutcome {
  rule: CancelRule;
  /** Hoàn phút đã trừ vào gói. */
  restoreMinutes: boolean;
  /** Phí còn giữ lại (từ phí vượt). */
  keepFee: number;
}

/**
 * Hủy / không đến (BR-B05, BR-B08): cơ sở hủy (bảo trì) hoặc khách hủy trước ≥ freeCancelHours → hoàn
 * phút, bỏ phí vượt; hủy muộn hoặc không đến → phút đã trừ không hoàn, giữ lateCancelFeePct % phí vượt
 * (làm tròn lên 1.000đ).
 */
export function cancelOutcome(policy: Pick<CoworkPolicy, 'freeCancelHours' | 'lateCancelFeePct'>, start: number, fee: number, now: number, kind: 'customer' | 'venue' | 'no_show'): CancelOutcome {
  if (kind === 'venue') return { rule: 'venue', restoreMinutes: true, keepFee: 0 };
  if (kind === 'customer' && start - now >= policy.freeCancelHours * 3_600_000) return { rule: 'free', restoreMinutes: true, keepFee: 0 };
  const pct = Math.max(0, Math.min(100, policy.lateCancelFeePct));
  return { rule: kind === 'no_show' ? 'no_show' : 'late', restoreMinutes: false, keepFee: Math.min(fee, ceilTo((fee * pct) / 100)) };
}

// ---------- hợp đồng văn phòng riêng

export interface ProrateSeg {
  month: string;
  from: string;
  to: string;
  days: number;
  monthDays: number;
  amount: number;
}

/** Tiền thuê tháng cho khoảng [from, to] (BR-H03): đủ tháng = giá tháng; tháng lẻ tính theo ngày (làm tròn từng tháng tới đồng). */
export function prorate(monthly: number, from: string, to: string): { amount: number; segs: ProrateSeg[] } {
  const segs: ProrateSeg[] = [];
  if (to < from) return { amount: 0, segs };
  let m = monthOf(from);
  while (m <= monthOf(to) && segs.length < 240) {
    const a = from > firstDayOf(m) ? from : firstDayOf(m);
    const b = to < lastDayOf(m) ? to : lastDayOf(m);
    const md = daysInMonth(m);
    const days = daysBetween(a, b) + 1;
    segs.push({ month: m, from: a, to: b, days, monthDays: md, amount: days === md ? monthly : Math.round((monthly * days) / md) });
    m = addMonthsYm(m, 1);
  }
  return { amount: segs.reduce((n, s) => n + s.amount, 0), segs };
}

/** Khoảng ngày của hợp đồng nằm trong kỳ `period` (yyyy-mm); null nếu hợp đồng không hiệu lực trong kỳ. */
export function periodCoverage(period: string, startDay: string, endDay: string): { from: string; to: string } | null {
  const from = startDay > firstDayOf(period) ? startDay : firstDayOf(period);
  const to = endDay < lastDayOf(period) ? endDay : lastDayOf(period);
  return from <= to ? { from, to } : null;
}

/** Chia số tiền theo trọng số, làm tròn đồng, phần lẻ dồn vào phần tử đầu. */
export function allocate(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + Math.max(0, w), 0);
  if (!sum) return weights.map(() => 0);
  const out = weights.map((w) => Math.floor((amount * Math.max(0, w)) / sum));
  out[0]! += amount - out.reduce((n, v) => n + v, 0);
  return out;
}
