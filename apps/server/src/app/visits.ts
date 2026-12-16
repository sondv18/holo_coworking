// SPDX-License-Identifier: GPL-3.0-or-later
// Chỗ ngồi: check-in / check-out theo gói hoặc vé ngày, trừ lượt / giờ ngồi, sức chứa khu linh hoạt,
// khách đi cùng, phí vượt giờ, hủy lượt nhầm. Quy tắc BR-V.. ở docs/02-dac-ta.md.
import type { z } from 'zod';
import { deskMinutes, minutesFee, splitQuota, type CheckinInput, type FrontDeskDto, type GuestInput, type VisitDto, type VisitQuery } from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { dayRange, getPolicy, like, newCode, today } from './common.ts';
import { loadSpace, spaceState } from './catalog.ts';
import { addCharge, voidChargeRow } from './billing.ts';
import { leftOf, loadSub, phaseOf, planOf, restoreRef, useQuota } from './subs.ts';

const VISIT_SQL = `SELECT v.*, m.name AS member_name, m.phone AS member_phone, c.name AS company_name, s.code AS sub_code, s.plan_json, sp.name AS space_name, sp.kind AS space_kind
  FROM visits v JOIN members m ON m.id = v.member_id LEFT JOIN companies c ON c.id = m.company_id LEFT JOIN subscriptions s ON s.id = v.sub_id JOIN spaces sp ON sp.id = v.space_id`;

function visitDto(ctx: AppContext, r: Row): VisitDto {
  const fee = ctx.db.get<Row>("SELECT COALESCE(SUM(amount),0) AS n FROM charges WHERE ref_type = 'visit' AND ref_id = ? AND voided = 0", r.id)!.n as number;
  return {
    id: r.id,
    code: r.code,
    memberId: r.member_id,
    memberName: r.member_name,
    memberPhone: r.member_phone,
    companyName: r.company_name ?? '',
    subId: r.sub_id,
    subCode: r.sub_code ?? '',
    planName: r.plan_json ? (JSON.parse(r.plan_json) as { name: string }).name : '',
    spaceId: r.space_id,
    spaceName: r.space_name,
    spaceKind: r.space_kind,
    checkinAt: r.checkin_at,
    checkoutAt: r.checkout_at,
    guests: r.guests,
    guestNames: r.guest_names,
    status: r.status,
    entryUsed: r.entry_used,
    deskMinutes: r.desk_minutes,
    overMinutes: r.over_minutes,
    fee,
    note: r.note,
    voidReason: r.void_reason,
  };
}

export function getVisit(ctx: AppContext, id: string): VisitDto {
  const r = ctx.db.get<Row>(`${VISIT_SQL} WHERE v.id = ?`, id);
  if (!r) throw notFound('Lượt check-in');
  return visitDto(ctx, r);
}

/** Màn lễ tân: các khu chỗ ngồi (đang dùng / sức chứa) và người đang ở. */
export function frontDesk(ctx: AppContext, actor: Actor): FrontDeskDto {
  requirePerm(actor, 'desk.view');
  const now = ctx.now();
  const day = today(ctx);
  const zones = ctx.db
    .all<Row>("SELECT * FROM spaces WHERE active = 1 AND kind IN ('hot_desk','fixed_desk') ORDER BY kind DESC, sort, code")
    .map((s) => ({ id: s.id, code: s.code, name: s.name, kind: s.kind, capacity: s.capacity, ...spaceState(ctx, s, now, day) }));
  const inHouse = ctx.db.all<Row>(`${VISIT_SQL} WHERE v.status = 'in' ORDER BY v.checkin_at`).map((r) => visitDto(ctx, r));
  return { zones, inHouse, serverNow: now };
}

export function listVisits(ctx: AppContext, actor: Actor, q: z.infer<typeof VisitQuery>): VisitDto[] {
  requirePerm(actor, 'desk.view');
  const where: string[] = [];
  const params: (string | number)[] = [];
  const d = today(ctx);
  const [s, e] = dayRange(ctx, q.from || q.to || d, q.to || q.from || d);
  where.push('v.checkin_at >= ? AND v.checkin_at < ?');
  params.push(s, e);
  if (q.status) {
    where.push('v.status = ?');
    params.push(q.status);
  }
  if (q.q) {
    where.push('(m.name LIKE ? OR m.phone LIKE ? OR v.code LIKE ?)');
    params.push(like(q.q), like(q.q), like(q.q));
  }
  return ctx.db.all<Row>(`${VISIT_SQL} WHERE ${where.join(' AND ')} ORDER BY v.checkin_at DESC LIMIT 2000`, ...params).map((r) => visitDto(ctx, r));
}

