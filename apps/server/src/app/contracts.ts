// SPDX-License-Identifier: GPL-3.0-or-later
// Hợp đồng văn phòng riêng: chống trùng văn phòng theo ngày, cọc, hóa đơn tháng chống trùng kỳ (tiền thuê
// tính theo ngày cho tháng lẻ + gộp khoản phát sinh của công ty), gia hạn / sửa thẻ truy cập, thanh lý
// (cấn trừ cọc, bồi thường, hoàn dư). Quy tắc BR-H.. ở docs/02-dac-ta.md.
import type { z } from 'zod';
import {
  daysOverlap,
  monthOf,
  periodCoverage,
  prorate,
  type ContractDto,
  type ContractEditInput,
  type ContractInput,
  type ContractPhase,
  type DepositInput,
  type GenerateResultDto,
  type InvoiceRowDto,
  type LedgerDto,
  type SettlementDto,
  type TerminateInput,
} from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { newCode, today } from './common.ts';
import { loadSpace } from './catalog.ts';
import { addCharge, adjustRow, debtOf, issueInvoice, ledgerRows, listInvoices, loadInvoice, payRow, record, totalsOf, voidChargeRow } from './billing.ts';

const effEnd = (c: Row) => (c.terminated_on as string | null) ?? (c.end_day as string);

export function depositHeld(ctx: AppContext, contractId: string): number {
  return ctx.db.get<Row>("SELECT COALESCE(SUM(CASE WHEN kind = 'deposit_in' THEN amount WHEN kind = 'deposit_out' THEN -amount ELSE 0 END),0) AS n FROM payments WHERE contract_id = ?", contractId)!.n as number;
}

function phaseOf(c: Row, day: string): ContractPhase {
  if (c.terminated_on) return 'terminated';
  if (day < c.start_day) return 'upcoming';
  if (day > c.end_day) return 'ended';
  return 'active';
}

const SQL = 'SELECT c.*, co.name AS company_name, s.name AS space_name FROM contracts c JOIN companies co ON co.id = c.company_id JOIN spaces s ON s.id = c.space_id';

function dto(ctx: AppContext, c: Row, day = today(ctx)): ContractDto {
  const last = ctx.db.get<Row>("SELECT MAX(period) AS p FROM charges WHERE contract_id = ? AND kind = 'rent' AND voided = 0 AND invoice_id IS NOT NULL", c.id)?.p as string | null;
  return {
    id: c.id,
    code: c.code,
    companyId: c.company_id,
    companyName: c.company_name,
    spaceId: c.space_id,
    spaceName: c.space_name,
    startDay: c.start_day,
    endDay: c.end_day,
    monthlyRent: c.monthly_rent,
    deposit: c.deposit,
    depositHeld: depositHeld(ctx, c.id),
    seats: c.seats,
    accessCards: c.access_cards,
    note: c.note,
    phase: phaseOf(c, day),
    terminatedOn: c.terminated_on,
    debt: debtOf(ctx, 'company', c.company_id, c.id).debt,
    lastPeriod: last ?? '',
    createdAt: c.created_at,
  };
}

function load(ctx: AppContext, id: string): Row {
  const c = ctx.db.get<Row>(`${SQL} WHERE c.id = ?`, id);
  if (!c) throw notFound('Hợp đồng');
  return c;
}

export function listContracts(ctx: AppContext, actor: Actor): ContractDto[] {
  requirePerm(actor, 'contract.manage');
  const day = today(ctx);
  return ctx.db.all<Row>(`${SQL} ORDER BY c.start_day DESC`).map((c) => dto(ctx, c, day));
}

export function getContract(ctx: AppContext, actor: Actor, id: string): ContractDto & { invoices: InvoiceRowDto[]; ledger: LedgerDto[] } {
  requirePerm(actor, 'contract.manage');
  const c = load(ctx, id);
  return {
    ...dto(ctx, c),
    invoices: listInvoices(ctx, actor, { q: '', status: '', kind: '', from: '', to: '', accountId: c.company_id }).filter((i) => i.contractCode === c.code),
    ledger: ledgerRows(ctx, "p.contract_id = ? AND p.kind IN ('deposit_in','deposit_out')", id),
  };
}

