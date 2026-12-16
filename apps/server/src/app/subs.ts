// SPDX-License-Identifier: GPL-3.0-or-later
// Gói đã bán: bán gói, gia hạn, hủy & hoàn tiền, số dư theo sổ sử dụng (sub_usage), chọn gói khi dùng
// chỗ ngồi / phòng họp / in ấn, đối soát sử dụng. Quy tắc BR-P.. ở docs/02-dac-ta.md.
import type { z } from 'zod';
import {
  BALANCE_KINDS,
  daysOverlap,
  normalizeSearch,
  planEndDay,
  quotaOf,
  refundSuggestion,
  renewalStart,
  subPhase,
  type BalanceDto,
  type BalanceKind,
  type PlanSnapshot,
  type RenewInput,
  type SellInput,
  type SubCancelInput,
  type SubDto,
  type SubQuery,
  type UsageRowDto,
} from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { dayRange, newCode, today } from './common.ts';
import { loadPlan, loadSpace, planSnapshot } from './catalog.ts';
import { addCharge, adjustRow, issueInvoice, payRow, refundRow, totalsOf } from './billing.ts';

// ---------- số dư

export const planOf = (s: Row): PlanSnapshot => JSON.parse(s.plan_json) as PlanSnapshot;

export function usedOf(ctx: AppContext, subId: string, kind: BalanceKind): number {
  return (ctx.db.get<Row>('SELECT COALESCE(SUM(qty),0) AS n FROM sub_usage WHERE sub_id = ? AND kind = ?', subId, kind)!.n as number) ?? 0;
}

export function balancesOf(ctx: AppContext, s: Row): BalanceDto[] {
  const p = planOf(s);
  return BALANCE_KINDS.map((kind) => {
    const quota = quotaOf(p, kind);
    const used = usedOf(ctx, s.id, kind);
    return { kind, quota, used, left: quota == null ? null : quota - used };
  }).filter((b) => b.quota != null && (b.quota > 0 || b.used > 0));
}

/** Số dư còn lại của một loại; null = không giới hạn / không theo dõi. */
export function leftOf(ctx: AppContext, s: Row, kind: BalanceKind): number | null {
  const q = quotaOf(planOf(s), kind);
  return q == null ? null : q - usedOf(ctx, s.id, kind);
}

/** Số dư chỗ ngồi (lượt hoặc phút) quyết định trạng thái "hết lượt / giờ". */
export function seatLeft(ctx: AppContext, s: Row): number | null {
  const p = planOf(s);
  if (p.usage === 'entries') return leftOf(ctx, s, 'entry');
  if (p.usage === 'hours') return leftOf(ctx, s, 'desk_minutes');
  return null;
}

export function phaseOf(ctx: AppContext, s: Row, day = today(ctx)) {
  return subPhase({ cancelled: !!s.cancelled_at, startDay: s.start_day, endDay: s.end_day, usage: planOf(s).usage, seatLeft: seatLeft(ctx, s) }, day);
}

/** Ghi sử dụng gói (dương = trừ, âm = hoàn) — trong transaction gọi ngoài. */
export function useQuota(ctx: AppContext, actor: Actor, subId: string, kind: BalanceKind, qty: number, refType: string, refId: string | null, note = ''): void {
  if (!qty) return;
  ctx.db.run('INSERT INTO sub_usage(id, sub_id, kind, qty, ref_type, ref_id, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', uuidv7(), subId, kind, qty, refType, refId, note, actor.userId, ctx.now());
}

/** Hoàn toàn bộ phần đã trừ của một chứng từ (lượt check-in, lượt đặt phòng…), theo loại nếu có. */
export function restoreRef(ctx: AppContext, actor: Actor, refType: string, refId: string, note: string, kind?: BalanceKind): number {
  const rows = ctx.db.all<Row>(
    `SELECT sub_id, kind, SUM(qty) AS n FROM sub_usage WHERE ref_type = ? AND ref_id = ? ${kind ? 'AND kind = ?' : ''} GROUP BY sub_id, kind`,
    refType,
    refId,
    ...(kind ? [kind] : []),
  );
  let total = 0;
  for (const r of rows) {
    if (r.n > 0) {
      useQuota(ctx, actor, r.sub_id, r.kind, -r.n, refType, refId, note);
      total += r.n;
    }
  }
  return total;
}

