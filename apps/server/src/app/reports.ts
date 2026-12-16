// SPDX-License-Identifier: GPL-3.0-or-later
// Tổng quan trong ngày; báo cáo theo khoảng ngày — doanh thu theo loại khoản và theo không gian, tiền thu
// theo hình thức, công suất chỗ ngồi / phòng họp / văn phòng, tỷ lệ gia hạn gói, đối soát sử dụng gói,
// ca thu ngân; xuất Excel (BR-R..).
import ExcelJS from 'exceljs';
import {
  addDays,
  BALANCE_KINDS,
  BALANCE_LABELS,
  CHARGE_KIND_LABELS,
  daysBetween,
  PAY_METHOD_LABELS,
  PAY_METHODS,
  SPACE_KIND_LABELS,
  translate,
  type BalanceKind,
  type ChargeKind,
  type DashboardDto,
  type Lang,
  type PayMethod,
  type ReportDto,
} from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { requirePerm } from './perm.ts';
import { getShop } from './shop.ts';
import { dayRange, getPolicy, today } from './common.ts';
import { listDebts, listShifts, totalsOf } from './billing.ts';
import { listSubs } from './subs.ts';
import { listRoomBookings } from './rooms.ts';

export { dayRange };

export function dashboard(ctx: AppContext, actor: Actor): DashboardDto {
  requirePerm(actor, 'report.view');
  const now = ctx.now();
  const day = today(ctx);
  const [s, e] = dayRange(ctx, day, day);
  const count = (sql: string, ...p: (string | number)[]) => (ctx.db.get<Row>(sql, ...p)!.n as number) ?? 0;
  const deskInUse = count("SELECT COALESCE(SUM(1 + v.guests),0) AS n FROM visits v JOIN spaces sp ON sp.id = v.space_id WHERE v.status = 'in' AND sp.kind = 'hot_desk'");
  const deskCapacity = count("SELECT COALESCE(SUM(capacity),0) AS n FROM spaces WHERE kind = 'hot_desk' AND active = 1");
  const fixedTotal = count("SELECT COUNT(*) AS n FROM spaces WHERE kind = 'fixed_desk' AND active = 1");
  const fixedTaken = count('SELECT COUNT(DISTINCT seat_space_id) AS n FROM subscriptions WHERE seat_space_id IS NOT NULL AND cancelled_at IS NULL AND start_day <= ? AND end_day >= ?', day, day);
  const officesTotal = count("SELECT COUNT(*) AS n FROM spaces WHERE kind = 'private_office' AND active = 1");
  const officesTaken = count('SELECT COUNT(DISTINCT space_id) AS n FROM contracts WHERE start_day <= ? AND COALESCE(terminated_on, end_day) >= ?', day, day);
  const roomsTotal = count("SELECT COUNT(*) AS n FROM spaces WHERE kind = 'meeting_room' AND active = 1");
  const roomsInUse = count("SELECT COUNT(DISTINCT space_id) AS n FROM room_bookings WHERE status = 'checked_in' OR (status = 'confirmed' AND start_at <= ? AND end_at > ?)", now, now);
  const revenueToday = ctx.db.all<Row>('SELECT * FROM invoices WHERE voided = 0 AND created_at >= ? AND created_at < ?', s, e).reduce((n, r) => n + totalsOf(ctx, r, day).total, 0);
  const collectedToday = count("SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END),0) AS n FROM payments WHERE kind IN ('payment','refund') AND method <> 'deposit' AND created_at >= ? AND created_at < ?", s, e);
  const policy = getPolicy(ctx);
  const horizon = addDays(day, policy.expiringDays);
  const subs = listSubs(ctx, actor, { q: '', phase: '', memberId: '' });
  const activeSubs = subs.filter((x) => x.phase === 'active').length;
  const expiring = subs.filter((x) => (x.phase === 'active' || x.phase === 'used_up') && !x.renewedToId && x.endDay <= horizon).sort((a, b) => a.endDay.localeCompare(b.endDay));
  const debts = listDebts(ctx, actor, '');
  return {
    today: day,
    deskInUse,
    deskCapacity,
    fixedTaken,
    fixedTotal,
    officesTaken,
    officesTotal,
    roomsInUse,
    roomsTotal,
    bookingsToday: listRoomBookings(ctx, actor, { from: day, to: day, q: '', status: '' })
      .filter((b) => b.status !== 'cancelled')
      .sort((a, b) => a.start - b.start),
    revenueToday,
    collectedToday,
    activeSubs,
    expiring: expiring.slice(0, 20),
    debt: debts.reduce((n, d) => n + d.debt, 0),
    overdue: debts.reduce((n, d) => n + d.overdue, 0),
    openCharges: debts.reduce((n, d) => n + d.openCharges, 0),
    serverNow: now,
  };
}

