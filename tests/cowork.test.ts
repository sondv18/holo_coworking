// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ văn phòng chia sẻ qua API (docs/02-dac-ta.md): bán gói, gia hạn, hủy & hoàn tiền; check-in /
// check-out trừ lượt / giờ, sức chứa, khách đi cùng; phòng họp chống trùng, trừ giờ gói, phí vượt, hủy theo
// chính sách; hợp đồng văn phòng, cọc, hóa đơn tháng chống trùng, thanh lý; dịch vụ phát sinh; tiền, ca.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  localDayStart,
  MINUTE,
  type ChargeDto,
  type ContractDto,
  type DebtRowDto,
  type InvoiceDto,
  type ReportDto,
  type RoomBookingDto,
  type SettlementDto,
  type ShiftDto,
  type SubDto,
  type VisitDto,
} from '../packages/shared/src/index.ts';
import { Client, makeApp, setupOwner, TZ, type Clock } from './helpers.ts';

const D = '2026-12-16'; // thứ Tư
const at = (hhmm: string, day = D) => {
  const [h, m] = hhmm.split(':').map(Number);
  return localDayStart(day, TZ) + (h! * 60 + m!) * MINUTE;
};

let app: FastifyInstance;
let c: Client;
let clock: Clock;
let key = 0;
const k = () => `k${++key}`;
const ids: Record<string, string> = {};

beforeEach(async () => {
  clock = { now: at('09:00') };
  ({ app } = await makeApp({ clock }));
  c = await setupOwner(app);
  await c.ok('PUT', '/shop', { name: 'Cowork Test', timezone: TZ, requireShift: true, openMin: 7 * 60, closeMin: 22 * 60 });
  const sp = (code: string, kind: string, capacity: number, extra: Record<string, unknown> = {}) => c.ok<{ id: string }>('POST', '/spaces', { code, name: code, kind, capacity, ...extra }).then((r) => r.id);
  ids.zone = await sp('HD-A', 'hot_desk', 3, { priceHour: 30_000, priceDay: 120_000 });
  ids.f1 = await sp('F01', 'fixed_desk', 1, { priceHour: 30_000 });
  ids.office = await sp('P101', 'private_office', 4, { priceMonth: 12_000_000 });
  ids.room = await sp('MR-1', 'meeting_room', 6, { priceHour: 150_000 });
  ids.room2 = await sp('MR-2', 'meeting_room', 10, { priceHour: 200_000 });
  const plan = (name: string, o: Record<string, unknown>) => c.ok<{ id: string }>('POST', '/plans', { name, seat: 'hot_desk', unit: 'month', count: 1, usage: 'unlimited', price: 2_000_000, ...o }).then((r) => r.id);
  ids.month = await plan('Tháng', { meetingMinutes: 120, printPages: 50, guestPasses: 1 });
  ids.ten = await plan('10 lượt', { usage: 'entries', quota: 10, price: 1_000_000 });
  ids.hours = await plan('10 giờ', { usage: 'hours', quota: 10, price: 500_000 });
  ids.fixed = await plan('Cố định', { seat: 'fixed_desk', price: 3_000_000, meetingMinutes: 60 });
  ids.co = (await c.ok<{ id: string }>('POST', '/companies', { name: 'Công ty Sao', taxCode: '0312345678' })).id;
  const mem = (name: string, companyId: string | null = null) => c.ok<{ id: string }>('POST', '/members', { name, phone: '090' + name.length, companyId }).then((r) => r.id);
  ids.an = await mem('An');
  ids.binh = await mem('Bình');
  ids.cuong = await mem('Cường', ids.co);
  await c.ok('POST', '/shifts', { openingCash: 0 });
});
afterEach(() => app.close());

const sell = (memberId: string, planId: string, extra: Record<string, unknown> = {}) => c.ok<SubDto>('POST', '/subs', { clientKey: k(), memberId, planId, startDay: D, ...extra });
const checkin = (memberId: string, subscriptionId: string | null, spaceId = ids.zone!, guests = 0) => c.ok<VisitDto>('POST', '/visits', { clientKey: k(), memberId, subscriptionId, spaceId, guests });
const book = (spaceId: string, from: string, to: string, extra: Record<string, unknown> = {}, day = D) =>
  c.ok<RoomBookingDto>('POST', '/rooms', { clientKey: k(), spaceId, start: at(from, day), end: at(to, day), memberId: ids.an, attendees: 2, ...extra });
