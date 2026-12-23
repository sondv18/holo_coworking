// SPDX-License-Identifier: GPL-3.0-or-later
// Tiền: khoản phát sinh (charges), hóa đơn gom khoản, thu từng phần, hoàn, điều chỉnh bằng chứng từ liên
// kết, hủy hóa đơn chưa thu, công nợ, ca thu ngân. Quy tắc BR-M.., BR-C.. ở docs/02-dac-ta.md.
import type { z } from 'zod';
import {
  addDays,
  normalizeSearch,
  roleCan,
  type AccountType,
  type AdjustInput,
  type ChargeKind,
  type CloseShiftInput,
  type DebtRowDto,
  type InvoiceCreateInput,
  type InvoiceDto,
  type InvoiceKind,
  type InvoiceLineDto,
  type InvoiceQuery,
  type InvoiceRowDto,
  type InvoiceStatus,
  type LedgerDto,
  type LedgerMethod,
  type OpenShiftInput,
  type PayMethod,
  type PaymentInput,
  type RefundInput,
  type ShiftDto,
} from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { getShop } from './shop.ts';
import { accountOf, dayRange, getPolicy, like, newCode, today, userName } from './common.ts';

// ---------- khoản phát sinh (tầng thấp)

export interface NewCharge {
  clientKey?: string | null;
  accountType: AccountType;
  accountId: string;
  memberId?: string | null;
  kind: ChargeKind;
  name: string;
  detail?: string;
  qty: number;
  planQty?: number;
  unitPrice: number;
  amount: number;
  spaceId?: string | null;
  refType?: string;
  refId?: string | null;
  contractId?: string | null;
  period?: string | null;
  note?: string;
}