/** Văn phòng không có hai hợp đồng trùng ngày (BR-H01) — trong transaction. */
function assertOfficeFree(ctx: AppContext, spaceId: string, from: string, to: string, excludeId = ''): void {
  const sp = loadSpace(ctx, spaceId);
  if (sp.kind !== 'private_office') throw badRequest('Hợp đồng chỉ cho văn phòng riêng');
  for (const o of ctx.db.all<Row>('SELECT * FROM contracts WHERE space_id = ? AND id <> ?', spaceId, excludeId)) {
    if (daysOverlap(from, to, o.start_day, effEnd(o))) throw conflict('OFFICE_TAKEN', `${sp.name} đã có hợp đồng ${o.code} (${o.start_day} – ${effEnd(o)})`);
  }
}

export function createContract(ctx: AppContext, actor: Actor, i: z.infer<typeof ContractInput>): ContractDto {
  requirePerm(actor, 'contract.manage');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM contracts WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    if (i.endDay < i.startDay) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
    if (!ctx.db.get('SELECT 1 FROM companies WHERE id = ?', i.companyId)) throw notFound('Công ty');
    assertOfficeFree(ctx, i.spaceId, i.startDay, i.endDay);
    const sp = loadSpace(ctx, i.spaceId);
    if (i.seats > sp.capacity) throw badRequest(`${sp.name} tối đa ${sp.capacity} chỗ`);
    id = uuidv7();
    const now = ctx.now();
    const code = newCode(ctx, 'HDT');
    ctx.db.run(
      'INSERT INTO contracts(id, code, client_key, company_id, space_id, start_day, end_day, monthly_rent, deposit, seats, access_cards, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, code, i.clientKey, i.companyId, i.spaceId, i.startDay, i.endDay, i.monthlyRent, i.deposit, i.seats, i.accessCards, i.note, actor.userId, now, now,
    );
    ctx.audit(actor, 'contract.create', 'contract', id, { code, ...i, clientKey: undefined });
  });
  ctx.notify('catalog', 'money');
  return dto(ctx, load(ctx, id));
}

/** Gia hạn / rút ngắn ngày kết thúc, số chỗ, thẻ truy cập (BR-H04) — có lý do, ghi nhật ký. */
export function editContract(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ContractEditInput>): ContractDto {
  requirePerm(actor, 'contract.manage');
  ctx.db.tx(() => {
    const c = load(ctx, id);
    if (c.terminated_on) throw conflict('TERMINATED', 'Hợp đồng đã thanh lý');
    if (i.endDay < c.start_day) throw badRequest('Ngày kết thúc phải sau ngày bắt đầu');
    const billed = ctx.db.get<Row>("SELECT MAX(period) AS p FROM charges WHERE contract_id = ? AND kind = 'rent' AND voided = 0", id)?.p as string | null;
    if (billed && monthOf(i.endDay) < billed) throw conflict('BILLED', `Đã lập tiền thuê tới kỳ ${billed}; dùng thanh lý để kết thúc sớm`);
    assertOfficeFree(ctx, c.space_id, c.start_day, i.endDay, id);
    ctx.db.run('UPDATE contracts SET end_day = ?, seats = ?, access_cards = ?, note = ?, updated_at = ? WHERE id = ?', i.endDay, i.seats, i.accessCards, i.note, ctx.now(), id);
    ctx.audit(actor, 'contract.update', 'contract', id, { before: { endDay: c.end_day, seats: c.seats, accessCards: c.access_cards }, after: i });
  });
  ctx.notify('catalog');
  return dto(ctx, load(ctx, id));
}

/** Thu cọc (BR-H02). clientKey chống thu trùng. */
export function collectDeposit(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DepositInput>): ContractDto {
  requirePerm(actor, 'contract.manage');
  requirePerm(actor, 'payment.process');
  ctx.db.tx(() => {
    const c = load(ctx, id);
    if (c.terminated_on) throw conflict('TERMINATED', 'Hợp đồng đã thanh lý');
    record(ctx, actor, { clientKey: i.clientKey, kind: 'deposit_in', method: i.method, amount: i.amount, contractId: id, accountType: 'company', accountId: c.company_id, note: `Cọc hợp đồng ${c.code}` });
  });
  ctx.notify('money');
  return dto(ctx, load(ctx, id));
}