const bal = (s: SubDto, kind: string) => s.balances.find((b) => b.kind === kind);
const openCharges = (accountId: string) => c.ok<ChargeDto[]>('GET', `/charges?status=open&accountType=member&accountId=${accountId}`);

async function addUser(role: string, username: string): Promise<Client> {
  await c.ok('POST', '/users', { username, fullName: username, role, password: 'matkhau-test-1' });
  const u = new Client(app);
  await u.login(username, 'matkhau-test-1');
  return u;
}

describe('gói thuê', () => {
  it('BR-P01 bán gói: chốt giá gói, lập hóa đơn gói, thu một phần còn nợ', async () => {
    const s = await sell(ids.an!, ids.month!, { pay: { method: 'cash', amount: 500_000 } });
    expect(s.endDay).toBe('2027-01-15');
    expect(s.phase).toBe('active');
    expect(s.plan.price).toBe(2_000_000);
    // đổi giá bảng gói không ảnh hưởng gói đã bán
    await c.ok('PUT', `/plans/${ids.month}`, { name: 'Tháng', seat: 'hot_desk', unit: 'month', count: 1, usage: 'unlimited', price: 2_500_000 });
    const again = await c.ok<SubDto>('GET', `/subs/${s.id}`);
    expect(again.plan.price).toBe(2_000_000);
    const inv = await c.ok<InvoiceDto>('GET', `/invoices/${s.invoiceId}`);
    expect(inv.kind).toBe('plan');
    expect(inv.total).toBe(2_000_000);
    expect(inv.balance).toBe(1_500_000);
    expect(inv.status).toBe('partial');
    expect(bal(s, 'meeting_minutes')).toMatchObject({ quota: 120, used: 0, left: 120 });
  });

  it('BR-M06 bán gói gửi trùng clientKey không tạo gói thứ hai', async () => {
    const body = { clientKey: 'dup-1', memberId: ids.an, planId: ids.month, startDay: D };
    const a = await c.ok<SubDto>('POST', '/subs', body);
    const b = await c.ok<SubDto>('POST', '/subs', body);
    expect(b.id).toBe(a.id);
    expect((await c.ok<SubDto[]>('GET', '/subs')).length).toBe(1);
  });

  it('BR-P02 chỗ cố định không bị hai gói giữ trùng ngày', async () => {
    const r = await c.req('POST', '/subs', { clientKey: k(), memberId: ids.an, planId: ids.fixed, startDay: D });
    expect(r.statusCode).toBe(422);
    await sell(ids.an!, ids.fixed!, { seatSpaceId: ids.f1 });
    const dup = await c.req('POST', '/subs', { clientKey: k(), memberId: ids.binh, planId: ids.fixed, startDay: '2026-12-20', seatSpaceId: ids.f1 });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('SEAT_TAKEN');
    // ngày sau khi gói trước hết hạn thì được
    await sell(ids.binh!, ids.fixed!, { seatSpaceId: ids.f1, startDay: '2027-01-16' });
  });

  it('BR-P03 gia hạn nối tiếp ngày hết hạn, giữ chỗ cố định, không gia hạn hai lần', async () => {
    const s = await sell(ids.an!, ids.fixed!, { seatSpaceId: ids.f1 });
    const r = await c.ok<SubDto>('POST', `/subs/${s.id}/renew`, { clientKey: k() });
    expect(r.startDay).toBe('2027-01-16');
    expect(r.seatSpaceId).toBe(ids.f1);
    expect(r.renewedFromId).toBe(s.id);
    expect((await c.ok<SubDto>('GET', `/subs/${s.id}`)).renewedToId).toBe(r.id);
    const twice = await c.req('POST', `/subs/${s.id}/renew`, { clientKey: k() });
    expect(twice.json().code).toBe('SUB_RENEWED');
  });

  it('BR-P04 hủy gói: hoàn tiền, hóa đơn gói điều chỉnh về số giữ lại, cần quyền', async () => {
    const s = await sell(ids.an!, ids.month!, { pay: { method: 'cash', amount: 2_000_000 } });
    clock.now = at('09:00', '2026-12-25');
    const cur = await c.ok<SubDto>('GET', `/subs/${s.id}`);
    expect(cur.refundSuggest).toBeGreaterThan(0);
    const reception = await addUser('reception', 'letan');
    expect((await reception.req('POST', `/subs/${s.id}/cancel`, { clientKey: k(), reason: 'Chuyển công tác', refund: 1_000_000 })).statusCode).toBe(403);
    const x = await c.ok<SubDto>('POST', `/subs/${s.id}/cancel`, { clientKey: k(), reason: 'Chuyển công tác', refund: 1_000_000 });
    expect(x.phase).toBe('cancelled');
    const inv = await c.ok<InvoiceDto>('GET', `/invoices/${s.invoiceId}`);
    expect(inv.paid).toBe(1_000_000);
    expect(inv.total).toBe(1_000_000);
    expect(inv.balance).toBe(0);
    expect(inv.adjustments[0]!.amount).toBe(-1_000_000);
  });
});