/** Ghi một khoản phải thu (trong transaction gọi ngoài). Trả id. */
export function addCharge(ctx: AppContext, actor: Actor, c: NewCharge): string {
  const id = uuidv7();
  ctx.db.run(
    `INSERT INTO charges(id, code, client_key, account_type, account_id, member_id, kind, name, detail, qty, plan_qty, unit_price, amount, space_id, ref_type, ref_id, contract_id, period, note, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    newCode(ctx, 'PS'),
    c.clientKey ?? null,
    c.accountType,
    c.accountId,
    c.memberId ?? null,
    c.kind,
    c.name,
    c.detail ?? '',
    c.qty,
    c.planQty ?? 0,
    c.unitPrice,
    c.amount,
    c.spaceId ?? null,
    c.refType ?? '',
    c.refId ?? null,
    c.contractId ?? null,
    c.period ?? null,
    c.note ?? '',
    actor.userId,
    ctx.now(),
  );
  return id;
}

/** Hủy khoản chưa lập hóa đơn (tầng thấp). Khoản đã lập hóa đơn thì không hủy được (dùng chứng từ điều chỉnh). */
export function voidChargeRow(ctx: AppContext, actor: Actor, chargeId: string, reason: string): void {
  const c = ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', chargeId);
  if (!c) throw notFound('Khoản phát sinh');
  if (c.voided) return;
  if (c.invoice_id) throw conflict('CHARGE_BILLED', 'Khoản đã lập hóa đơn, điều chỉnh bằng chứng từ trên hóa đơn');
  ctx.db.run('UPDATE charges SET voided = 1, void_reason = ? WHERE id = ?', reason, chargeId);
  ctx.audit(actor, 'charge.void', 'charge', chargeId, { code: c.code, amount: c.amount, reason });
}

/** Đổi số tiền của khoản chưa lập hóa đơn (vd. giữ % phí khi hủy muộn). Đã lập hóa đơn → chứng từ điều chỉnh. */
export function rechargeRow(ctx: AppContext, actor: Actor, chargeId: string, amount: number, reason: string, kind?: ChargeKind, name?: string): void {
  const c = ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', chargeId);
  if (!c || c.voided) return;
  if (amount === c.amount && !kind) return;
  if (c.invoice_id) {
    const inv = ctx.db.get<Row>('SELECT * FROM invoices WHERE id = ?', c.invoice_id)!;
    if (!inv.voided && amount !== c.amount) adjustRow(ctx, actor, inv.id, amount - c.amount, `${reason} (${c.code})`, null);
    return;
  }
  if (amount <= 0) return voidChargeRow(ctx, actor, chargeId, reason);
  ctx.db.run('UPDATE charges SET amount = ?, unit_price = ?, qty = 1, kind = ?, name = ? WHERE id = ?', amount, amount, kind ?? c.kind, name ?? c.name, chargeId);
  ctx.audit(actor, 'charge.reprice', 'charge', chargeId, { code: c.code, before: c.amount, after: amount, reason });
}

// ---------- ca thu ngân

function openShiftOf(ctx: AppContext, userId: string): Row | undefined {
  return ctx.db.get<Row>("SELECT * FROM shifts WHERE user_id = ? AND status = 'open'", userId);
}

/** Ca đang mở của người thu; cài đặt bắt buộc ca mà chưa mở thì chặn (BR-C01). Cấn trừ cọc không qua ca. */
export function shiftFor(ctx: AppContext, actor: Actor, method: LedgerMethod): string | null {
  if (method === 'deposit') return null;
  const r = openShiftOf(ctx, actor.userId);
  if (r) return r.id;
  if (getShop(ctx).requireShift) throw conflict('NO_SHIFT', 'Chưa mở ca thu ngân. Mở ca trước khi thu tiền');
  return null;
}

export function shiftDto(ctx: AppContext, r: Row): ShiftDto {
  const pays = ctx.db.all<Row>('SELECT kind, method, amount FROM payments WHERE shift_id = ?', r.id);
  const byMethod: Record<PayMethod, number> = { cash: 0, transfer: 0, card: 0 };
  let received = 0;
  let paidOut = 0;
  let deposits = 0;
  for (const p of pays) {
    const out = p.kind === 'refund' || p.kind === 'deposit_out';
    if (p.method in byMethod) byMethod[p.method as PayMethod] += out ? -p.amount : p.amount;
    if (out) paidOut += p.amount;
    else received += p.amount;
    if (p.kind === 'deposit_in') deposits += p.amount;
  }
  const expectedCash = r.status === 'closed' && r.expected_cash != null ? r.expected_cash : r.opening_cash + byMethod.cash;
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.full_name ?? '',
    status: r.status,
    openedAt: r.opened_at,
    closedAt: r.closed_at,
    openingCash: r.opening_cash,
    byMethod,
    received,
    paidOut,
    deposits,
    count: pays.length,
    expectedCash,
    countedCash: r.counted_cash,
    diff: r.counted_cash == null ? null : r.counted_cash - expectedCash,
    note: r.note,
  };
}

const SHIFT_SQL = 'SELECT sh.*, u.full_name FROM shifts sh LEFT JOIN users u ON u.id = sh.user_id';

export function myShift(ctx: AppContext, actor: Actor): ShiftDto | null {
  const r = ctx.db.get<Row>(`${SHIFT_SQL} WHERE sh.user_id = ? AND sh.status = 'open'`, actor.userId);
  return r ? shiftDto(ctx, r) : null;
}

export function openShift(ctx: AppContext, actor: Actor, i: z.infer<typeof OpenShiftInput>): ShiftDto {
  requirePerm(actor, 'shift.own');
  const id = uuidv7();
  ctx.db.tx(() => {
    if (openShiftOf(ctx, actor.userId)) throw conflict('SHIFT_OPEN', 'Bạn đang có ca chưa đóng');
    ctx.db.run('INSERT INTO shifts(id, user_id, status, opening_cash, note, opened_at) VALUES (?,?,?,?,?,?)', id, actor.userId, 'open', i.openingCash, i.note, ctx.now());
    ctx.audit(actor, 'shift.open', 'shift', id, i);
  });
  return shiftDto(ctx, ctx.db.get<Row>(`${SHIFT_SQL} WHERE sh.id = ?`, id)!);
}

/** Đóng ca: đếm tiền mặt thực tế so với tiền mặt phải có (đầu ca + thu − chi tiền mặt) → chênh lệch (BR-C02). */
export function closeShift(ctx: AppContext, actor: Actor, shiftId: string, i: z.infer<typeof CloseShiftInput>): ShiftDto {
  ctx.db.tx(() => {
    const r = ctx.db.get<Row>(`${SHIFT_SQL} WHERE sh.id = ?`, shiftId);
    if (!r) throw notFound('Ca');
    if (r.user_id === actor.userId) requirePerm(actor, 'shift.own');
    else requirePerm(actor, 'shift.all');
    if (r.status !== 'open') throw conflict('SHIFT_CLOSED', 'Ca đã đóng');
    const dto = shiftDto(ctx, r);
    ctx.db.run("UPDATE shifts SET status = 'closed', counted_cash = ?, expected_cash = ?, note = ?, closed_at = ?, closed_by = ? WHERE id = ?", i.countedCash, dto.expectedCash, i.note, ctx.now(), actor.userId, shiftId);
    ctx.audit(actor, 'shift.close', 'shift', shiftId, { expected: dto.expectedCash, counted: i.countedCash, diff: i.countedCash - dto.expectedCash });
  });
  return shiftDto(ctx, ctx.db.get<Row>(`${SHIFT_SQL} WHERE sh.id = ?`, shiftId)!);
}

export function listShifts(ctx: AppContext, actor: Actor, from: string, to: string): ShiftDto[] {
  const all = roleCan(actor.role, 'shift.all') || roleCan(actor.role, 'report.view');
  if (!all) requirePerm(actor, 'shift.own');
  const [start, end] = dayRange(ctx, from, to);
  return ctx.db
    .all<Row>(`${SHIFT_SQL} WHERE (sh.opened_at >= ? AND sh.opened_at < ? OR sh.status = 'open') ${all ? '' : 'AND sh.user_id = ?'} ORDER BY sh.opened_at DESC`, start, end, ...(all ? [] : [actor.userId]))
    .map((r) => shiftDto(ctx, r));
}

// ---------- sổ tiền

export type LedgerKind = 'payment' | 'refund' | 'deposit_in' | 'deposit_out';

/** Ghi một dòng sổ tiền (trong transaction gọi ngoài). Trùng clientKey thì bỏ qua (BR-M06). */
export function record(
  ctx: AppContext,
  actor: Actor,
  p: { clientKey: string | null; kind: LedgerKind; method: LedgerMethod; amount: number; invoiceId?: string | null; contractId?: string | null; accountType?: AccountType | null; accountId?: string | null; note?: string },
): string | null {
  if (p.amount <= 0) return null;
  if (p.clientKey && ctx.db.get('SELECT 1 FROM payments WHERE client_key = ?', p.clientKey)) return null;
  const out = p.kind === 'refund' || p.kind === 'deposit_out';
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO payments(id, code, client_key, kind, method, amount, invoice_id, contract_id, account_type, account_id, note, shift_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    newCode(ctx, out ? 'PC' : 'PT'),
    p.clientKey,
    p.kind,
    p.method,
    p.amount,
    p.invoiceId ?? null,
    p.contractId ?? null,
    p.accountType ?? null,
    p.accountId ?? null,
    p.note ?? '',
    shiftFor(ctx, actor, p.method),
    actor.userId,
    ctx.now(),
  );
  ctx.audit(actor, `money.${p.kind}`, p.invoiceId ? 'invoice' : 'contract', p.invoiceId ?? p.contractId ?? null, { method: p.method, amount: p.amount, note: p.note });
  return id;
}

// ---------- hóa đơn

export interface Totals {
  total: number;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  overdue: boolean;
}

export function totalsOf(ctx: AppContext, inv: Row, day = today(ctx)): Totals {
  const adj = ctx.db.get<Row>('SELECT COALESCE(SUM(amount),0) AS n FROM invoice_adjustments WHERE invoice_id = ?', inv.id)!.n as number;
  const total = inv.subtotal - inv.discount + adj;
  const paid = ctx.db.get<Row>("SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END),0) AS n FROM payments WHERE invoice_id = ? AND kind IN ('payment','refund')", inv.id)!.n as number;
  const balance = inv.voided ? 0 : total - paid;
  const status: InvoiceStatus = inv.voided ? 'void' : balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  return { total, paid, balance, status, overdue: !inv.voided && balance > 0 && inv.due_date < day };
}

function rowDto(ctx: AppContext, r: Row, day: string): InvoiceRowDto {
  const t = totalsOf(ctx, r, day);
  const contract = r.contract_id ? ctx.db.get<Row>('SELECT code FROM contracts WHERE id = ?', r.contract_id) : null;
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    accountType: r.account_type,
    accountId: r.account_id,
    accountName: r.account_name,
    period: r.period ?? '',
    contractCode: contract?.code ?? '',
    issuedOn: r.issued_on,
    dueDate: r.due_date,
    total: t.total,
    paid: t.paid,
    balance: t.balance,
    status: t.status,
    overdue: t.overdue,
    createdAt: r.created_at,
  };
}

export function ledgerRows(ctx: AppContext, where: string, ...params: string[]): LedgerDto[] {
  return ctx.db
    .all<Row>(`SELECT p.*, u.full_name AS user_name, i.code AS invoice_code FROM payments p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN invoices i ON i.id = p.invoice_id WHERE ${where} ORDER BY p.created_at, p.code`, ...params)
    .map((p) => ({ id: p.id, code: p.code, kind: p.kind, method: p.method, amount: p.amount, note: p.note, invoiceId: p.invoice_id, invoiceCode: p.invoice_code ?? '', userName: p.user_name ?? '', createdAt: p.created_at }));
}

export function invoiceDto(ctx: AppContext, r: Row): InvoiceDto {
  const acc = (() => {
    try {
      return accountOf(ctx, r.account_type, r.account_id);
    } catch {
      return null;
    }
  })();
  return {
    ...rowDto(ctx, r, today(ctx)),
    lines: JSON.parse(r.lines_json) as InvoiceLineDto[],
    subtotal: r.subtotal,
    discount: r.discount,
    discountReason: r.discount_reason,
    adjustments: ctx.db
      .all<Row>('SELECT a.*, u.full_name FROM invoice_adjustments a LEFT JOIN users u ON u.id = a.created_by WHERE a.invoice_id = ? ORDER BY a.created_at', r.id)
      .map((a) => ({ id: a.id, code: a.code, amount: a.amount, reason: a.reason, userName: a.full_name ?? '', createdAt: a.created_at })),
    payments: ledgerRows(ctx, 'p.invoice_id = ?', r.id),
    voidReason: r.void_reason,
    note: r.note,
    createdBy: userName(ctx, r.created_by),
    customerPhone: acc?.phone ?? '',
    customerTaxCode: acc?.taxCode ?? '',
    customerAddress: acc?.address ?? '',
  };
}

export function loadInvoice(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM invoices WHERE id = ?', id);
  if (!r) throw notFound('Hóa đơn');
  return r;
}

export function getInvoice(ctx: AppContext, actor: Actor, id: string): InvoiceDto {
  if (!roleCan(actor.role, 'payment.process') && !roleCan(actor.role, 'report.view')) requirePerm(actor, 'payment.process');
  return invoiceDto(ctx, loadInvoice(ctx, id));
}

/**
 * Lập hóa đơn từ các khoản chưa lập của cùng một tài khoản (tầng thấp, trong transaction) — BR-M01.
 * Hóa đơn chụp các dòng (lines_json); khoản đã lập không sửa được, chỉ điều chỉnh bằng chứng từ.
 */
export function issueInvoice(
  ctx: AppContext,
  actor: Actor,
  p: { clientKey: string | null; kind: InvoiceKind; accountType: AccountType; accountId: string; chargeIds: string[]; discount?: number; discountReason?: string; note?: string; contractId?: string | null; period?: string | null; dueDays?: number },
): string {
  const discount = p.discount ?? 0;
  if (discount > 0) {
    requirePerm(actor, 'payment.discount');
    if ((p.discountReason ?? '').trim().length < 3) throw badRequest('Nhập lý do giảm giá (tối thiểu 3 ký tự)');
  }
  const ids = [...new Set(p.chargeIds)];
  const rows = ids.map((id) => ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', id));
  const lines: InvoiceLineDto[] = [];
  for (const c of rows) {
    if (!c) throw notFound('Khoản phát sinh');
    if (c.voided) throw conflict('CHARGE_VOID', `Khoản ${c.code} đã hủy`);
    if (c.invoice_id) throw conflict('CHARGE_BILLED', `Khoản ${c.code} đã lập hóa đơn`);
    if (c.account_type !== p.accountType || c.account_id !== p.accountId) throw badRequest(`Khoản ${c.code} không thuộc khách này`);
    lines.push({ chargeId: c.id, kind: c.kind, name: c.name, detail: c.detail, qty: c.qty, unitPrice: c.unit_price, amount: c.amount });
  }
  const subtotal = lines.reduce((n, l) => n + l.amount, 0);
  if (discount > subtotal) throw badRequest('Giảm giá vượt quá số tiền');
  const acc = accountOf(ctx, p.accountType, p.accountId);
  const id = uuidv7();
  const issued = today(ctx);
  ctx.db.run(
    `INSERT INTO invoices(id, code, client_key, kind, account_type, account_id, account_name, contract_id, period, issued_on, due_date, lines_json, subtotal, discount, discount_reason, note, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    newCode(ctx, 'HD'),
    p.clientKey,
    p.kind,
    p.accountType,
    p.accountId,
    acc.name,
    p.contractId ?? null,
    p.period ?? null,
    issued,
    addDays(issued, p.dueDays ?? getPolicy(ctx).invoiceDueDays),
    JSON.stringify(lines),
    subtotal,
    discount,
    discount > 0 ? (p.discountReason ?? '').trim() : '',
    p.note ?? '',
    actor.userId,
    ctx.now(),
  );
  for (const c of ids) ctx.db.run('UPDATE charges SET invoice_id = ? WHERE id = ?', id, c);
  ctx.audit(actor, 'invoice.create', 'invoice', id, { kind: p.kind, account: acc.name, subtotal, discount, discountReason: p.discountReason ?? '' });
  return id;
}

/** Lập hóa đơn (giao diện) + thu ngay nếu có. clientKey chống lập trùng (BR-M06). */
export function createInvoice(ctx: AppContext, actor: Actor, i: z.infer<typeof InvoiceCreateInput>): InvoiceDto {
  requirePerm(actor, 'payment.process');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM invoices WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    id = issueInvoice(ctx, actor, { clientKey: i.clientKey, kind: 'sale', accountType: i.accountType, accountId: i.accountId, chargeIds: i.chargeIds, discount: i.discount, discountReason: i.discountReason, note: i.note });
    if (i.pay.amount > 0) payRow(ctx, actor, id, { clientKey: `${i.clientKey}:pay`, method: i.pay.method, amount: i.pay.amount, note: '' });
  });
  ctx.notify('money');
  return invoiceDto(ctx, loadInvoice(ctx, id));
}