export function report(ctx: AppContext, actor: Actor, from: string, to: string): ReportDto {
  requirePerm(actor, 'report.view');
  const [s, e] = dayRange(ctx, from, to);
  const days = daysBetween(from, to) + 1;
  const invs = ctx.db.all<Row>('SELECT * FROM invoices WHERE voided = 0 AND created_at >= ? AND created_at < ?', s, e);
  const gross = invs.reduce((n, r) => n + r.subtotal, 0);
  const discount = invs.reduce((n, r) => n + r.discount, 0);
  const adjustments = ctx.db.get<Row>('SELECT COALESCE(SUM(a.amount),0) AS n FROM invoice_adjustments a JOIN invoices i ON i.id = a.invoice_id WHERE i.voided = 0 AND a.created_at >= ? AND a.created_at < ?', s, e)!.n as number;
  const charges = ctx.db.all<Row>('SELECT c.kind, c.space_id, c.amount, sp.name AS space_name, sp.kind AS space_kind FROM charges c JOIN invoices i ON i.id = c.invoice_id LEFT JOIN spaces sp ON sp.id = c.space_id WHERE i.voided = 0 AND i.created_at >= ? AND i.created_at < ?', s, e);
  const byKind = new Map<ChargeKind, number>();
  const bySpace = new Map<string, { spaceId: string; spaceName: string; kind: ReportDto['bySpace'][number]['kind']; amount: number }>();
  for (const c of charges) {
    byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + c.amount);
    const k = c.space_id ?? '';
    const cur = bySpace.get(k) ?? { spaceId: k, spaceName: c.space_name ?? '', kind: c.space_kind ?? '', amount: 0 };
    cur.amount += c.amount;
    bySpace.set(k, cur);
  }
  const collected: Record<PayMethod, number> = { cash: 0, transfer: 0, card: 0 };
  let refunds = 0;
  for (const p of ctx.db.all<Row>("SELECT kind, method, amount FROM payments WHERE kind IN ('payment','refund') AND method <> 'deposit' AND created_at >= ? AND created_at < ?", s, e)) {
    if (p.kind === 'refund') refunds += p.amount;
    collected[p.method as PayMethod] += p.kind === 'refund' ? -p.amount : p.amount;
  }
  // công suất chỗ linh hoạt
  const capacity = ctx.db.get<Row>("SELECT COALESCE(SUM(capacity),0) AS n FROM spaces WHERE kind = 'hot_desk' AND active = 1")!.n as number;
  const vis = ctx.db.all<Row>("SELECT v.member_id, v.checkin_day, v.checkin_at, v.checkout_at, v.guests FROM visits v JOIN spaces sp ON sp.id = v.space_id WHERE v.status <> 'void' AND sp.kind = 'hot_desk' AND v.checkin_at >= ? AND v.checkin_at < ?", s, e);
  const seatDays = new Set(vis.map((v) => `${v.member_id}|${v.checkin_day}`)).size + vis.reduce((n, v) => n + v.guests, 0);
  const done = vis.filter((v) => v.checkout_at);
  const avgMinutes = done.length ? Math.round(done.reduce((n, v) => n + (v.checkout_at - v.checkin_at), 0) / done.length / 60_000) : 0;
  // phòng họp
  const shop = getShop(ctx);
  const openPerDay = shop.closeMin > shop.openMin ? shop.closeMin - shop.openMin : 1440 - shop.openMin + shop.closeMin;
  const rooms = ctx.db.all<Row>("SELECT * FROM spaces WHERE kind = 'meeting_room' ORDER BY sort, code").map((r) => {
    const bs = ctx.db.all<Row>('SELECT status, start_at, end_at FROM room_bookings WHERE space_id = ? AND start_at < ? AND end_at > ?', r.id, e, s);
    const booked = bs.filter((b) => b.status !== 'cancelled' && b.status !== 'no_show').reduce((n, b) => n + (Math.min(b.end_at, e) - Math.max(b.start_at, s)) / 60_000, 0);
    const openMinutes = openPerDay * days;
    return {
      spaceId: r.id,
      name: r.name,
      bookedMinutes: Math.round(booked),
      openMinutes,
      pct: openMinutes ? Math.round((booked / openMinutes) * 1000) / 10 : 0,
      bookings: bs.length,
      cancelled: bs.filter((b) => b.status === 'cancelled').length,
      noShow: bs.filter((b) => b.status === 'no_show').length,
    };
  });
  const officeTotal = ctx.db.get<Row>("SELECT COUNT(*) AS n FROM spaces WHERE kind = 'private_office' AND active = 1")!.n as number;
  const officeOcc = ctx.db.get<Row>('SELECT COUNT(DISTINCT space_id) AS n FROM contracts WHERE start_day <= ? AND COALESCE(terminated_on, end_day) >= ?', to, to)!.n as number;
  // tỷ lệ gia hạn: gói hết hạn trong kỳ (không hủy) có gói nối tiếp
  const ended = ctx.db.all<Row>('SELECT id FROM subscriptions WHERE cancelled_at IS NULL AND end_day >= ? AND end_day <= ?', from, to);
  const renewed = ended.filter((r) => ctx.db.get('SELECT 1 FROM subscriptions WHERE renewed_from_id = ? AND cancelled_at IS NULL', r.id)).length;
  const usageRows = ctx.db.all<Row>('SELECT kind, SUM(CASE WHEN qty > 0 THEN qty ELSE 0 END) AS used, SUM(CASE WHEN qty < 0 THEN -qty ELSE 0 END) AS restored FROM sub_usage WHERE created_at >= ? AND created_at < ? GROUP BY kind', s, e);
  const usage = BALANCE_KINDS.map((k) => {
    const r = usageRows.find((u) => u.kind === k);
    return { kind: k as BalanceKind, used: (r?.used as number) ?? 0, restored: (r?.restored as number) ?? 0 };
  });
  return {
    from,
    to,
    revenue: { gross, discount, adjustments, net: gross - discount + adjustments },
    byKind: [...byKind.entries()].map(([kind, amount]) => ({ kind, amount })).sort((a, b) => b.amount - a.amount),
    bySpace: [...bySpace.values()].sort((a, b) => b.amount - a.amount),
    collected,
    refunds,
    desk: { capacity, days, visits: vis.length, seatDays, pct: capacity ? Math.round((seatDays / (capacity * days)) * 1000) / 10 : 0, avgMinutes },
    rooms,
    offices: { total: officeTotal, occupied: officeOcc, pct: officeTotal ? Math.round((officeOcc / officeTotal) * 1000) / 10 : 0 },
    renewal: { ended: ended.length, renewed, pct: ended.length ? Math.round((renewed / ended.length) * 1000) / 10 : 0 },
    usage,
    subsSold: ctx.db.get<Row>('SELECT COUNT(*) AS n FROM subscriptions WHERE created_at >= ? AND created_at < ?', s, e)!.n as number,
  };
}