describe('chỗ ngồi', () => {
  it('BR-V01 không gói thì mua vé ngày; một hội viên chỉ một lượt đang ở', async () => {
    const v = await checkin(ids.an!, null);
    expect(v.fee).toBe(120_000);
    expect((await openCharges(ids.an!))[0]!.kind).toBe('day_pass');
    const again = await c.req('POST', '/visits', { clientKey: k(), memberId: ids.an, subscriptionId: null, spaceId: ids.zone });
    expect(again.json().code).toBe('ALREADY_IN');
    // chỗ cố định không cho người không giữ chỗ
    await c.ok('POST', `/visits/${v.id}/checkout`);
    const f = await c.req('POST', '/visits', { clientKey: k(), memberId: ids.an, subscriptionId: null, spaceId: ids.f1 });
    expect(f.json().code).toBe('SEAT_OTHER');
  });

  it('BR-V02 gói theo lượt: trừ một lượt mỗi ngày, vào lại trong ngày không trừ thêm', async () => {
    const s = await sell(ids.an!, ids.ten!);
    const v1 = await checkin(ids.an!, s.id);
    expect(v1.entryUsed).toBe(1);
    await c.ok('POST', `/visits/${v1.id}/checkout`);
    const v2 = await checkin(ids.an!, s.id);
    expect(v2.entryUsed).toBe(0);
    await c.ok('POST', `/visits/${v2.id}/checkout`);
    clock.now = at('09:00', '2026-12-17');
    await checkin(ids.an!, s.id);
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'entry')).toMatchObject({ used: 2, left: 8 });
  });

  it('BR-V03 gói theo giờ: trừ phút làm tròn 15 phút, vượt số dư tính phí theo giá giờ khu', async () => {
    const s = await sell(ids.an!, ids.hours!);
    const v1 = await checkin(ids.an!, s.id);
    clock.now += 8 * 60 * MINUTE + 50 * MINUTE; // 8:50 → làm tròn 9:00
    const o1 = await c.ok<VisitDto>('POST', `/visits/${v1.id}/checkout`);
    expect(o1.deskMinutes).toBe(540);
    const v2 = await checkin(ids.an!, s.id);
    clock.now += 2 * 60 * MINUTE; // còn 60 phút, ngồi 120 → vượt 60
    const o2 = await c.ok<VisitDto>('POST', `/visits/${v2.id}/checkout`);
    expect(o2.deskMinutes).toBe(60);
    expect(o2.overMinutes).toBe(60);
    expect(o2.fee).toBe(30_000);
    // check-out lần nữa không trừ thêm
    await c.ok('POST', `/visits/${v2.id}/checkout`);
    const after = await c.ok<SubDto>('GET', `/subs/${s.id}`);
    expect(after.phase).toBe('used_up');
    expect((await c.req('POST', '/visits', { clientKey: k(), memberId: ids.an, subscriptionId: s.id, spaceId: ids.zone })).json().code).toBe('SUB_USED_UP');
  });

  it('BR-V04 khu linh hoạt không vượt sức chứa (tính cả khách)', async () => {
    await checkin(ids.an!, null, ids.zone, 1);
    await checkin(ids.binh!, null);
    const r = await c.req('POST', '/visits', { clientKey: k(), memberId: ids.cuong, subscriptionId: null, spaceId: ids.zone });
    expect(r.json().code).toBe('FULL');
  });

  it('BR-V05 khách đi cùng: trừ lượt khách trong gói, hết thì thu phí khách', async () => {
    const s = await sell(ids.an!, ids.month!);
    const v = await checkin(ids.an!, s.id, ids.zone, 2);
    expect(v.fee).toBe(50_000);
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'guest')).toMatchObject({ used: 1, left: 0 });
  });

  it('BR-V06 hủy lượt check-in nhầm hoàn lượt và hủy phí, cần quyền', async () => {
    const s = await sell(ids.an!, ids.ten!);
    const v = await checkin(ids.binh!, null);
    const v2 = await checkin(ids.an!, s.id);
    const staff = await addUser('staff', 'nhanvien');
    expect((await staff.req('POST', `/visits/${v.id}/void`, { reason: 'Bấm nhầm' })).statusCode).toBe(403);
    await c.ok('POST', `/visits/${v.id}/void`, { reason: 'Bấm nhầm' });
    await c.ok('POST', `/visits/${v2.id}/void`, { reason: 'Bấm nhầm' });
    expect(await openCharges(ids.binh!)).toEqual([]);
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'entry')).toMatchObject({ used: 0, left: 10 });
  });
});