/** Thu tiền hóa đơn (tầng thấp): không thu quá số còn nợ (BR-M02). */
export function payRow(ctx: AppContext, actor: Actor, invoiceId: string, p: { clientKey: string; method: LedgerMethod; amount: number; note: string }): void {
  if (ctx.db.get('SELECT 1 FROM payments WHERE client_key = ?', p.clientKey)) return;
  const inv = loadInvoice(ctx, invoiceId);
  if (inv.voided) throw conflict('INVOICE_VOID', 'Hóa đơn đã hủy');
  const t = totalsOf(ctx, inv);
  if (p.amount > t.balance) throw badRequest(`Số tiền vượt số còn nợ (${t.balance.toLocaleString('vi-VN')}đ)`);
  record(ctx, actor, { clientKey: p.clientKey, kind: 'payment', method: p.method, amount: p.amount, invoiceId, contractId: inv.contract_id, accountType: inv.account_type, accountId: inv.account_id, note: p.note });
}

export function pay(ctx: AppContext, actor: Actor, invoiceId: string, i: z.infer<typeof PaymentInput>): InvoiceDto {
  requirePerm(actor, 'payment.process');
  ctx.db.tx(() => payRow(ctx, actor, invoiceId, i));
  ctx.notify('money');
  return invoiceDto(ctx, loadInvoice(ctx, invoiceId));
}

