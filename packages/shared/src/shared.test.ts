// SPDX-License-Identifier: GPL-3.0-or-later
// Lõi thuần (docs/02-dac-ta.md): hiệu lực gói, số dư, gợi ý hoàn tiền, giờ ngồi, phòng họp, tiền thuê tháng.
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  allocate,
  cancelOutcome,
  deskMinutes,
  localDayStart,
  meetingCharge,
  MINUTE,
  normalizeSearch,
  periodCoverage,
  permissionsOf,
  planEndDay,
  prorate,
  quotaOf,
  refundSuggestion,
  renewalStart,
  roleCan,
  splitQuota,
  subPhase,
  translate,
  validateWindow,
  type PlanSnapshot,
} from './index.ts';

const TZ = 'Asia/Ho_Chi_Minh';
const plan = (o: Partial<PlanSnapshot> = {}): PlanSnapshot => ({ name: 'G', seat: 'hot_desk', unit: 'month', count: 1, usage: 'unlimited', quota: 0, meetingMinutes: 120, printPages: 50, guestPasses: 2, price: 2_000_000, ...o });

describe('lõi văn phòng chia sẻ', () => {
  it('chuẩn hóa tìm kiếm và dịch câu có tham số', () => {
    expect(normalizeSearch('  Đường  Phố Hà Nội ')).toBe('duong pho ha noi');
    expect(translate('vi', 'Xin chào {name}', { name: 'An' })).toBe('Xin chào An');
  });

  it('BR-K02 quyền theo vai trò', () => {
    expect(roleCan('owner', 'settings.manage')).toBe(true);
    expect(roleCan('manager', 'room.override')).toBe(true);
    expect(roleCan('manager', 'settings.manage')).toBe(false);
    expect(roleCan('reception', 'sub.sell')).toBe(true);
    expect(roleCan('reception', 'sub.cancel')).toBe(false);
    expect(roleCan('reception', 'invoice.adjust')).toBe(false);
    expect(roleCan('accountant', 'invoice.adjust')).toBe(true);
    expect(roleCan('accountant', 'desk.checkin')).toBe(false);
    expect(permissionsOf('staff')).toEqual(['desk.view', 'desk.checkin', 'room.view', 'charge.create']);
  });

  it('BR-P01 ngày hết hạn gói theo ngày / tuần / tháng lịch', () => {
    expect(planEndDay('2026-12-16', 'day', 1)).toBe('2026-12-16');
    expect(planEndDay('2026-12-16', 'week', 2)).toBe('2026-12-29');
    expect(planEndDay('2026-12-16', 'month', 1)).toBe('2027-01-15');
    expect(planEndDay('2027-01-31', 'month', 1)).toBe('2027-02-27');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
  });

  it('BR-P01 trạng thái gói suy ra từ ngày và số dư', () => {
    const s = { cancelled: false, startDay: '2026-12-16', endDay: '2027-01-15', usage: 'entries' as const, seatLeft: 3 };
    expect(subPhase(s, '2026-12-15')).toBe('upcoming');
    expect(subPhase(s, '2026-12-20')).toBe('active');
    expect(subPhase({ ...s, seatLeft: 0 }, '2026-12-20')).toBe('used_up');
    expect(subPhase(s, '2027-01-16')).toBe('expired');
    expect(subPhase({ ...s, cancelled: true }, '2026-12-20')).toBe('cancelled');
    expect(subPhase({ ...s, usage: 'unlimited', seatLeft: null }, '2026-12-20')).toBe('active');
  });

  it('BR-S02 hạn mức theo loại số dư của gói', () => {
    expect(quotaOf(plan({ usage: 'entries', quota: 10 }), 'entry')).toBe(10);
    expect(quotaOf(plan({ usage: 'hours', quota: 40 }), 'desk_minutes')).toBe(2400);
    expect(quotaOf(plan(), 'entry')).toBeNull();
    expect(quotaOf(plan(), 'meeting_minutes')).toBe(120);
  });

  it('BR-P03 gia hạn nối tiếp ngày hết hạn, gói đã hết thì từ hôm nay', () => {
    expect(renewalStart('2026-12-31', '2026-12-20')).toBe('2027-01-01');
    expect(renewalStart('2026-12-10', '2026-12-20')).toBe('2026-12-20');
  });

  it('BR-P04 gợi ý hoàn tiền theo tỷ lệ nhỏ hơn giữa ngày còn lại và hạn mức còn lại', () => {
    // gói 30 ngày, hủy ngày thứ 10 (còn 20 ngày) → 2/3; chưa thu đủ thì không hoàn quá số đã thu
    expect(refundSuggestion({ price: 3_000_000, paid: 3_000_000, startDay: '2026-12-01', endDay: '2026-12-30', today: '2026-12-10', quota: null, left: null })).toBe(2_000_000);
    expect(refundSuggestion({ price: 3_000_000, paid: 1_000_000, startDay: '2026-12-01', endDay: '2026-12-30', today: '2026-12-10', quota: null, left: null })).toBe(1_000_000);
    // gói lượt: còn 2/10 lượt → 20%
    expect(refundSuggestion({ price: 1_000_000, paid: 1_000_000, startDay: '2026-12-01', endDay: '2027-01-31', today: '2026-12-05', quota: 10, left: 2 })).toBe(200_000);
    // chưa tới ngày bắt đầu → hoàn đủ
    expect(refundSuggestion({ price: 550_000, paid: 550_000, startDay: '2026-12-20', endDay: '2026-12-26', today: '2026-12-16', quota: null, left: null })).toBe(550_000);
  });

  it('BR-V03 giờ ngồi làm tròn lên theo bước, tối thiểu một bước', () => {
    expect(deskMinutes(1 * MINUTE, 15)).toBe(15);
    expect(deskMinutes(61 * MINUTE, 15)).toBe(75);
    expect(deskMinutes(60 * MINUTE, 15)).toBe(60);
    expect(splitQuota(90, 60)).toEqual({ fromPlan: 60, over: 30 });
    expect(splitQuota(3, null)).toEqual({ fromPlan: 0, over: 3 });
  });

  it('BR-B01 khung đặt phòng họp theo bước và thời lượng tối thiểu', () => {
    const d0 = localDayStart('2026-12-16', TZ);
    const p = { slotMinutes: 30, minMinutes: 30 };
    expect(validateWindow(d0 + 9 * 60 * MINUTE, d0 + 10 * 60 * MINUTE, p, TZ)).toBe('');
    expect(validateWindow(d0 + 9 * 60 * MINUTE + 15 * MINUTE, d0 + 10 * 60 * MINUTE, p, TZ)).toMatch(/bước 30/);
    expect(validateWindow(d0 + 9 * 60 * MINUTE, d0 + 9 * 60 * MINUTE + 45 * MINUTE, p, TZ)).toMatch(/bội số/);
    expect(validateWindow(d0 + 9 * 60 * MINUTE, d0 + 9 * 60 * MINUTE, p, TZ)).toMatch(/sau giờ bắt đầu/);
  });

  it('BR-B04 trừ phút trong gói rồi tính phí vượt làm tròn lên 1.000đ', () => {
    expect(meetingCharge(120, 90, 150_000)).toEqual({ minutes: 120, included: 90, overage: 30, fee: 75_000 });
    expect(meetingCharge(90, null, 250_000)).toEqual({ minutes: 90, included: 0, overage: 90, fee: 375_000 });
    expect(meetingCharge(60, 300, 100_000).fee).toBe(0);
    expect(meetingCharge(20, 0, 100_000).fee).toBe(34_000);
  });

  it('BR-B05 BR-B08 hủy sớm hoàn phút, hủy muộn / không đến giữ % phí', () => {
    const p = { freeCancelHours: 24, lateCancelFeePct: 50 };
    const start = 100 * 3_600_000;
    expect(cancelOutcome(p, start, 300_000, start - 25 * 3_600_000, 'customer')).toEqual({ rule: 'free', restoreMinutes: true, keepFee: 0 });
    expect(cancelOutcome(p, start, 300_000, start - 2 * 3_600_000, 'customer')).toEqual({ rule: 'late', restoreMinutes: false, keepFee: 150_000 });
    expect(cancelOutcome(p, start, 75_000, start + 20 * MINUTE, 'no_show')).toEqual({ rule: 'no_show', restoreMinutes: false, keepFee: 38_000 });
    expect(cancelOutcome(p, start, 300_000, start - MINUTE, 'venue')).toEqual({ rule: 'venue', restoreMinutes: true, keepFee: 0 });
  });

  it('BR-H03 tiền thuê tháng lẻ tính theo ngày, đủ tháng đúng giá', () => {
    expect(prorate(12_000_000, '2026-12-01', '2026-12-31').amount).toBe(12_000_000);
    expect(prorate(31_000_000, '2026-12-15', '2026-12-31').amount).toBe(17_000_000);
    expect(prorate(28_000_000, '2027-02-01', '2027-02-14').amount).toBe(14_000_000);
    expect(periodCoverage('2026-12', '2026-12-15', '2027-06-14')).toEqual({ from: '2026-12-15', to: '2026-12-31' });
    expect(periodCoverage('2027-07', '2026-12-15', '2027-06-14')).toBeNull();
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
  });
});