describe('phòng họp', () => {
  it('BR-B01 BR-B03 khung giờ theo bước, số người không vượt sức chứa', async () => {
    expect((await c.req('POST', '/rooms', { clientKey: k(), spaceId: ids.room, start: at('10:15'), end: at('11:00'), memberId: ids.an })).statusCode).toBe(422);
    expect((await c.req('POST', '/rooms', { clientKey: k(), spaceId: ids.room, start: at('10:00'), end: at('11:00'), memberId: ids.an, attendees: 8 })).statusCode).toBe(422);
    expect((await c.req('POST', '/rooms', { clientKey: k(), spaceId: ids.room, start: at('07:00'), end: at('08:00'), memberId: ids.an })).statusCode).toBe(422);
  });

  it('BR-B02 chống trùng khung giờ trong phòng; nối tiếp đúng giờ thì được', async () => {
    await book(ids.room!, '10:00', '11:00');
    const r = await c.req('POST', '/rooms', { clientKey: k(), spaceId: ids.room, start: at('10:30'), end: at('11:30'), memberId: ids.binh });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('ROOM_TAKEN');
    await book(ids.room!, '11:00', '12:00', { memberId: ids.binh });
    await book(ids.room2!, '10:30', '11:30', { memberId: ids.binh });
  });

  it('BR-B04 trừ phút phòng họp trong gói rồi tính phí vượt thành khoản chưa thu', async () => {
    const s = await sell(ids.an!, ids.month!);
    const b1 = await book(ids.room!, '10:00', '11:30');
    expect(b1).toMatchObject({ includedMinutes: 90, overageMinutes: 0, fee: 0, subId: s.id });
    const b2 = await book(ids.room!, '14:00', '15:00');
    expect(b2).toMatchObject({ includedMinutes: 30, overageMinutes: 30, fee: 75_000 });
    expect((await openCharges(ids.an!)).find((x) => x.kind === 'meeting')!.amount).toBe(75_000);
    // khách không gói (công ty) trả đủ
    const b3 = await book(ids.room2!, '10:00', '11:00', { memberId: null, companyId: ids.co });
    expect(b3.fee).toBe(200_000);
  });

  it('BR-B05 hủy sớm hoàn phút và bỏ phí; hủy muộn giữ 50% phí, phút không hoàn', async () => {
    const s = await sell(ids.an!, ids.month!);
    const b1 = await book(ids.room!, '10:00', '11:00', {}, '2026-12-18');
    await c.ok('POST', `/rooms/${b1.id}/cancel`, { kind: 'customer', reason: 'Đổi kế hoạch' });
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'meeting_minutes')).toMatchObject({ used: 0 });
    const b2 = await book(ids.room!, '10:00', '13:00'); // 120 phút gói + 60 vượt = 150k
    expect(b2.fee).toBe(150_000);
    const x = await c.ok<RoomBookingDto>('POST', `/rooms/${b2.id}/cancel`, { kind: 'customer', reason: 'Khách bận' });
    expect(x).toMatchObject({ status: 'cancelled', cancelRule: 'late', fee: 75_000 });
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'meeting_minutes')).toMatchObject({ used: 120 });
    const ch = (await openCharges(ids.an!)).find((q) => q.kind === 'cancel_fee')!;
    expect(ch.amount).toBe(75_000);
  });

  it('BR-B06 BR-B07 đổi lịch sát giờ cần quyền; gia hạn khi đang họp nếu khung sau trống', async () => {
    const b = await book(ids.room!, '10:00', '11:00', { memberId: ids.binh });
    const reception = await addUser('reception', 'letan');
    const late = await reception.req('POST', `/rooms/${b.id}/reschedule`, { spaceId: ids.room, start: at('10:30'), end: at('11:30'), reason: 'Khách xin lùi' });
    expect(late.json().code).toBe('TOO_LATE');
    await c.ok('POST', `/rooms/${b.id}/reschedule`, { spaceId: ids.room, start: at('10:30'), end: at('11:30'), reason: 'Khách xin lùi' });
    await book(ids.room!, '12:00', '13:00');
    clock.now = at('10:35');
    await c.ok('POST', `/rooms/${b.id}/checkin`);
    const ext = await c.ok<RoomBookingDto>('POST', `/rooms/${b.id}/reschedule`, { spaceId: ids.room, start: at('10:30'), end: at('12:00'), reason: 'Họp thêm' });
    expect(ext.fee).toBe(225_000);
    const over = await c.req('POST', `/rooms/${b.id}/reschedule`, { spaceId: ids.room, start: at('10:30'), end: at('12:30'), reason: 'Họp thêm nữa' });
    expect(over.json().code).toBe('ROOM_TAKEN');
  });

  it('BR-B08 không đến chỉ đánh dấu sau giờ bắt đầu + N phút', async () => {
    const b = await book(ids.room!, '10:00', '11:00', { memberId: ids.binh });
    clock.now = at('10:05');
    expect((await c.req('POST', `/rooms/${b.id}/no-show`, {})).json().code).toBe('TOO_EARLY');
    clock.now = at('10:20');
    const x = await c.ok<RoomBookingDto>('POST', `/rooms/${b.id}/no-show`, {});
    expect(x).toMatchObject({ status: 'no_show', fee: 75_000 });
  });

  it('BR-B09 khóa bảo trì: báo lượt trùng, chặn đặt trong khoảng khóa', async () => {
    const b = await book(ids.room!, '14:00', '15:00');
    const r = await c.req('POST', '/blocks', { spaceId: ids.room, start: at('13:00'), end: at('17:00'), reason: 'Sửa máy chiếu' });
    expect(r.json().code).toBe('BOOKED');
    await c.ok('POST', `/rooms/${b.id}/cancel`, { kind: 'venue', reason: 'Bảo trì phòng' });
    await c.ok('POST', '/blocks', { spaceId: ids.room, start: at('13:00'), end: at('17:00'), reason: 'Sửa máy chiếu' });
    expect((await c.req('POST', '/rooms', { clientKey: k(), spaceId: ids.room, start: at('15:00'), end: at('16:00'), memberId: ids.binh })).json().code).toBe('ROOM_TAKEN');
  });
});