// ---------- Excel
const MONEY = '#,##0';

export function sheet(wb: ExcelJS.Workbook, name: string, title: string, head: string[], rows: (string | number)[][], moneyCols: number[]) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const h = ws.addRow(head);
  h.font = { bold: true };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 26 : 16;
    if (moneyCols.includes(i)) c.numFmt = MONEY;
  });
  return ws;
}

export async function reportXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const r = report(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const range = `${getShop(ctx).name} · ${from} → ${to}`;
  const wb = new ExcelJS.Workbook();
  sheet(
    wb,
    tr('Doanh thu'),
    `${tr('Doanh thu')} ${range}`,
    [tr('Khoản'), tr('Số tiền')],
    [
      [tr('Tổng các khoản'), r.revenue.gross],
      [tr('Giảm giá'), -r.revenue.discount],
      [tr('Điều chỉnh'), r.revenue.adjustments],
      [tr('Doanh thu thuần'), r.revenue.net],
      ...r.byKind.map((k) => [tr(CHARGE_KIND_LABELS[k.kind]), k.amount] as (string | number)[]),
      ...PAY_METHODS.map((m) => [`${tr('Đã thu')} · ${tr(PAY_METHOD_LABELS[m])}`, r.collected[m]] as (string | number)[]),
      [tr('Đã hoàn'), r.refunds],
    ],
    [1],
  );
  sheet(wb, tr('Theo không gian'), `${tr('Doanh thu theo không gian')} ${range}`, [tr('Không gian'), tr('Loại'), tr('Số tiền')], r.bySpace.map((x) => [x.spaceName || tr('Không gắn không gian'), x.kind ? tr(SPACE_KIND_LABELS[x.kind]) : '', x.amount]), [2]);
  sheet(
    wb,
    tr('Công suất'),
    `${tr('Công suất')} ${range}`,
    [tr('Không gian'), tr('Đã dùng'), tr('Có thể dùng'), tr('Công suất (%)'), tr('Lượt đặt'), tr('Hủy'), tr('Không đến')],
    [
      [tr('Chỗ ngồi linh hoạt (chỗ × ngày)'), r.desk.seatDays, r.desk.capacity * r.desk.days, r.desk.pct, r.desk.visits, '', ''],
      ...r.rooms.map((x) => [x.name, x.bookedMinutes, x.openMinutes, x.pct, x.bookings, x.cancelled, x.noShow] as (string | number)[]),
      [tr('Văn phòng riêng'), r.offices.occupied, r.offices.total, r.offices.pct, '', '', ''],
    ],
    [],
  );
  sheet(
    wb,
    tr('Gói & gia hạn'),
    `${tr('Gói thuê')} ${range}`,
    [tr('Chỉ tiêu'), tr('Số lượng')],
    [
      [tr('Gói bán trong kỳ'), r.subsSold],
      [tr('Gói hết hạn trong kỳ'), r.renewal.ended],
      [tr('Đã gia hạn'), r.renewal.renewed],
      [tr('Tỷ lệ gia hạn (%)'), r.renewal.pct],
      ...r.usage.map((u) => [`${tr(BALANCE_LABELS[u.kind])} · ${tr('đã trừ')} / ${tr('hoàn lại')}`, `${u.used} / ${u.restored}`] as (string | number)[]),
    ],
    [],
  );
  sheet(
    wb,
    tr('Ca thu ngân'),
    `${tr('Ca thu ngân')} ${range}`,
    [tr('Thu ngân'), tr('Mở ca'), tr('Đóng ca'), tr('Tiền đầu ca'), tr('Tiền mặt'), tr('Chuyển khoản'), tr('Thẻ'), tr('Tiền mặt phải có'), tr('Tiền mặt đếm được'), tr('Chênh lệch')],
    listShifts(ctx, actor, from, to).map((x) => [x.userName, new Date(x.openedAt).toISOString(), x.closedAt ? new Date(x.closedAt).toISOString() : '', x.openingCash, x.byMethod.cash, x.byMethod.transfer, x.byMethod.card, x.expectedCash, x.countedCash ?? '', x.diff ?? '']),
    [3, 4, 5, 6, 7, 8, 9],
  );
  const [s, e] = dayRange(ctx, from, to);
  const day = today(ctx);
  sheet(
    wb,
    tr('Hóa đơn'),
    `${tr('Hóa đơn')} ${range}`,
    [tr('Mã'), tr('Loại'), tr('Ngày lập'), tr('Khách'), tr('Kỳ'), tr('Tổng'), tr('Đã thu'), tr('Còn nợ'), tr('Hạn thanh toán'), tr('Trạng thái')],
    ctx.db.all<Row>('SELECT * FROM invoices WHERE created_at >= ? AND created_at < ? ORDER BY created_at', s, e).map((i) => {
      const t = totalsOf(ctx, i, day);
      return [i.code, i.kind, i.issued_on, i.account_name, i.period ?? '', t.total, t.paid, t.balance, i.due_date, t.status];
    }),
    [5, 6, 7],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