/** Khách đi cùng (BR-V05): trừ lượt khách trong gói, hết thì thu phí khách theo chính sách. */
function addGuestsRow(ctx: AppContext, actor: Actor, visit: Row, member: Row, sub: Row | null, guests: number, names: string): void {
  if (guests <= 0) return;
  const left = sub ? leftOf(ctx, sub, 'guest') : null;
  const { fromPlan, over } = splitQuota(guests, left);
  if (sub && fromPlan > 0) useQuota(ctx, actor, sub.id, 'guest', fromPlan, 'visit', visit.id, names);
  const fee = getPolicy(ctx).guestFee;
  if (over > 0 && fee > 0)
    addCharge(ctx, actor, { accountType: 'member', accountId: member.id, memberId: member.id, kind: 'guest', name: 'Khách đi cùng', detail: `${visit.code}${names ? ' · ' + names : ''}`, qty: over, unitPrice: fee, amount: over * fee, spaceId: visit.space_id, refType: 'visit', refId: visit.id });
}

function assertCapacity(ctx: AppContext, space: Row, add: number): void {
  const st = spaceState(ctx, space);
  if (st.maintenance) throw conflict('MAINTENANCE', `${space.name} đang bảo trì`);
  if (st.inUse + add > space.capacity) throw conflict('FULL', `${space.name} đã đủ chỗ (${st.inUse}/${space.capacity})`);
}

/**
 * Check-in (BR-V01..V05): gói đang hiệu lực đúng loại chỗ, hoặc vé ngày; trừ một lượt cho lần vào đầu tiên
 * trong ngày (gói theo lượt); kiểm sức chứa; khách đi cùng. clientKey chống ghi trùng khi mất mạng.
 */
export function checkIn(ctx: AppContext, actor: Actor, i: z.infer<typeof CheckinInput>): VisitDto {
  requirePerm(actor, 'desk.checkin');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM visits WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const member = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', i.memberId);
    if (!member) throw notFound('Hội viên');
    if (!member.active) throw badRequest('Hội viên đang ngừng hoạt động');
    const open = ctx.db.get<Row>(`${VISIT_SQL} WHERE v.member_id = ? AND v.status = 'in'`, member.id);
    if (open) throw conflict('ALREADY_IN', `${member.name} đang ở ${open.space_name}, check-out trước`);
    const space = loadSpace(ctx, i.spaceId);
    if (!space.active || (space.kind !== 'hot_desk' && space.kind !== 'fixed_desk')) throw badRequest('Chọn khu chỗ ngồi linh hoạt hoặc chỗ cố định');
    const day = today(ctx);
    let sub: Row | null = null;
    if (i.subscriptionId) {
      sub = loadSub(ctx, i.subscriptionId);
      if (sub.member_id !== member.id) throw badRequest('Gói không thuộc hội viên này');
      const phase = phaseOf(ctx, sub, day);
      if (phase === 'used_up') throw conflict('SUB_USED_UP', `Gói ${sub.code} đã hết lượt / giờ`);
      if (phase !== 'active') throw conflict('SUB_INACTIVE', `Gói ${sub.code} không trong thời hạn`);
      const plan = planOf(sub);
      if (space.kind === 'fixed_desk' && sub.seat_space_id !== space.id) throw conflict('SEAT_OTHER', `${space.name} là chỗ cố định của người khác`);
      if (plan.seat === 'hot_desk' && space.kind !== 'hot_desk') throw badRequest('Gói chỗ linh hoạt chỉ ngồi ở khu linh hoạt');
    } else if (space.kind !== 'hot_desk') throw conflict('SEAT_OTHER', 'Chỗ cố định chỉ dành cho hội viên có gói giữ chỗ');
    assertCapacity(ctx, space, 1 + i.guests);
    id = uuidv7();
    const code = newCode(ctx, 'CI');
    const now = ctx.now();
    let entryUsed = 0;
    if (sub && planOf(sub).usage === 'entries') {
      // Một lượt = một ngày: vào lại trong ngày không trừ thêm (BR-V02)
      const usedToday = ctx.db.get("SELECT 1 FROM visits WHERE sub_id = ? AND checkin_day = ? AND entry_used = 1 AND status <> 'void'", sub.id, day);
      if (!usedToday) entryUsed = 1;
    }
    ctx.db.run(
      'INSERT INTO visits(id, code, client_key, member_id, sub_id, space_id, checkin_at, checkin_day, guests, guest_names, status, entry_used, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, code, i.clientKey, member.id, sub?.id ?? null, space.id, now, day, i.guests, i.guestNames, 'in', entryUsed, i.note, actor.userId, now,
    );
    if (sub && entryUsed) useQuota(ctx, actor, sub.id, 'entry', 1, 'visit', id);
    if (!sub)
      addCharge(ctx, actor, { accountType: 'member', accountId: member.id, memberId: member.id, kind: 'day_pass', name: `Vé ngày ${space.name}`, detail: `${code} · ${day}`, qty: 1, unitPrice: space.price_day, amount: space.price_day, spaceId: space.id, refType: 'visit', refId: id });
    const visit = ctx.db.get<Row>('SELECT * FROM visits WHERE id = ?', id)!;
    addGuestsRow(ctx, actor, visit, member, sub, i.guests, i.guestNames);
    ctx.audit(actor, 'visit.checkin', 'visit', id, { code, member: member.name, space: space.name, sub: sub?.code ?? '', guests: i.guests, entryUsed });
  });
  ctx.notify('desk', 'subs', 'money');
  return getVisit(ctx, id);
}