describe('hợp đồng văn phòng', () => {
  const contract = (extra: Record<string, unknown> = {}) =>
    c.ok<ContractDto>('POST', '/contracts', { clientKey: k(), companyId: ids.co, spaceId: ids.office, startDay: '2026-12-15', endDay: '2027-06-14', monthlyRent: 31_000_000, deposit: 62_000_000, seats: 4, ...extra });

  it('BR-H01 văn phòng không có hai hợp đồng trùng ngày', async () => {
    await contract();
    const r = await c.req('POST', '/contracts', { clientKey: k(), companyId: ids.co, spaceId: ids.office, startDay: '2027-06-01', endDay: '2027-12-31', monthlyRent: 1 });
    expect(r.json().code).toBe('OFFICE_TAKEN');
    await contract({ startDay: '2027-06-15', endDay: '2027-12-31' });
  });

  it('BR-H02 BR-H03 cọc; hóa đơn tháng tính theo ngày, gộp phát sinh công ty, chạy lại không trùng', async () => {
    const ct = await contract();
    await c.ok('POST', `/contracts/${ct.id}/deposit`, { clientKey: k(), method: 'transfer', amount: 62_000_000 });
    await c.ok('POST', '/charges', { clientKey: k(), accountType: 'company', accountId: ids.co, memberId: ids.cuong, kind: 'drink', name: 'Cà phê', qty: 2, unitPrice: 25_000 });
    const g = await c.ok<{ created: { invoiceCode: string; total: number }[]; skipped: unknown[] }>('POST', '/contracts/generate', { period: '2026-12' });
    expect(g.created).toHaveLength(1);
    expect(g.created[0]!.total).toBe(17_000_000 + 50_000);
    const g2 = await c.ok<{ created: unknown[]; skipped: { reason: string }[] }>('POST', '/contracts/generate', { period: '2026-12' });
    expect(g2.created).toHaveLength(0);
    expect(g2.skipped[0]!.reason).toMatch(/Đã có hóa đơn/);
    const g3 = await c.ok<{ created: { total: number }[] }>('POST', '/contracts/generate', { period: '2027-01' });
    expect(g3.created[0]!.total).toBe(31_000_000);
    // Thu hóa đơn tháng không làm đổi cọc, sổ cọc chỉ có dòng cọc
    const inv = await c.ok<{ id: string }[]>('GET', '/invoices?kind=monthly');
    await c.ok('POST', `/invoices/${inv[0]!.id}/pay`, { clientKey: k(), method: 'transfer', amount: 1_000_000 });
    const after = await c.ok<ContractDto & { ledger: { kind: string }[] }>('GET', `/contracts/${ct.id}`);
    expect(after.depositHeld).toBe(62_000_000);
    expect(after.ledger.map((l) => l.kind)).toEqual(['deposit_in']);
  });

  it('BR-H05 thanh lý: giảm tiền thuê vượt ngày kết thúc, bồi thường, cấn trừ cọc, hoàn dư', async () => {
    const ct = await contract();
    await c.ok('POST', `/contracts/${ct.id}/deposit`, { clientKey: k(), method: 'cash', amount: 62_000_000 });
    await c.ok('POST', '/contracts/generate', { period: '2026-12' });
    await c.ok('POST', '/contracts/generate', { period: '2027-01' });
    clock.now = at('09:00', '2027-01-10');
    const body = { clientKey: k(), endDay: '2027-01-10', damages: 2_000_000, reason: 'Trả văn phòng sớm', method: 'cash' };
    const pre = await c.ok<SettlementDto>('POST', `/contracts/${ct.id}/terminate`, { ...body, preview: true });
    // tháng 1 còn 10/31 ngày = 10.000.000; tổng nợ 17tr + 10tr + 2tr = 29tr; cọc 62tr → hoàn 33tr
    expect(pre).toMatchObject({ debt: 29_000_000, applied: 29_000_000, refund: 33_000_000, stillOwed: 0 });
    expect((await c.ok<ContractDto>('GET', `/contracts/${ct.id}`)).phase).toBe('active');
    const done = await c.ok<SettlementDto>('POST', `/contracts/${ct.id}/terminate`, body);
    expect(done.refund).toBe(33_000_000);
    const after = await c.ok<ContractDto>('GET', `/contracts/${ct.id}`);
    expect(after).toMatchObject({ phase: 'terminated', depositHeld: 0, debt: 0 });
  });
});