/** Tạo hóa đơn tháng cho một hợp đồng (trong transaction). Trả mã hóa đơn hoặc lý do bỏ qua. */
function monthlyFor(ctx: AppContext, actor: Actor, c: Row, period: string): { invoiceId: string } | { skip: string } {
  const cov = periodCoverage(period, c.start_day, effEnd(c));
  if (!cov) return { skip: 'Không hiệu lực trong kỳ' };
  if (ctx.db.get("SELECT 1 FROM invoices WHERE contract_id = ? AND period = ? AND kind = 'monthly' AND voided = 0", c.id, period)) return { skip: 'Đã có hóa đơn kỳ này' };
  let rent = ctx.db.get<Row>("SELECT * FROM charges WHERE contract_id = ? AND period = ? AND kind = 'rent' AND voided = 0", c.id, period);
  if (rent?.invoice_id) return { skip: 'Tiền thuê kỳ này đã lập hóa đơn' };
  if (!rent) {
    const p = prorate(c.monthly_rent, cov.from, cov.to);
    const seg = p.segs[0]!;
    const rid = addCharge(ctx, actor, {
      accountType: 'company',
      accountId: c.company_id,
      kind: 'rent',
      name: `Tiền thuê ${c.space_name}`,
      detail: `${c.code} · kỳ ${period} · ${cov.from} → ${cov.to}${seg.days === seg.monthDays ? '' : ` (${seg.days}/${seg.monthDays} ngày)`}`,
      qty: 1,
      unitPrice: p.amount,
      amount: p.amount,
      spaceId: c.space_id,
      refType: 'contract',
      refId: c.id,
      contractId: c.id,
      period,
    });
    rent = ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', rid)!;
  }
  // Gộp các khoản phát sinh chưa lập hóa đơn của công ty (in ấn, đồ uống, phòng họp…)
  const others = ctx.db.all<Row>("SELECT id FROM charges WHERE account_type = 'company' AND account_id = ? AND invoice_id IS NULL AND voided = 0 AND kind <> 'rent' AND created_at < ?", c.company_id, ctx.now() + 1).map((r) => r.id as string);
  const invoiceId = issueInvoice(ctx, actor, { clientKey: null, kind: 'monthly', accountType: 'company', accountId: c.company_id, chargeIds: [rent.id, ...others], contractId: c.id, period, note: `Hóa đơn tháng ${period} · ${c.code}` });
  return { invoiceId };
}

/** Lập hóa đơn tháng hàng loạt (BR-H03): mỗi hợp đồng mỗi kỳ một hóa đơn, chạy lại không tạo trùng. */
export function generateMonthly(ctx: AppContext, actor: Actor, period: string): GenerateResultDto {
  requirePerm(actor, 'contract.manage');
  requirePerm(actor, 'payment.process');
  const out: GenerateResultDto = { created: [], skipped: [] };
  ctx.db.tx(() => {
    for (const c of ctx.db.all<Row>(`${SQL} ORDER BY c.code`)) {
      const r = monthlyFor(ctx, actor, c, period);
      if ('skip' in r) {
        if (periodCoverage(period, c.start_day, effEnd(c))) out.skipped.push({ contractCode: c.code, reason: r.skip });
      } else {
        const inv = loadInvoice(ctx, r.invoiceId);
        out.created.push({ contractCode: c.code, invoiceCode: inv.code, total: totalsOf(ctx, inv).total });
      }
    }
    ctx.audit(actor, 'contract.generate', 'contract', null, { period, created: out.created.length, skipped: out.skipped.length });
  });
  ctx.notify('money');
  return out;
}

class Rollback extends Error {
  constructor(readonly result: SettlementDto) {
    super('rollback');
  }
}

/**
 * Thanh lý (BR-H05): kết thúc tại ngày `endDay`; tiền thuê đã lập vượt ngày kết thúc được điều chỉnh giảm,
 * bồi thường hư hỏng thành hóa đơn thanh lý; cọc cấn trừ vào nợ của hợp đồng (hóa đơn cũ trước), phần dư
 * hoàn cho công ty. `preview` chạy cùng mã rồi hoàn tác để xem trước.
 */