/** Gói hiệu lực trong ngày của hội viên, sắp hết hạn trước (BR-P05). */
export function activeSubsOf(ctx: AppContext, memberId: string, day = today(ctx)): Row[] {
  return ctx.db.all<Row>('SELECT * FROM subscriptions WHERE member_id = ? AND cancelled_at IS NULL AND start_day <= ? AND end_day >= ? ORDER BY end_day, created_at', memberId, day, day);
}

/** Gói còn số dư loại `kind` để trừ (gói sắp hết hạn trước); null nếu không có. */
export function subWithBalance(ctx: AppContext, memberId: string, kind: BalanceKind, day = today(ctx)): Row | null {
  for (const s of activeSubsOf(ctx, memberId, day)) {
    const left = leftOf(ctx, s, kind);
    if (left != null && left > 0) return s;
  }
  return null;
}

// ---------- DTO

export function loadSub(ctx: AppContext, id: string): Row {
  const s = ctx.db.get<Row>('SELECT * FROM subscriptions WHERE id = ?', id);
  if (!s) throw notFound('Gói');
  return s;
}

function paidOfSub(ctx: AppContext, s: Row): { invoiceId: string | null; invoiceCode: string; paid: number } {
  const c = s.charge_id ? ctx.db.get<Row>('SELECT invoice_id FROM charges WHERE id = ?', s.charge_id) : null;
  const inv = c?.invoice_id ? ctx.db.get<Row>('SELECT * FROM invoices WHERE id = ?', c.invoice_id) : null;
  return { invoiceId: inv?.id ?? null, invoiceCode: inv?.code ?? '', paid: inv ? totalsOf(ctx, inv).paid : 0 };
}

export function subDto(ctx: AppContext, s: Row, day = today(ctx)): SubDto {
  const m = ctx.db.get<Row>('SELECT m.name, m.phone, c.name AS company FROM members m LEFT JOIN companies c ON c.id = m.company_id WHERE m.id = ?', s.member_id);
  const seat = s.seat_space_id ? ctx.db.get<Row>('SELECT name FROM spaces WHERE id = ?', s.seat_space_id) : null;
  const next = ctx.db.get<Row>('SELECT id FROM subscriptions WHERE renewed_from_id = ? AND cancelled_at IS NULL', s.id);
  const plan = planOf(s);
  const pay = paidOfSub(ctx, s);
  const seatQ = plan.usage === 'entries' ? quotaOf(plan, 'entry') : plan.usage === 'hours' ? quotaOf(plan, 'desk_minutes') : null;
  return {
    id: s.id,
    code: s.code,
    memberId: s.member_id,
    memberName: m?.name ?? '',
    memberPhone: m?.phone ?? '',
    companyName: m?.company ?? '',
    plan,
    seatSpaceId: s.seat_space_id,
    seatName: seat?.name ?? '',
    startDay: s.start_day,
    endDay: s.end_day,
    phase: phaseOf(ctx, s, day),
    balances: balancesOf(ctx, s),
    price: s.price,
    invoiceId: pay.invoiceId,
    invoiceCode: pay.invoiceCode,
    renewedFromId: s.renewed_from_id,
    renewedToId: next?.id ?? null,
    cancelledAt: s.cancelled_at,
    cancelReason: s.cancel_reason,
    refund: s.refund,
    refundSuggest: s.cancelled_at ? 0 : refundSuggestion({ price: s.price, paid: pay.paid, startDay: s.start_day, endDay: s.end_day, today: day, quota: seatQ, left: seatLeft(ctx, s) }),
    paid: pay.paid,
    createdAt: s.created_at,
  };
}