/** Hoàn tiền đã thu của hóa đơn (BR-M05): không vượt số đã thu. */
export function refundRow(ctx: AppContext, actor: Actor, invoiceId: string, p: { clientKey: string; method: PayMethod; amount: number; reason: string }): void {
  if (ctx.db.get('SELECT 1 FROM payments WHERE client_key = ?', p.clientKey)) return;
  const inv = loadInvoice(ctx, invoiceId);
  const t = totalsOf(ctx, inv);
  if (p.amount > t.paid) throw badRequest(`Số hoàn vượt số đã thu (${t.paid.toLocaleString('vi-VN')}đ)`);
  record(ctx, actor, { clientKey: p.clientKey, kind: 'refund', method: p.method, amount: p.amount, invoiceId, contractId: inv.contract_id, accountType: inv.account_type, accountId: inv.account_id, note: p.reason });
}

export function refund(ctx: AppContext, actor: Actor, invoiceId: string, i: z.infer<typeof RefundInput>): InvoiceDto {
  requirePerm(actor, 'payment.refund');
  ctx.db.tx(() => refundRow(ctx, actor, invoiceId, i));
  ctx.notify('money');
  return invoiceDto(ctx, loadInvoice(ctx, invoiceId));
}

/** Chứng từ điều chỉnh (tầng thấp) — BR-M04. */
export function adjustRow(ctx: AppContext, actor: Actor, invoiceId: string, amount: number, reason: string, clientKey: string | null): void {
  if (clientKey && ctx.db.get('SELECT 1 FROM invoice_adjustments WHERE client_key = ?', clientKey)) return;
  const inv = loadInvoice(ctx, invoiceId);
  if (inv.voided) throw conflict('INVOICE_VOID', 'Hóa đơn đã hủy');
  const t = totalsOf(ctx, inv);
  if (t.total + amount < 0) throw badRequest('Điều chỉnh làm tổng hóa đơn âm');
  const id = uuidv7();
  ctx.db.run('INSERT INTO invoice_adjustments(id, code, client_key, invoice_id, amount, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', id, newCode(ctx, 'DC'), clientKey, invoiceId, amount, reason, actor.userId, ctx.now());
  ctx.audit(actor, 'invoice.adjust', 'invoice', invoiceId, { code: inv.code, amount, reason, totalBefore: t.total });
}