export function terminate(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TerminateInput>): SettlementDto {
  requirePerm(actor, 'contract.manage');
  if (!i.preview) requirePerm(actor, 'payment.process');
  try {
    const res = ctx.db.tx(() => {
      const c = load(ctx, id);
      if (c.terminated_on) throw conflict('TERMINATED', 'Hợp đồng đã thanh lý');
      if (i.endDay < c.start_day || i.endDay > c.end_day) throw badRequest('Ngày thanh lý phải trong thời hạn hợp đồng');
      // tiền thuê sau ngày kết thúc
      for (const r of ctx.db.all<Row>("SELECT * FROM charges WHERE contract_id = ? AND kind = 'rent' AND voided = 0", id)) {
        const cov = periodCoverage(r.period, c.start_day, i.endDay);
        const should = cov ? prorate(c.monthly_rent, cov.from, cov.to).amount : 0;
        if (should === r.amount) continue;
        if (!r.invoice_id) {
          voidChargeRow(ctx, actor, r.id, `Thanh lý ${c.code}`);
          continue;
        }
        const inv = loadInvoice(ctx, r.invoice_id);
        if (!inv.voided) adjustRow(ctx, actor, inv.id, should - r.amount, `Thanh lý ${c.code}: tiền thuê kỳ ${r.period} tính tới ${i.endDay}`, null);
      }
      let settlementId: string | null = null;
      if (i.damages > 0) {
        const dmg = addCharge(ctx, actor, { accountType: 'company', accountId: c.company_id, kind: 'damage', name: 'Bồi thường hư hỏng', detail: `${c.code} · ${i.reason}`, qty: 1, unitPrice: i.damages, amount: i.damages, spaceId: c.space_id, refType: 'contract', refId: id, contractId: id });
        settlementId = issueInvoice(ctx, actor, { clientKey: `${i.clientKey}:inv`, kind: 'settlement', accountType: 'company', accountId: c.company_id, chargeIds: [dmg], contractId: id, note: `Thanh lý ${c.code}`, dueDays: 0 });
      }
      const invoices = ctx.db.all<Row>('SELECT * FROM invoices WHERE contract_id = ? AND voided = 0 ORDER BY due_date, created_at', id);
      const debt = invoices.reduce((n, inv) => n + Math.max(0, totalsOf(ctx, inv).balance), 0);
      const held = depositHeld(ctx, id);
      let left = held;
      let applied = 0;
      for (const inv of invoices) {
        const bal = totalsOf(ctx, inv).balance;
        const use = Math.min(bal, left);
        if (use <= 0) continue;
        payRow(ctx, actor, inv.id, { clientKey: `${i.clientKey}:dep:${inv.id}`, method: 'deposit', amount: use, note: `Cấn trừ cọc ${c.code}` });
        left -= use;
        applied += use;
      }
      if (applied > 0) record(ctx, actor, { clientKey: `${i.clientKey}:apply`, kind: 'deposit_out', method: 'deposit', amount: applied, contractId: id, accountType: 'company', accountId: c.company_id, note: `Cấn trừ cọc vào công nợ ${c.code}` });
      if (left > 0) record(ctx, actor, { clientKey: `${i.clientKey}:refund`, kind: 'deposit_out', method: i.method, amount: left, contractId: id, accountType: 'company', accountId: c.company_id, note: `Hoàn cọc ${c.code}` });
      ctx.db.run('UPDATE contracts SET terminated_on = ?, terminate_reason = ?, updated_at = ? WHERE id = ?', i.endDay, i.reason, ctx.now(), id);
      ctx.audit(actor, 'contract.terminate', 'contract', id, { code: c.code, endDay: i.endDay, damages: i.damages, held, applied, refund: left, reason: i.reason });
      const result: SettlementDto = { endDay: i.endDay, debt, damages: i.damages, depositHeld: held, applied, refund: left, stillOwed: debt - applied, invoiceId: settlementId };
      if (i.preview) throw new Rollback(result);
      return result;
    });
    ctx.notify('money', 'catalog');
    return res;
  } catch (e) {
    if (e instanceof Rollback) return e.result;
    throw e;
  }
}
