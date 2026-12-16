// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử: khu chỗ ngồi linh hoạt, chỗ cố định, văn phòng riêng, phòng họp, gói thuê,
// dịch vụ, công ty, hội viên, vài gói đã bán, người đang ngồi, lượt đặt phòng họp, hợp đồng văn phòng có
// cọc và dịch vụ phát sinh. Chỉ chủ cơ sở tạo được và chỉ khi CHƯA có không gian nào (không ghi đè dữ liệu thật).
import { addDays, addMonths, localClock, localDayStart, MINUTE, monthOf } from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict } from '../core/errors.ts';
import { requirePerm } from './perm.ts';
import { saveCompany, saveMember } from './members.ts';
import { savePlan, saveService, saveSpace } from './catalog.ts';
import { sellSub } from './subs.ts';
import { checkIn } from './visits.ts';
import { createRoomBooking } from './rooms.ts';
import { addServiceCharge } from './charges.ts';
import { collectDeposit, createContract } from './contracts.ts';
import { getPolicy, shopTz, today } from './common.ts';

export function seedDemo(ctx: AppContext, actor: Actor): { spaces: number; members: number } {
  requirePerm(actor, 'settings.manage');
  if (ctx.db.get('SELECT 1 FROM spaces LIMIT 1')) throw conflict('HAS_DATA', 'Cơ sở đã có không gian, không tạo dữ liệu mẫu');
  let k = 0;
  const key = () => `demo-${ctx.now()}-${++k}`;
  const canCollect = !!ctx.db.get<Row>("SELECT 1 FROM shifts WHERE user_id = ? AND status = 'open'", actor.userId);
  const pay = (amount: number) => ({ method: 'cash' as const, amount: canCollect ? amount : 0 });
  return ctx.db.tx(() => {
    const space = (code: string, name: string, kind: 'hot_desk' | 'fixed_desk' | 'private_office' | 'meeting_room', capacity: number, extra: Partial<{ floor: string; areaM2: number; amenities: string; priceHour: number; priceDay: number; priceMonth: number }> = {}) =>
      saveSpace(ctx, actor, null, { code, name, kind, capacity, floor: extra.floor ?? 'Tầng 1', areaM2: extra.areaM2 ?? 0, amenities: extra.amenities ?? '', priceHour: extra.priceHour ?? 0, priceDay: extra.priceDay ?? 0, priceMonth: extra.priceMonth ?? 0, sort: k++, active: true });
    const zoneA = space('HD-A', 'Khu linh hoạt A', 'hot_desk', 30, { amenities: 'Wifi, ổ cắm, tủ đồ', priceHour: 30_000, priceDay: 120_000 });
    space('HD-B', 'Khu yên tĩnh B', 'hot_desk', 16, { floor: 'Tầng 2', amenities: 'Không gian yên tĩnh, đèn bàn', priceHour: 35_000, priceDay: 140_000 });
    const fixed = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06'].map((c) => space(c, `Chỗ cố định ${c}`, 'fixed_desk', 1, { floor: 'Tầng 2', amenities: 'Bàn riêng, tủ khóa', priceHour: 35_000, priceMonth: 3_500_000 }));
    const p101 = space('P101', 'Văn phòng 101', 'private_office', 4, { areaM2: 18, amenities: 'Cửa khóa thẻ, điều hòa riêng', priceMonth: 12_000_000 });
    space('P102', 'Văn phòng 102', 'private_office', 6, { areaM2: 24, amenities: 'Cửa khóa thẻ, cửa sổ', priceMonth: 16_000_000 });
    const p201 = space('P201', 'Văn phòng 201', 'private_office', 10, { floor: 'Tầng 2', areaM2: 40, amenities: 'Phòng họp nhỏ bên trong', priceMonth: 28_000_000 });
    const sm = space('MR-1', 'Phòng họp Sao Mai', 'meeting_room', 6, { amenities: 'TV 55 inch, bảng trắng', priceHour: 150_000 });
    const bm = space('MR-2', 'Phòng họp Bình Minh', 'meeting_room', 12, { amenities: 'Máy chiếu, hội nghị trực tuyến', priceHour: 250_000 });
    space('MR-3', 'Hội trường nhỏ', 'meeting_room', 40, { floor: 'Tầng 3', amenities: 'Âm thanh, máy chiếu, sân khấu', priceHour: 600_000 });

    const plan = (name: string, seat: 'hot_desk' | 'fixed_desk', unit: 'day' | 'week' | 'month', count: number, usage: 'unlimited' | 'entries' | 'hours', quota: number, meetingMinutes: number, printPages: number, guestPasses: number, price: number) =>
      savePlan(ctx, actor, null, { name, seat, unit, count, usage, quota, meetingMinutes, printPages, guestPasses, price, sort: k++, active: true });
    plan('Gói ngày', 'hot_desk', 'day', 1, 'unlimited', 0, 30, 10, 0, 120_000);
    const week = plan('Gói tuần linh hoạt', 'hot_desk', 'week', 1, 'unlimited', 0, 60, 50, 1, 550_000);
    const ten = plan('Gói 10 lượt', 'hot_desk', 'month', 2, 'entries', 10, 60, 50, 1, 1_000_000);
    const hours = plan('Gói 40 giờ', 'hot_desk', 'month', 1, 'hours', 40, 60, 50, 1, 1_400_000);
    const month = plan('Gói tháng linh hoạt', 'hot_desk', 'month', 1, 'unlimited', 0, 240, 200, 4, 2_200_000);
    const fixedPlan = plan('Gói tháng chỗ cố định', 'fixed_desk', 'month', 1, 'unlimited', 0, 480, 300, 4, 3_500_000);

    const service = (name: string, kind: 'print' | 'drink' | 'mail' | 'other', unit: string, price: number) => saveService(ctx, actor, null, { name, kind, unit, price, sort: k++, active: true });
    const printBw = service('In đen trắng A4', 'print', 'trang', 1_000);
    service('In màu A4', 'print', 'trang', 5_000);
    const coffee = service('Cà phê sữa', 'drink', 'ly', 25_000);
    service('Trà đào', 'drink', 'ly', 30_000);
    const mail = service('Nhận thư / bưu phẩm', 'mail', 'lần', 0);
    service('Tủ khóa theo ngày', 'other', 'ngày', 20_000);

    const saoViet = saveCompany(ctx, actor, null, { name: 'Công ty TNHH Phần mềm Sao Việt', taxCode: '0312345678', contactName: 'Trần Minh Quân', phone: '0903111222', email: 'ketoan@saoviet.example', address: 'Quận 1, TP.HCM', note: '', active: true });
    const moc = saveCompany(ctx, actor, null, { name: 'Công ty CP Thiết kế Mộc', taxCode: '0319876543', contactName: 'Lê Thu Hà', phone: '0904555666', email: 'admin@moc.example', address: 'Quận 3, TP.HCM', note: '', active: true });
    const mem = (name: string, phone: string, companyId: string | null = null) => saveMember(ctx, actor, null, { name, phone, email: '', code: '', companyId, note: '', active: true });
    const an = mem('Nguyễn Văn An', '0901000001');
    const binh = mem('Phạm Thị Bình', '0901000002');
    const cuong = mem('Lê Quốc Cường', '0901000003');
    const dung = mem('Võ Thùy Dung', '0901000004');
    const quan = mem('Trần Minh Quân', '0903111222', saoViet.id);
    mem('Đỗ Hải Yến', '0903111223', saoViet.id);
    const ha = mem('Lê Thu Hà', '0904555666', moc.id);
    const khoa = mem('Hồ Đăng Khoa', '0901000008');

    const day = today(ctx);
    const sell = (memberId: string, planId: string, startDay = day, seatSpaceId: string | null = null, billToCompany = false, amount = 0) =>
      sellSub(ctx, actor, { clientKey: key(), memberId, planId, startDay, seatSpaceId, billToCompany, discount: 0, discountReason: '', pay: pay(amount), note: '' });
    const sAn = sell(an.id, month.id, day, null, false, 2_200_000);
    const sBinh = sell(binh.id, ten.id, day, null, false, 1_000_000);
    const sCuong = sell(cuong.id, hours.id, day, null, false, 700_000);
    sell(dung.id, fixedPlan.id, day, fixed[0]!.id, false, 3_500_000);
    sell(quan.id, fixedPlan.id, day, fixed[1]!.id, true);
    sell(khoa.id, week.id, addDays(day, 1));

    const ci = (memberId: string, subscriptionId: string | null, spaceId: string, guests = 0) =>
      checkIn(ctx, actor, { clientKey: key(), memberId, subscriptionId, spaceId, guests, guestNames: guests ? 'Khách của hội viên' : '', note: '' });
    ci(an.id, sAn.id, zoneA.id, 1);
    ci(binh.id, sBinh.id, zoneA.id);
    ci(cuong.id, sCuong.id, zoneA.id);
    ci(khoa.id, null, zoneA.id);

    // Phòng họp: hai lượt hôm nay (khung kế tiếp) và một lượt ngày mai
    const tz = shopTz(ctx);
    const slot = getPolicy(ctx).slotMinutes;
    const lc = localClock(ctx.now(), tz);
    const nextMin = Math.ceil((lc.minute + 1) / slot) * slot;
    const base = nextMin + 120 <= 22 * 60 ? localDayStart(day, tz) + nextMin * MINUTE : localDayStart(addDays(day, 1), tz) + 9 * 60 * MINUTE;
    const book = (spaceId: string, start: number, minutes: number, memberId: string | null, companyId: string | null, attendees: number) =>
      createRoomBooking(ctx, actor, { clientKey: key(), spaceId, start, end: start + minutes * MINUTE, memberId, companyId, customerName: '', phone: '', attendees, useSubscription: true, note: '' });
    book(sm.id, base, 90, an.id, null, 4);
    book(bm.id, base + 60 * MINUTE, 120, null, saoViet.id, 10);
    book(sm.id, localDayStart(addDays(day, 1), tz) + 14 * 60 * MINUTE, 60, cuong.id, null, 3);

    // Hợp đồng văn phòng: Sao Việt thuê P101 từ đầu tháng, Mộc thuê P201 từ giữa tháng
    const c1 = createContract(ctx, actor, { clientKey: key(), companyId: saoViet.id, spaceId: p101.id, startDay: `${monthOf(day)}-01`, endDay: addDays(addMonths(`${monthOf(day)}-01`, 12), -1), monthlyRent: 12_000_000, deposit: 24_000_000, seats: 4, accessCards: 'Thẻ 1001, 1002, 1003, 1004', note: '' });
    if (canCollect) collectDeposit(ctx, actor, c1.id, { clientKey: key(), method: 'transfer', amount: 24_000_000 });
    createContract(ctx, actor, { clientKey: key(), companyId: moc.id, spaceId: p201.id, startDay: `${monthOf(day)}-15`, endDay: addDays(addMonths(`${monthOf(day)}-15`, 6), -1), monthlyRent: 28_000_000, deposit: 56_000_000, seats: 8, accessCards: '', note: '' });

    const charge = (accountType: 'member' | 'company', accountId: string, memberId: string | null, s: { id: string; name: string; kind: 'print' | 'drink' | 'mail' | 'other'; price: number }, qty: number, note = '') =>
      addServiceCharge(ctx, actor, { clientKey: key(), accountType, accountId, memberId, serviceId: s.id, kind: s.kind, name: s.name, qty, unitPrice: s.price, note });
    charge('member', an.id, an.id, printBw, 30);
    charge('member', binh.id, binh.id, coffee, 2);
    charge('company', saoViet.id, quan.id, printBw, 120);
    charge('company', moc.id, ha.id, mail, 1, 'Bưu phẩm từ khách hàng, đã ký nhận');
    return { spaces: ctx.db.get<Row>('SELECT COUNT(*) AS n FROM spaces')!.n as number, members: ctx.db.get<Row>('SELECT COUNT(*) AS n FROM members')!.n as number };
  });
}