export function adjust(ctx: AppContext, actor: Actor, invoiceId: string, i: z.infer<typeof AdjustInput>): InvoiceDto {
  requirePerm(actor, 'invoice.adjust');
  ctx.db.tx(() => adjustRow(ctx, actor, invoiceId, i.amount, i.reason, i.clientKey));
  ctx.notify('money');
  return invoiceDto(ctx, loadInvoice(ctx, invoiceId));
}

/** Hủy hóa đơn chưa thu đồng nào: các khoản trở về "chưa lập hóa đơn" (BR-M04). */
export function voidInvoice(ctx: AppContext, actor: Actor, invoiceId: string, reason: string): InvoiceDto {
  requirePerm(actor, 'invoice.adjust');
  ctx.db.tx(() => {
    const inv = loadInvoice(ctx, invoiceId);
    if (inv.voided) return;
    const t = totalsOf(ctx, inv);
    if (t.paid !== 0 || ctx.db.get("SELECT 1 FROM payments WHERE invoice_id = ? AND kind = 'payment'", invoiceId)) throw conflict('INVOICE_PAID', 'Hóa đơn đã thu tiền, hoàn tiền rồi điều chỉnh thay vì hủy');
    if (inv.kind === 'plan') throw conflict('INVOICE_PLAN', 'Hóa đơn bán gói: hủy gói thay vì hủy hóa đơn');
    ctx.db.run('UPDATE invoices SET voided = 1, void_reason = ? WHERE id = ?', reason, invoiceId);
    ctx.db.run('UPDATE charges SET invoice_id = NULL WHERE invoice_id = ?', invoiceId);
    ctx.audit(actor, 'invoice.void', 'invoice', invoiceId, { code: inv.code, total: t.total, reason });
  });
  ctx.notify('money');
  return invoiceDto(ctx, loadInvoice(ctx, invoiceId));
}