export function getSub(ctx: AppContext, actor: Actor, id: string): SubDto {
  requirePerm(actor, 'desk.view');
  return subDto(ctx, loadSub(ctx, id));
}

export function listSubs(ctx: AppContext, actor: Actor, q: z.infer<typeof SubQuery>): SubDto[] {
  requirePerm(actor, 'desk.view');
  const day = today(ctx);
  const params: string[] = [];
  let where = '1=1';
  if (q.memberId) {
    where += ' AND s.member_id = ?';
    params.push(q.memberId);
  }
  let rows = ctx.db.all<Row>(`SELECT s.*, m.search_text FROM subscriptions s JOIN members m ON m.id = s.member_id WHERE ${where} ORDER BY s.created_at DESC LIMIT 2000`, ...params);
  if (q.q) {
    const nq = normalizeSearch(q.q);
    rows = rows.filter((r) => r.search_text.includes(nq) || r.code.toLowerCase().includes(nq));
  }
  const out = rows.map((r) => subDto(ctx, r, day));
  if (q.phase === 'expiring') return out.filter((s) => (s.phase === 'active' || s.phase === 'used_up') && !s.renewedToId);
  return q.phase ? out.filter((s) => s.phase === q.phase) : out;
}

// ---------- bán, gia hạn, hủy

/** Chỗ cố định không được giữ bởi hai gói trùng ngày (BR-P02) — gọi trong transaction. */
export function assertSeatFree(ctx: AppContext, seatId: string, from: string, to: string, excludeId = ''): void {
  const seat = loadSpace(ctx, seatId);
  if (seat.kind !== 'fixed_desk') throw badRequest('Chỗ gán cho gói phải là chỗ ngồi cố định');
  if (!seat.active) throw badRequest('Chỗ ngồi đang ngừng dùng');
  for (const o of ctx.db.all<Row>('SELECT code, start_day, end_day FROM subscriptions WHERE seat_space_id = ? AND cancelled_at IS NULL AND id <> ?', seatId, excludeId)) {
    if (daysOverlap(from, to, o.start_day, o.end_day)) throw conflict('SEAT_TAKEN', `Chỗ ${seat.name} đã được giữ bởi gói ${o.code} (${o.start_day} – ${o.end_day})`);
  }
}

function createSub(
  ctx: AppContext,
  actor: Actor,
  p: { clientKey: string; memberId: string; plan: Row; startDay: string; seatSpaceId: string | null; billToCompany: boolean; discount: number; discountReason: string; pay: { method: 'cash' | 'transfer' | 'card'; amount: number }; note: string; renewedFrom: string | null },
): string {
  const m = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', p.memberId);
  if (!m) throw notFound('Hội viên');
  if (!m.active) throw badRequest('Hội viên đang ngừng hoạt động');
  if (!p.plan.active) throw badRequest('Gói thuê đang ngừng bán');
  const snap = planSnapshot(p.plan);
  const endDay = planEndDay(p.startDay, snap.unit, snap.count);
  if (p.startDay < today(ctx)) throw badRequest('Ngày bắt đầu không được trước hôm nay');
  if (snap.seat === 'fixed_desk') {
    if (!p.seatSpaceId) throw badRequest('Gói chỗ cố định cần chọn chỗ ngồi');
    assertSeatFree(ctx, p.seatSpaceId, p.startDay, endDay);
  } else if (p.seatSpaceId) throw badRequest('Gói chỗ linh hoạt không gán chỗ cố định');
  if (p.billToCompany && !m.company_id) throw badRequest('Hội viên chưa thuộc công ty nào');
  const accountType = p.billToCompany ? 'company' : 'member';
  const accountId = p.billToCompany ? m.company_id : m.id;
  const id = uuidv7();
  const code = newCode(ctx, 'GT');
  ctx.db.run(
    'INSERT INTO subscriptions(id, code, client_key, member_id, plan_id, plan_json, seat_space_id, start_day, end_day, price, renewed_from_id, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    code,
    p.clientKey,
    m.id,
    p.plan.id,
    JSON.stringify(snap),
    p.seatSpaceId,
    p.startDay,
    endDay,
    snap.price,
    p.renewedFrom,
    p.note,
    actor.userId,
    ctx.now(),
  );
  const chargeId = addCharge(ctx, actor, {
    accountType,
    accountId,
    memberId: m.id,
    kind: 'plan',
    name: `${p.renewedFrom ? 'Gia hạn gói' : 'Gói'} ${snap.name}`,
    detail: `${code} · ${m.name} · ${p.startDay} → ${endDay}`,
    qty: 1,
    unitPrice: snap.price,
    amount: snap.price,
    spaceId: p.seatSpaceId,
    refType: 'sub',
    refId: id,
  });
  ctx.db.run('UPDATE subscriptions SET charge_id = ? WHERE id = ?', chargeId, id);
  const invoiceId = issueInvoice(ctx, actor, { clientKey: `${p.clientKey}:inv`, kind: 'plan', accountType, accountId, chargeIds: [chargeId], discount: p.discount, discountReason: p.discountReason });
  if (p.pay.amount > 0) payRow(ctx, actor, invoiceId, { clientKey: `${p.clientKey}:pay`, method: p.pay.method, amount: p.pay.amount, note: '' });
  ctx.audit(actor, p.renewedFrom ? 'sub.renew' : 'sub.sell', 'subscription', id, { code, member: m.name, plan: snap.name, startDay: p.startDay, endDay, price: snap.price, discount: p.discount, renewedFrom: p.renewedFrom });
  return id;
}

