// SPDX-License-Identifier: GPL-3.0-or-later
// Phòng họp đặt theo giờ: lịch theo ngày, chống trùng (lượt đặt + bảo trì), trừ phút trong gói rồi tính
// phí vượt, đổi lịch / gia hạn, nhận phòng, xong, hủy & không đến theo chính sách, khóa bảo trì.
// Quy tắc BR-B.. ở docs/02-dac-ta.md. Kiểm tra trùng (assertRoomFree) luôn chạy TRONG ctx.db.tx.
import type { z } from 'zod';
import {
  cancelOutcome,
  isRoomActive,
  localDayStart,
  meetingCharge,
  MINUTE,
  nextDay,
  overlaps,
  validateWindow,
  type BlockDto,
  type BlockInput,
  type CalendarDto,
  type CoworkPolicy,
  type RoomBookingDto,
  type RoomBookingInput,
  type RoomCancelInput,
  type RoomQuery,
  type RoomQuoteDto,
  type RoomQuoteQuery,
  type RoomRescheduleInput,
} from '@coworking/shared';
import { roleCan } from '@coworking/shared';
import ExcelJS from 'exceljs';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { AppError, badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { dayRange, getPolicy, like, newCode, shopTz, today } from './common.ts';
import { getShop } from './shop.ts';
import { loadSpace } from './catalog.ts';
import { addCharge, rechargeRow, voidChargeRow } from './billing.ts';
import { leftOf, loadSub, restoreRef, subWithBalance, useQuota } from './subs.ts';

const SQL = `SELECT b.*, s.name AS space_name, m.name AS member_name, c.name AS company_name, su.code AS sub_code, u.full_name AS user_name
  FROM room_bookings b JOIN spaces s ON s.id = b.space_id LEFT JOIN members m ON m.id = b.member_id LEFT JOIN companies c ON c.id = b.company_id
  LEFT JOIN subscriptions su ON su.id = b.sub_id LEFT JOIN users u ON u.id = b.created_by`;

function dto(r: Row): RoomBookingDto {
  return {
    id: r.id,
    code: r.code,
    spaceId: r.space_id,
    spaceName: r.space_name,
    memberId: r.member_id,
    memberName: r.member_name ?? '',
    companyId: r.company_id,
    companyName: r.company_name ?? '',
    customerName: r.customer_name,
    phone: r.phone,
    attendees: r.attendees,
    start: r.start_at,
    end: r.end_at,
    status: r.status,
    subId: r.sub_id,
    subCode: r.sub_code ?? '',
    includedMinutes: r.included_minutes,
    overageMinutes: r.overage_minutes,
    priceHour: r.price_hour,
    fee: r.fee,
    chargeId: r.charge_id,
    cancelRule: r.cancel_rule,
    cancelReason: r.cancel_reason,
    checkedInAt: r.checked_in_at,
    note: r.note,
    createdAt: r.created_at,
    userName: r.user_name ?? '',
  };
}

function load(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM room_bookings WHERE id = ?', id);
  if (!r) throw notFound('Lượt đặt phòng');
  return r;
}

export function getRoomBooking(ctx: AppContext, actor: Actor, id: string): RoomBookingDto {
  requirePerm(actor, 'room.view');
  const r = ctx.db.get<Row>(`${SQL} WHERE b.id = ?`, id);
  if (!r) throw notFound('Lượt đặt phòng');
  return dto(r);
}

/** Lượt đặt / khoảng bảo trì trùng giờ trong phòng (BR-B02). */
function conflictsOf(ctx: AppContext, spaceId: string, start: number, end: number, excludeId: string): string {
  for (const b of ctx.db.all<Row>("SELECT * FROM room_bookings WHERE space_id = ? AND status IN ('confirmed','checked_in') AND start_at < ? AND end_at > ? AND id <> ?", spaceId, end, start, excludeId)) {
    if (isRoomActive(b.status) && overlaps(start, end, b.start_at, b.end_at)) return `Trùng lượt đặt ${b.code} (${b.customer_name})`;
  }
  const bl = ctx.db.get<Row>('SELECT reason FROM space_blocks WHERE space_id = ? AND removed = 0 AND start_at < ? AND end_at > ?', spaceId, end, start);
  if (bl) return `Phòng đang khóa bảo trì: ${bl.reason}`;
  return '';
}

function assertRoomFree(ctx: AppContext, spaceId: string, start: number, end: number, excludeId = ''): void {
  if (!ctx.db.inTransaction) throw new Error('assertRoomFree phải chạy trong transaction');
  const c = conflictsOf(ctx, spaceId, start, end, excludeId);
  if (c) throw conflict('ROOM_TAKEN', c);
}

function loadRoom(ctx: AppContext, spaceId: string): Row {
  const s = loadSpace(ctx, spaceId);
  if (s.kind !== 'meeting_room') throw badRequest('Không gian này không phải phòng họp');
  if (!s.active) throw badRequest('Phòng họp đang ngừng dùng');
  return s;
}

function checkWindow(ctx: AppContext, policy: CoworkPolicy, start: number, end: number): void {
  const err = validateWindow(start, end, policy, shopTz(ctx));
  if (err) throw badRequest(err);
}

/** Báo giá trước khi đặt: phút trừ gói, phí vượt, trùng lịch (không ghi gì). */
export function quote(ctx: AppContext, actor: Actor, q: z.infer<typeof RoomQuoteQuery>): RoomQuoteDto {
  requirePerm(actor, 'room.view');
  const room = loadSpace(ctx, q.spaceId);
  const minutes = Math.max(0, Math.round((q.end - q.start) / MINUTE));
  let left: number | null = null;
  let subCode = '';
  if (q.memberId) {
    const ex = q.excludeId ? ctx.db.get<Row>('SELECT sub_id, included_minutes FROM room_bookings WHERE id = ?', q.excludeId) : null;
    const s = ex?.sub_id ? loadSub(ctx, ex.sub_id) : subWithBalance(ctx, q.memberId, 'meeting_minutes');
    if (s) {
      left = (leftOf(ctx, s, 'meeting_minutes') ?? 0) + (ex && ex.sub_id === s.id ? (ex.included_minutes as number) : 0);
      subCode = s.code;
    }
  }
  const mc = meetingCharge(minutes, left, room.price_hour);
  return {
    minutes,
    priceHour: room.price_hour,
    included: mc.included,
    overage: mc.overage,
    fee: mc.fee,
    left,
    subCode,
    conflict: conflictsOf(ctx, q.spaceId, q.start, q.end, q.excludeId),
    error: validateWindow(q.start, q.end, getPolicy(ctx), shopTz(ctx)),
  };
}

/** Trừ phút gói + phí vượt cho một lượt đặt (đã chèn), ghi vào lượt đặt và khoản phí (BR-B04). */
function applyCharge(ctx: AppContext, actor: Actor, b: Row, useSub: boolean): void {
  const room = loadSpace(ctx, b.space_id);
  const minutes = Math.round((b.end_at - b.start_at) / MINUTE);
  const sub = useSub && b.member_id ? (b.sub_id ? loadSub(ctx, b.sub_id) : subWithBalance(ctx, b.member_id, 'meeting_minutes')) : null;
  const mc = meetingCharge(minutes, sub ? leftOf(ctx, sub, 'meeting_minutes') : null, room.price_hour);
  if (sub && mc.included > 0) useQuota(ctx, actor, sub.id, 'meeting_minutes', mc.included, 'room', b.id);
  let chargeId: string | null = null;
  if (mc.fee > 0) {
    const accountType = b.member_id ? 'member' : 'company';
    const accountId = b.member_id ?? b.company_id;
    chargeId = addCharge(ctx, actor, {
      accountType,
      accountId,
      memberId: b.member_id,
      kind: 'meeting',
      name: `Phòng họp ${room.name}`,
      detail: `${b.code} · ${mc.overage} phút${mc.included ? ` (trừ gói ${mc.included} phút)` : ''} × ${room.price_hour}/giờ`,
      qty: 1,
      unitPrice: mc.fee,
      amount: mc.fee,
      spaceId: room.id,
      refType: 'room',
      refId: b.id,
    });
  }
  ctx.db.run('UPDATE room_bookings SET sub_id = ?, included_minutes = ?, overage_minutes = ?, price_hour = ?, fee = ?, charge_id = ?, updated_at = ? WHERE id = ?', sub && mc.included > 0 ? sub.id : null, mc.included, mc.overage, room.price_hour, mc.fee, chargeId, ctx.now(), b.id);
}

/** Bỏ phần trừ gói + phí của lượt đặt (trước khi tính lại). Phí đã lập hóa đơn → chứng từ điều chỉnh. */
function releaseCharge(ctx: AppContext, actor: Actor, b: Row, note: string): void {
  restoreRef(ctx, actor, 'room', b.id, note, 'meeting_minutes');
  if (b.charge_id) {
    const c = ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', b.charge_id);
    if (c && !c.voided) {
      if (c.invoice_id) rechargeRow(ctx, actor, c.id, 0, note);
      else voidChargeRow(ctx, actor, c.id, note);
    }
  }
}

/** Đặt phòng họp (BR-B01..B04). clientKey chống gửi trùng. */
export function createRoomBooking(ctx: AppContext, actor: Actor, i: z.infer<typeof RoomBookingInput>): RoomBookingDto {
  requirePerm(actor, 'room.book');
  const policy = getPolicy(ctx);
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM room_bookings WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const room = loadRoom(ctx, i.spaceId);
    checkWindow(ctx, policy, i.start, i.end);
    if (i.end <= ctx.now()) throw badRequest('Không đặt được khung giờ đã qua');
    if (i.attendees > room.capacity) throw badRequest(`Phòng ${room.name} tối đa ${room.capacity} người`);
    let member: Row | undefined;
    if (i.memberId) {
      member = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', i.memberId);
      if (!member) throw notFound('Hội viên');
    }
    const companyId = i.companyId ?? null;
    if (!member && !companyId) throw badRequest('Chọn hội viên hoặc công ty đặt phòng');
    if (companyId && !ctx.db.get('SELECT 1 FROM companies WHERE id = ?', companyId)) throw notFound('Công ty');
    assertRoomFree(ctx, room.id, i.start, i.end);
    id = uuidv7();
    const code = newCode(ctx, 'PH');
    const now = ctx.now();
    const name = i.customerName.trim() || member?.name || (ctx.db.get<Row>('SELECT name FROM companies WHERE id = ?', companyId)?.name as string) || '';
    ctx.db.run(
      `INSERT INTO room_bookings(id, code, client_key, space_id, member_id, company_id, customer_name, phone, attendees, start_at, end_at, status, policy_json, note, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, code, i.clientKey, room.id, member?.id ?? null, member ? null : companyId, name, i.phone || member?.phone || '', i.attendees, i.start, i.end, 'confirmed', JSON.stringify(policy), i.note, actor.userId, now, now,
    );
    applyCharge(ctx, actor, load(ctx, id), i.useSubscription);
    ctx.audit(actor, 'room.book', 'room_booking', id, { code, room: room.name, start: i.start, end: i.end, customer: name });
  });
  ctx.notify('rooms', 'subs', 'money');
  return getRoomBooking(ctx, actor, id);
}

/** Đổi lịch / đổi phòng / gia hạn (BR-B06, BR-B07): tính lại trừ gói và phí. */
export function reschedule(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof RoomRescheduleInput>): RoomBookingDto {
  requirePerm(actor, 'room.book');
  ctx.db.tx(() => {
    const b = load(ctx, id);
    if (!isRoomActive(b.status)) throw conflict('ROOM_CLOSED', 'Lượt đặt đã kết thúc hoặc đã hủy');
    const policy = JSON.parse(b.policy_json) as CoworkPolicy;
    const room = loadRoom(ctx, i.spaceId);
    if (b.status === 'checked_in') {
      // Đang họp: chỉ gia hạn giờ kết thúc, giữ phòng và giờ bắt đầu
      if (i.spaceId !== b.space_id || i.start !== b.start_at) throw badRequest('Đang họp chỉ gia hạn giờ kết thúc');
      if (i.end <= b.end_at) throw badRequest('Giờ kết thúc mới phải sau giờ kết thúc cũ');
    } else {
      checkWindow(ctx, policy, i.start, i.end);
      if (b.start_at - ctx.now() < policy.rescheduleHours * 3_600_000 && !roleCan(actor.role, 'room.override'))
        throw conflict('TOO_LATE', `Chỉ đổi lịch trước giờ họp ${policy.rescheduleHours} giờ; cần quản lý duyệt`);
      if (i.end <= ctx.now()) throw badRequest('Không đặt được khung giờ đã qua');
    }
    if (b.attendees > room.capacity) throw badRequest(`Phòng ${room.name} tối đa ${room.capacity} người`);
    assertRoomFree(ctx, room.id, i.start, i.end, id);
    releaseCharge(ctx, actor, b, `Đổi lịch ${b.code}`);
    ctx.db.run('UPDATE room_bookings SET space_id = ?, start_at = ?, end_at = ?, charge_id = NULL, updated_at = ? WHERE id = ?', room.id, i.start, i.end, ctx.now(), id);
    applyCharge(ctx, actor, load(ctx, id), true);
    ctx.audit(actor, 'room.reschedule', 'room_booking', id, { code: b.code, before: { space: b.space_id, start: b.start_at, end: b.end_at }, after: { space: room.id, start: i.start, end: i.end }, reason: i.reason });
  });
  ctx.notify('rooms', 'subs', 'money');
  return getRoomBooking(ctx, actor, id);
}

export function checkInRoom(ctx: AppContext, actor: Actor, id: string): RoomBookingDto {
  requirePerm(actor, 'room.book');
  ctx.db.tx(() => {
    const b = load(ctx, id);
    if (b.status === 'checked_in') return;
    if (b.status !== 'confirmed') throw conflict('ROOM_CLOSED', 'Lượt đặt đã kết thúc hoặc đã hủy');
    if (ctx.now() >= b.end_at) throw conflict('ROOM_PAST', 'Đã qua giờ kết thúc');
    ctx.db.run("UPDATE room_bookings SET status = 'checked_in', checked_in_at = ?, updated_at = ? WHERE id = ?", ctx.now(), ctx.now(), id);
    ctx.audit(actor, 'room.checkin', 'room_booking', id, { code: b.code });
  });
  ctx.notify('rooms');
  return getRoomBooking(ctx, actor, id);
}

export function completeRoom(ctx: AppContext, actor: Actor, id: string): RoomBookingDto {
  requirePerm(actor, 'room.book');
  ctx.db.tx(() => {
    const b = load(ctx, id);
    if (b.status === 'completed') return;
    if (!isRoomActive(b.status)) throw conflict('ROOM_CLOSED', 'Lượt đặt đã kết thúc hoặc đã hủy');
    ctx.db.run("UPDATE room_bookings SET status = 'completed', updated_at = ? WHERE id = ?", ctx.now(), id);
    ctx.audit(actor, 'room.complete', 'room_booking', id, { code: b.code });
  });
  ctx.notify('rooms');
  return getRoomBooking(ctx, actor, id);
}

/** Hủy / không đến theo chính sách đã chốt lúc đặt (BR-B05, BR-B08). */
function closeBooking(ctx: AppContext, actor: Actor, id: string, kind: 'customer' | 'venue' | 'no_show', reason: string): void {
  const b = load(ctx, id);
  if (b.status === 'cancelled' || b.status === 'no_show') return;
  if (b.status !== 'confirmed') throw conflict('ROOM_CLOSED', kind === 'no_show' ? 'Chỉ đánh dấu không đến khi chưa nhận phòng' : 'Lượt đặt đang họp hoặc đã xong, không hủy được');
  const policy = JSON.parse(b.policy_json) as CoworkPolicy;
  const now = ctx.now();
  if (kind === 'no_show' && now < b.start_at + policy.noShowAfterMinutes * MINUTE) throw conflict('TOO_EARLY', `Chỉ đánh dấu không đến sau giờ bắt đầu ${policy.noShowAfterMinutes} phút`);
  const out = cancelOutcome(policy, b.start_at, b.fee, now, kind);
  if (out.restoreMinutes) restoreRef(ctx, actor, 'room', b.id, `Hủy ${b.code}`, 'meeting_minutes');
  if (b.charge_id) {
    if (out.keepFee > 0) rechargeRow(ctx, actor, b.charge_id, out.keepFee, `Phí hủy ${b.code}`, 'cancel_fee', `Phí hủy phòng họp ${b.code}`);
    else {
      const c = ctx.db.get<Row>('SELECT invoice_id FROM charges WHERE id = ?', b.charge_id);
      if (c?.invoice_id) rechargeRow(ctx, actor, b.charge_id, 0, `Hủy ${b.code}`);
      else voidChargeRow(ctx, actor, b.charge_id, `Hủy ${b.code}: ${reason}`);
    }
  }
  ctx.db.run('UPDATE room_bookings SET status = ?, cancel_rule = ?, cancel_reason = ?, fee = ?, updated_at = ? WHERE id = ?', kind === 'no_show' ? 'no_show' : 'cancelled', out.rule, reason, out.keepFee, now, id);
  ctx.audit(actor, kind === 'no_show' ? 'room.no_show' : 'room.cancel', 'room_booking', id, { code: b.code, rule: out.rule, keepFee: out.keepFee, restoreMinutes: out.restoreMinutes, reason });
}

export function cancelRoom(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof RoomCancelInput>): RoomBookingDto {
  requirePerm(actor, 'room.cancel');
  ctx.db.tx(() => closeBooking(ctx, actor, id, i.kind, i.reason));
  ctx.notify('rooms', 'subs', 'money');
  return getRoomBooking(ctx, actor, id);
}

export function noShowRoom(ctx: AppContext, actor: Actor, id: string, reason: string): RoomBookingDto {
  requirePerm(actor, 'room.cancel');
  ctx.db.tx(() => closeBooking(ctx, actor, id, 'no_show', reason || 'Không đến'));
  ctx.notify('rooms', 'subs', 'money');
  return getRoomBooking(ctx, actor, id);
}

// ---------- lịch, danh sách, bảo trì

export function calendar(ctx: AppContext, actor: Actor, day: string): CalendarDto {
  requirePerm(actor, 'room.view');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today(ctx);
  const tz = shopTz(ctx);
  const s = localDayStart(d, tz);
  const e = localDayStart(nextDay(d), tz);
  const shop = getShop(ctx);
  return {
    day: d,
    rooms: ctx.db.all<Row>("SELECT * FROM spaces WHERE kind = 'meeting_room' AND active = 1 ORDER BY sort, code").map((r) => ({ id: r.id, code: r.code, name: r.name, capacity: r.capacity, priceHour: r.price_hour, amenities: r.amenities })),
    items: ctx.db.all<Row>(`${SQL} WHERE b.start_at < ? AND b.end_at > ? AND b.status <> 'cancelled' ORDER BY b.start_at`, e, s).map(dto),
    blocks: listBlocksIn(ctx, s, e),
    openMin: shop.openMin,
    closeMin: shop.closeMin,
    slotMinutes: getPolicy(ctx).slotMinutes,
    serverNow: ctx.now(),
  };
}

function listBlocksIn(ctx: AppContext, s: number, e: number): BlockDto[] {
  return ctx.db
    .all<Row>('SELECT b.*, s.name AS space_name FROM space_blocks b JOIN spaces s ON s.id = b.space_id WHERE b.removed = 0 AND b.start_at < ? AND b.end_at > ? ORDER BY b.start_at', e, s)
    .map((r) => ({ id: r.id, spaceId: r.space_id, spaceName: r.space_name, start: r.start_at, end: r.end_at, reason: r.reason }));
}

export function listBlocks(ctx: AppContext, actor: Actor): BlockDto[] {
  requirePerm(actor, 'room.view');
  const now = ctx.now();
  return listBlocksIn(ctx, now - 86_400_000, now + 365 * 86_400_000);
}

export function listRoomBookings(ctx: AppContext, actor: Actor, q: z.infer<typeof RoomQuery>): RoomBookingDto[] {
  requirePerm(actor, 'room.view');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.from || q.to) {
    const [s, e] = dayRange(ctx, q.from || q.to, q.to || q.from);
    where.push('b.start_at >= ? AND b.start_at < ?');
    params.push(s, e);
  }
  if (q.status) {
    where.push('b.status = ?');
    params.push(q.status);
  }
  if (q.q) {
    where.push('(b.code LIKE ? OR b.customer_name LIKE ? OR b.phone LIKE ?)');
    params.push(like(q.q), like(q.q), like(q.q));
  }
  return ctx.db.all<Row>(`${SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.start_at DESC LIMIT 2000`, ...params).map(dto);
}

/** Khóa bảo trì (BR-B09): không chồng lên lượt đặt đang hiệu lực — báo lượt trùng để xử lý trước. */
export function createBlock(ctx: AppContext, actor: Actor, i: z.infer<typeof BlockInput>): BlockDto {
  requirePerm(actor, 'space.maintain');
  if (!(i.end > i.start)) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
  const id = uuidv7();
  ctx.db.tx(() => {
    const sp = loadSpace(ctx, i.spaceId);
    const hits = ctx.db.all<Row>("SELECT code, customer_name FROM room_bookings WHERE space_id = ? AND status IN ('confirmed','checked_in') AND start_at < ? AND end_at > ?", sp.id, i.end, i.start);
    if (hits.length) throw new AppError(409, 'BOOKED', `Có ${hits.length} lượt đặt trùng khoảng bảo trì: ${hits.map((h) => h.code).join(', ')}. Hủy (lý do bảo trì) hoặc đổi lịch trước`);
    if (sp.kind !== 'meeting_room' && ctx.now() >= i.start && ctx.now() < i.end && ctx.db.get("SELECT 1 FROM visits WHERE space_id = ? AND status = 'in'", sp.id))
      throw conflict('IN_USE', `${sp.name} đang có người ngồi`);
    ctx.db.run('INSERT INTO space_blocks(id, space_id, start_at, end_at, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, sp.id, i.start, i.end, i.reason, actor.userId, ctx.now());
    ctx.audit(actor, 'space.block', 'space', sp.id, { start: i.start, end: i.end, reason: i.reason });
  });
  ctx.notify('rooms', 'desk', 'catalog');
  return listBlocksIn(ctx, i.start, i.end).find((b) => b.id === id)!;
}

export function removeBlock(ctx: AppContext, actor: Actor, id: string): { ok: true } {
  requirePerm(actor, 'space.maintain');
  ctx.db.tx(() => {
    const b = ctx.db.get<Row>('SELECT * FROM space_blocks WHERE id = ?', id);
    if (!b) throw notFound('Khoảng bảo trì');
    ctx.db.run('UPDATE space_blocks SET removed = 1 WHERE id = ?', id);
    ctx.audit(actor, 'space.unblock', 'space', b.space_id, { start: b.start_at, end: b.end_at });
  });
  ctx.notify('rooms', 'desk', 'catalog');
  return { ok: true };
}

export async function roomsXlsx(ctx: AppContext, actor: Actor, q: z.infer<typeof RoomQuery>, tr: (s: string) => string): Promise<Buffer> {
  requirePerm(actor, 'report.view');
  const rows = listRoomBookings(ctx, actor, q);
  const tz = shopTz(ctx);
  const fmt = (ms: number) => new Date(ms).toLocaleString('vi-VN', { timeZone: tz });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(tr('Phòng họp'));
  ws.addRow([tr('Mã'), tr('Phòng'), tr('Khách'), tr('Điện thoại'), tr('Bắt đầu'), tr('Kết thúc'), tr('Số người'), tr('Trạng thái'), tr('Phút trừ gói'), tr('Phút vượt'), tr('Phí')]).font = { bold: true };
  for (const r of rows) ws.addRow([r.code, r.spaceName, r.customerName, r.phone, fmt(r.start), fmt(r.end), r.attendees, r.status, r.includedMinutes, r.overageMinutes, r.fee]);
  ws.columns.forEach((c) => (c.width = 16));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