/** Thêm khách đi cùng khi đang ở (BR-V05). */
export function addGuests(ctx: AppContext, actor: Actor, visitId: string, i: z.infer<typeof GuestInput>): VisitDto {
  requirePerm(actor, 'desk.checkin');
  ctx.db.tx(() => {
    if (ctx.getMeta(`key:${i.clientKey}`)) return;
    const v = ctx.db.get<Row>('SELECT * FROM visits WHERE id = ?', visitId);
    if (!v) throw notFound('Lượt check-in');
    if (v.status !== 'in') throw conflict('VISIT_CLOSED', 'Lượt đã check-out');
    assertCapacity(ctx, loadSpace(ctx, v.space_id), i.guests);
    const member = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', v.member_id)!;
    const sub = v.sub_id ? loadSub(ctx, v.sub_id) : null;
    addGuestsRow(ctx, actor, v, member, sub, i.guests, i.guestNames);
    const names = [v.guest_names, i.guestNames].filter(Boolean).join(', ');
    ctx.db.run('UPDATE visits SET guests = guests + ?, guest_names = ? WHERE id = ?', i.guests, names, visitId);
    ctx.setMeta(`key:${i.clientKey}`, visitId);
    ctx.audit(actor, 'visit.guests', 'visit', visitId, { guests: i.guests, names: i.guestNames });
  });
  ctx.notify('desk', 'money');
  return getVisit(ctx, visitId);
}

/**
 * Check-out (BR-V03): gói theo giờ ngồi trừ số phút thực tế làm tròn lên theo chính sách; vượt số dư thì
 * tính phí theo giá giờ của khu. Gọi lại khi đã check-out thì trả kết quả cũ (chống gửi trùng).
 */
export function checkOut(ctx: AppContext, actor: Actor, visitId: string): VisitDto {
  requirePerm(actor, 'desk.checkin');
  ctx.db.tx(() => {
    const v = ctx.db.get<Row>('SELECT * FROM visits WHERE id = ?', visitId);
    if (!v) throw notFound('Lượt check-in');
    if (v.status !== 'in') return;
    const now = ctx.now();
    let used = 0;
    let over = 0;
    if (v.sub_id) {
      const sub = loadSub(ctx, v.sub_id);
      if (planOf(sub).usage === 'hours') {
        const minutes = deskMinutes(now - v.checkin_at, getPolicy(ctx).deskRoundMinutes);
        const split = splitQuota(minutes, leftOf(ctx, sub, 'desk_minutes'));
        used = split.fromPlan;
        over = split.over;
        if (used) useQuota(ctx, actor, sub.id, 'desk_minutes', used, 'visit', v.id);
        const space = loadSpace(ctx, v.space_id);
        const fee = minutesFee(over, space.price_hour);
        if (fee > 0)
          addCharge(ctx, actor, { accountType: 'member', accountId: v.member_id, memberId: v.member_id, kind: 'desk_over', name: 'Vượt giờ ngồi', detail: `${v.code} · ${over} phút × ${space.price_hour}/giờ`, qty: 1, unitPrice: fee, amount: fee, spaceId: space.id, refType: 'visit', refId: v.id });
      }
    }
    ctx.db.run("UPDATE visits SET status = 'out', checkout_at = ?, desk_minutes = ?, over_minutes = ?, closed_by = ? WHERE id = ?", now, used, over, actor.userId, visitId);
    ctx.audit(actor, 'visit.checkout', 'visit', visitId, { code: v.code, deskMinutes: used, overMinutes: over });
  });
  ctx.notify('desk', 'subs', 'money');
  return getVisit(ctx, visitId);
}

/** Hủy lượt check-in nhầm (BR-V06): hoàn lượt / giờ / lượt khách đã trừ, hủy các khoản phí chưa lập hóa đơn. */
export function voidVisit(ctx: AppContext, actor: Actor, visitId: string, reason: string): VisitDto {
  requirePerm(actor, 'desk.void');
  ctx.db.tx(() => {
    const v = ctx.db.get<Row>('SELECT * FROM visits WHERE id = ?', visitId);
    if (!v) throw notFound('Lượt check-in');
    if (v.status === 'void') return;
    for (const c of ctx.db.all<Row>("SELECT id FROM charges WHERE ref_type = 'visit' AND ref_id = ? AND voided = 0", visitId)) voidChargeRow(ctx, actor, c.id, `Hủy lượt ${v.code}: ${reason}`);
    restoreRef(ctx, actor, 'visit', visitId, `Hủy lượt ${v.code}`);
    ctx.db.run("UPDATE visits SET status = 'void', void_reason = ?, checkout_at = COALESCE(checkout_at, ?), entry_used = 0, closed_by = ? WHERE id = ?", reason, ctx.now(), actor.userId, visitId);
    ctx.audit(actor, 'visit.void', 'visit', visitId, { code: v.code, reason });
  });
  ctx.notify('desk', 'subs', 'money');
  return getVisit(ctx, visitId);
}