/** Bán gói (BR-P01, BR-P02): chốt bảng giá gói, lập hóa đơn gói, thu ngay nếu có. clientKey chống bán trùng. */
export function sellSub(ctx: AppContext, actor: Actor, i: z.infer<typeof SellInput>): SubDto {
  requirePerm(actor, 'sub.sell');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM subscriptions WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    id = createSub(ctx, actor, { ...i, plan: loadPlan(ctx, i.planId), renewedFrom: null });
  });
  ctx.notify('subs', 'money', 'desk');
  return subDto(ctx, loadSub(ctx, id));
}

/** Gia hạn (BR-P03): gói mới nối tiếp ngày hết hạn, giữ chỗ cố định; số dư cũ không cộng dồn. */
export function renewSub(ctx: AppContext, actor: Actor, subId: string, i: z.infer<typeof RenewInput>): SubDto {
  requirePerm(actor, 'sub.sell');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM subscriptions WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const old = loadSub(ctx, subId);
    if (old.cancelled_at) throw conflict('SUB_CANCELLED', 'Gói đã hủy, bán gói mới thay vì gia hạn');
    if (ctx.db.get('SELECT 1 FROM subscriptions WHERE renewed_from_id = ? AND cancelled_at IS NULL', subId)) throw conflict('SUB_RENEWED', 'Gói đã được gia hạn');
    const planId = i.planId ?? old.plan_id;
    if (!planId) throw badRequest('Chọn gói gia hạn');
    const plan = loadPlan(ctx, planId);
    const billToCompany = !!ctx.db.get("SELECT 1 FROM charges WHERE id = ? AND account_type = 'company'", old.charge_id);
    id = createSub(ctx, actor, {
      clientKey: i.clientKey,
      memberId: old.member_id,
      plan,
      startDay: renewalStart(old.end_day, today(ctx)),
      seatSpaceId: plan.seat === 'fixed_desk' ? old.seat_space_id : null,
      billToCompany,
      discount: i.discount,
      discountReason: i.discountReason,
      pay: i.pay,
      note: '',
      renewedFrom: old.id,
    });
  });
  ctx.notify('subs', 'money', 'desk');
  return subDto(ctx, loadSub(ctx, id));
}