export function listInvoices(ctx: AppContext, actor: Actor, q: z.infer<typeof InvoiceQuery>): InvoiceRowDto[] {
  if (!roleCan(actor.role, 'report.view')) requirePerm(actor, 'payment.process');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.from || q.to) {
    const [s, e] = dayRange(ctx, q.from || q.to, q.to || q.from);
    where.push('created_at >= ? AND created_at < ?');
    params.push(s, e);
  }
  if (q.kind) {
    where.push('kind = ?');
    params.push(q.kind);
  }
  if (q.accountId) {
    where.push('account_id = ?');
    params.push(q.accountId);
  }
  if (q.q) {
    where.push('(code LIKE ? OR account_name LIKE ? OR period = ?)');
    params.push(like(q.q), like(q.q), q.q);
  }
  const day = today(ctx);
  const rows = ctx.db.all<Row>(`SELECT * FROM invoices ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 1000`, ...params).map((r) => rowDto(ctx, r, day));
  if (!q.status) return rows;
  if (q.status === 'open') return rows.filter((r) => r.balance > 0);
  if (q.status === 'overdue') return rows.filter((r) => r.overdue);
  return rows.filter((r) => r.status === q.status);
}

/** Nợ còn lại của một tài khoản (các hóa đơn còn hiệu lực). */
export function debtOf(ctx: AppContext, type: AccountType, id: string, contractId?: string): { debt: number; overdue: number } {
  const day = today(ctx);
  let debt = 0;
  let overdue = 0;
  const rows = contractId
    ? ctx.db.all<Row>('SELECT * FROM invoices WHERE contract_id = ? AND voided = 0', contractId)
    : ctx.db.all<Row>('SELECT * FROM invoices WHERE account_type = ? AND account_id = ? AND voided = 0', type, id);
  for (const r of rows) {
    const t = totalsOf(ctx, r, day);
    if (t.balance > 0) {
      debt += t.balance;
      if (t.overdue) overdue += t.balance;
    }
  }
  return { debt, overdue };
}