describe('dịch vụ, hóa đơn, ca', () => {
  it('BR-D01 in ấn trừ trang trong gói trước, phần vượt tính tiền', async () => {
    const s = await sell(ids.an!, ids.month!);
    const ch = await c.ok<ChargeDto>('POST', '/charges', { clientKey: k(), accountType: 'member', accountId: ids.an, kind: 'print', name: 'In A4', qty: 70, unitPrice: 1000 });
    expect(ch).toMatchObject({ planQty: 50, amount: 20_000 });
    expect(bal(await c.ok<SubDto>('GET', `/subs/${s.id}`), 'print')).toMatchObject({ used: 50, left: 0 });
  });

  it('BR-D02 BR-M01 hủy khoản chưa lập hóa đơn; khoản đã lập không hủy được', async () => {
    const a = await c.ok<ChargeDto>('POST', '/charges', { clientKey: k(), accountType: 'member', accountId: ids.binh, kind: 'drink', name: 'Trà', qty: 1, unitPrice: 30_000 });
    const b = await c.ok<ChargeDto>('POST', '/charges', { clientKey: k(), accountType: 'member', accountId: ids.binh, kind: 'mail', name: 'Nhận thư', qty: 1, unitPrice: 0 });
    await c.ok('POST', `/charges/${b.id}/void`, { reason: 'Ghi nhầm' });
    const inv = await c.ok<InvoiceDto>('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id], pay: { method: 'cash', amount: 30_000 } });
    expect(inv.status).toBe('paid');
    expect((await c.req('POST', `/charges/${a.id}/void`, { reason: 'Đổi ý' })).json().code).toBe('CHARGE_BILLED');
    expect((await c.req('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id] })).json().code).toBe('CHARGE_BILLED');
  });

  it('BR-M02 BR-M03 thu từng phần, không thu quá; giảm giá cần quyền và lý do', async () => {
    const a = await c.ok<ChargeDto>('POST', '/charges', { clientKey: k(), accountType: 'member', accountId: ids.binh, kind: 'other', name: 'Tủ khóa', qty: 5, unitPrice: 20_000 });
    const reception = await addUser('reception', 'letan');
    await reception.ok('POST', '/shifts', { openingCash: 0 });
    expect((await reception.req('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id], discount: 10_000, discountReason: 'Khách quen' })).statusCode).toBe(403);
    expect((await c.req('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id], discount: 10_000 })).statusCode).toBe(422);
    const inv = await c.ok<InvoiceDto>('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id], discount: 10_000, discountReason: 'Khách quen' });
    expect(inv.total).toBe(90_000);
    await reception.ok('POST', `/invoices/${inv.id}/pay`, { clientKey: k(), method: 'cash', amount: 40_000 });
    expect((await reception.req('POST', `/invoices/${inv.id}/pay`, { clientKey: k(), method: 'cash', amount: 60_000 })).statusCode).toBe(422);
    const debts = await c.ok<DebtRowDto[]>('GET', '/debts');
    expect(debts.find((d) => d.accountId === ids.binh)!.debt).toBe(50_000);
  });

  it('BR-M04 điều chỉnh hóa đơn bằng chứng từ; hủy hóa đơn chưa thu trả khoản về chưa lập', async () => {
    const a = await c.ok<ChargeDto>('POST', '/charges', { clientKey: k(), accountType: 'member', accountId: ids.binh, kind: 'drink', name: 'Nước', qty: 4, unitPrice: 25_000 });
    const inv = await c.ok<InvoiceDto>('POST', '/invoices', { clientKey: k(), accountType: 'member', accountId: ids.binh, chargeIds: [a.id] });
    const adj = await c.ok<InvoiceDto>('POST', `/invoices/${inv.id}/adjust`, { clientKey: k(), amount: -25_000, reason: 'Một ly đổ, không tính' });
    expect(adj.total).toBe(75_000);
    expect(adj.adjustments).toHaveLength(1);
    const v = await c.ok<InvoiceDto>('POST', `/invoices/${inv.id}/void`, { reason: 'Lập nhầm khách' });
    expect(v.status).toBe('void');
    expect((await openCharges(ids.binh!)).map((x) => x.id)).toEqual([a.id]);
  });

  it('BR-M05 hoàn tiền không vượt số đã thu, cần quyền hoàn', async () => {
    const s = await sell(ids.an!, ids.month!, { pay: { method: 'cash', amount: 300_000 } });
    expect((await c.req('POST', `/invoices/${s.invoiceId}/refund`, { clientKey: k(), method: 'cash', amount: 400_000, reason: 'Thu dư' })).statusCode).toBe(422);
    const inv = await c.ok<InvoiceDto>('POST', `/invoices/${s.invoiceId}/refund`, { clientKey: k(), method: 'cash', amount: 100_000, reason: 'Thu dư' });
    expect(inv.paid).toBe(200_000);
  });

  it('BR-C01 BR-C02 thu tiền phải mở ca; đóng ca so tiền mặt phải có', async () => {
    const reception = await addUser('reception', 'letan');
    const r = await reception.req('POST', '/subs', { clientKey: k(), memberId: ids.binh, planId: ids.ten, startDay: D, pay: { method: 'cash', amount: 1_000_000 } });
    expect(r.json().code).toBe('NO_SHIFT');
    const sh = await reception.ok<ShiftDto>('POST', '/shifts', { openingCash: 500_000 });
    await reception.ok('POST', '/subs', { clientKey: k(), memberId: ids.binh, planId: ids.ten, startDay: D, pay: { method: 'cash', amount: 1_000_000 } });
    const closed = await reception.ok<ShiftDto>('POST', `/shifts/${sh.id}/close`, { countedCash: 1_490_000 });
    expect(closed).toMatchObject({ expectedCash: 1_500_000, diff: -10_000 });
  });

  it('BR-K01 nhật ký ghi người / thời điểm / lý do khi hủy, giảm giá, điều chỉnh', async () => {
    const b = await book(ids.room!, '14:00', '15:00');
    await c.ok('POST', `/rooms/${b.id}/cancel`, { kind: 'customer', reason: 'Khách đổi ý' });
    const log = await c.ok<{ action: string; meta: { reason?: string } }[]>('GET', '/audit?action=room.cancel');
    expect(log[0]!.meta.reason).toBe('Khách đổi ý');
  });
});

describe('báo cáo', () => {
  it('BR-R01..R04 doanh thu theo loại / không gian, công suất, tỷ lệ gia hạn, đối soát sử dụng', async () => {
    const s = await sell(ids.an!, ids.month!, { pay: { method: 'cash', amount: 2_000_000 } });
    await book(ids.room!, '10:00', '13:00');
    const v = await checkin(ids.binh!, null);
    await c.ok('POST', `/visits/${v.id}/checkout`);
    await c.ok('POST', `/subs/${s.id}/renew`, { clientKey: k() });
    const r = await c.ok<ReportDto>('GET', `/reports?from=${D}&to=2027-01-31`);
    expect(r.byKind.find((x) => x.kind === 'plan')!.amount).toBe(4_000_000);
    expect(r.collected.cash).toBe(2_000_000);
    expect(r.desk.visits).toBe(1);
    expect(r.rooms.find((x) => x.spaceId === ids.room)!.bookedMinutes).toBe(180);
    expect(r.renewal).toMatchObject({ ended: 1, renewed: 1, pct: 100 });
    expect(r.usage.find((u) => u.kind === 'meeting_minutes')!.used).toBe(120);
    const x = await c.req('GET', `/reports/export?from=${D}&to=${D}`);
    expect(x.statusCode).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheet/);
  });

  it('dữ liệu mẫu tạo được một lần', async () => {
    const fresh = await makeApp({ clock });
    const o = await setupOwner(fresh.app);
    const r = await o.ok<{ spaces: number; members: number }>('POST', '/demo/seed');
    expect(r.spaces).toBeGreaterThan(10);
    expect((await o.req('POST', '/demo/seed')).json().code).toBe('HAS_DATA');
    await fresh.app.close();
  });
});