/**
 * Hủy gói (BR-P04): hoàn tiền (không vượt số đã thu), hóa đơn gói được điều chỉnh giảm về đúng số giữ lại
 * (chứng từ điều chỉnh liên kết), số dư còn lại hết hiệu lực. Đang check-in bằng gói thì không hủy được.
 */
export function cancelSub(ctx: AppContext, actor: Actor, subId: string, i: z.infer<typeof SubCancelInput>): SubDto {
  requirePerm(actor, 'sub.cancel');
  ctx.db.tx(() => {
    const s = loadSub(ctx, subId);
    if (s.cancelled_at) return;
    if (ctx.db.get("SELECT 1 FROM visits WHERE sub_id = ? AND status = 'in'", subId)) throw conflict('SUB_IN_USE', 'Hội viên đang check-in bằng gói này, check-out trước');
    const c = s.charge_id ? ctx.db.get<Row>('SELECT invoice_id FROM charges WHERE id = ?', s.charge_id) : null;
    const inv = c?.invoice_id ? ctx.db.get<Row>('SELECT * FROM invoices WHERE id = ?', c.invoice_id) : null;
    if (i.refund > 0) {
      requirePerm(actor, 'payment.refund');
      if (!inv) throw badRequest('Gói chưa có hóa đơn để hoàn tiền');
      refundRow(ctx, actor, inv.id, { clientKey: `${i.clientKey}:refund`, method: i.method, amount: i.refund, reason: `Hủy gói ${s.code}: ${i.reason}` });
    }
    if (inv && !inv.voided) {
      const t = totalsOf(ctx, inv);
      // hóa đơn gói chỉ có một dòng gói: đưa tổng về số đã thu ròng
      if (t.total > t.paid) adjustRow(ctx, actor, inv.id, t.paid - t.total, `Hủy gói ${s.code}: ${i.reason}`, `${i.clientKey}:adj`);
    }
    ctx.db.run('UPDATE subscriptions SET cancelled_at = ?, cancel_reason = ?, refund = ? WHERE id = ?', ctx.now(), i.reason, i.refund, subId);
    ctx.audit(actor, 'sub.cancel', 'subscription', subId, { code: s.code, refund: i.refund, reason: i.reason });
  });
  ctx.notify('subs', 'money', 'desk');
  return subDto(ctx, loadSub(ctx, subId));
}

// ---------- đối soát sử dụng (BR-R04)

export function listUsage(ctx: AppContext, actor: Actor, q: { subId?: string; from?: string; to?: string }): UsageRowDto[] {
  requirePerm(actor, 'desk.view');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.subId) {
    where.push('u.sub_id = ?');
    params.push(q.subId);
  }
  if (q.from || q.to) {
    const [s, e] = dayRange(ctx, q.from || q.to!, q.to || q.from!);
    where.push('u.created_at >= ? AND u.created_at < ?');
    params.push(s, e);
  }
  const rows = ctx.db.all<Row>(
    `SELECT u.*, s.code AS sub_code, m.name AS member_name, us.full_name AS user_name FROM sub_usage u JOIN subscriptions s ON s.id = u.sub_id JOIN members m ON m.id = s.member_id
     LEFT JOIN users us ON us.id = u.created_by ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.created_at DESC LIMIT 2000`,
    ...params,
  );
  const refCode = (t: string, id: string | null): string => {
    if (!id) return '';
    const table = t === 'visit' ? 'visits' : t === 'room' ? 'room_bookings' : t === 'charge' ? 'charges' : '';
    return table ? ((ctx.db.get<Row>(`SELECT code FROM ${table} WHERE id = ?`, id)?.code as string) ?? '') : '';
  };
  return rows.map((r) => ({
    id: r.id,
    subId: r.sub_id,
    subCode: r.sub_code,
    memberName: r.member_name,
    kind: r.kind,
    qty: r.qty,
    refType: r.ref_type,
    refCode: refCode(r.ref_type, r.ref_id),
    note: r.note,
    userName: r.user_name ?? '',
    createdAt: r.created_at,
  }));
}