/** Công nợ theo khách: hóa đơn còn nợ + khoản chưa lập hóa đơn (BR-M02). */
export function listDebts(ctx: AppContext, actor: Actor, q: string): DebtRowDto[] {
  if (!roleCan(actor.role, 'report.view')) requirePerm(actor, 'payment.process');
  const day = today(ctx);
  const map = new Map<string, DebtRowDto>();
  const get = (type: AccountType, id: string, name: string) => {
    const k = `${type}:${id}`;
    let d = map.get(k);
    if (!d) {
      let phone = '';
      try {
        phone = accountOf(ctx, type, id).phone;
      } catch {
        /* đã xóa */
      }
      d = { accountType: type, accountId: id, accountName: name, phone, invoices: 0, debt: 0, overdue: 0, oldestDue: '', openCharges: 0 };
      map.set(k, d);
    }
    return d;
  };
  for (const r of ctx.db.all<Row>('SELECT * FROM invoices WHERE voided = 0')) {
    const t = totalsOf(ctx, r, day);
    if (t.balance <= 0) continue;
    const d = get(r.account_type, r.account_id, r.account_name);
    d.invoices++;
    d.debt += t.balance;
    if (t.overdue) d.overdue += t.balance;
    if (!d.oldestDue || r.due_date < d.oldestDue) d.oldestDue = r.due_date;
  }
  const open = ctx.db.all<Row>(
    `SELECT c.account_type, c.account_id, SUM(c.amount) AS n, COALESCE(m.name, co.name, '') AS name FROM charges c
     LEFT JOIN members m ON c.account_type = 'member' AND m.id = c.account_id LEFT JOIN companies co ON c.account_type = 'company' AND co.id = c.account_id
     WHERE c.invoice_id IS NULL AND c.voided = 0 GROUP BY c.account_type, c.account_id`,
  );
  for (const r of open) if (r.n > 0) get(r.account_type, r.account_id, r.name).openCharges += r.n;
  const nq = normalizeSearch(q);
  return [...map.values()].filter((d) => !nq || normalizeSearch(d.accountName).includes(nq) || d.phone.includes(q)).sort((a, b) => b.overdue - a.overdue || b.debt + b.openCharges - (a.debt + a.openCharges));
}
