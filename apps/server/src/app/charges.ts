// SPDX-License-Identifier: GPL-3.0-or-later
// Dịch vụ phát sinh: in ấn (trừ trang in trong gói trước), đồ uống, nhận thư, khác; danh sách khoản phải
// thu theo trạng thái; hủy khoản chưa lập hóa đơn có lý do. Quy tắc BR-D.. ở docs/02-dac-ta.md.
import type { z } from 'zod';
import type { ChargeDto, ChargeInput, ChargeQuery } from '@coworking/shared';
import { splitQuota } from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, notFound } from '../core/errors.ts';
import { requirePerm } from './perm.ts';
import { accountOf, dayRange, like } from './common.ts';
import { addCharge, voidChargeRow } from './billing.ts';
import { leftOf, subWithBalance, useQuota } from './subs.ts';

const SQL = `SELECT c.*, COALESCE(m.name, co.name, '') AS account_name, mm.name AS member_name, s.name AS space_name, i.code AS invoice_code, u.full_name AS user_name
  FROM charges c LEFT JOIN members m ON c.account_type = 'member' AND m.id = c.account_id LEFT JOIN companies co ON c.account_type = 'company' AND co.id = c.account_id
  LEFT JOIN members mm ON mm.id = c.member_id LEFT JOIN spaces s ON s.id = c.space_id LEFT JOIN invoices i ON i.id = c.invoice_id LEFT JOIN users u ON u.id = c.created_by`;

function dto(r: Row): ChargeDto {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    name: r.name,
    detail: r.detail,
    qty: r.qty,
    planQty: r.plan_qty,
    unitPrice: r.unit_price,
    amount: r.amount,
    accountType: r.account_type,
    accountId: r.account_id,
    accountName: r.account_name,
    memberName: r.member_name ?? '',
    spaceName: r.space_name ?? '',
    invoiceId: r.invoice_id,
    invoiceCode: r.invoice_code ?? '',
    voided: !!r.voided,
    voidReason: r.void_reason,
    note: r.note,
    userName: r.user_name ?? '',
    createdAt: r.created_at,
  };
}

export function getCharge(ctx: AppContext, id: string): ChargeDto {
  const r = ctx.db.get<Row>(`${SQL} WHERE c.id = ?`, id);
  if (!r) throw notFound('Khoản phát sinh');
  return dto(r);
}

/**
 * Ghi dịch vụ (BR-D01): in ấn trừ trang in còn trong gói của hội viên trước, phần vượt tính tiền; nhận thư
 * cho phép 0đ (chỉ ghi sổ). clientKey chống ghi trùng.
 */
export function addServiceCharge(ctx: AppContext, actor: Actor, i: z.infer<typeof ChargeInput>): ChargeDto {
  requirePerm(actor, 'charge.create');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM charges WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    accountOf(ctx, i.accountType, i.accountId);
    const memberId = i.memberId ?? (i.accountType === 'member' ? i.accountId : null);
    if (memberId) {
      const m = ctx.db.get<Row>('SELECT company_id FROM members WHERE id = ?', memberId);
      if (!m) throw notFound('Hội viên');
      if (i.accountType === 'company' && m.company_id !== i.accountId) throw badRequest('Hội viên không thuộc công ty này');
    }
    let planQty = 0;
    let subId: string | null = null;
    if (i.kind === 'print' && memberId) {
      const sub = subWithBalance(ctx, memberId, 'print');
      if (sub) {
        planQty = splitQuota(i.qty, leftOf(ctx, sub, 'print')).fromPlan;
        subId = sub.id;
      }
    }
    const billQty = i.qty - planQty;
    id = addCharge(ctx, actor, {
      clientKey: i.clientKey,
      accountType: i.accountType,
      accountId: i.accountId,
      memberId,
      kind: i.kind,
      name: i.name,
      detail: planQty ? `${i.qty} × (trừ gói ${planQty})` : '',
      qty: i.qty,
      planQty,
      unitPrice: i.unitPrice,
      amount: billQty * i.unitPrice,
      refType: 'service',
      refId: i.serviceId,
      note: i.note,
    });
    if (subId && planQty) useQuota(ctx, actor, subId, 'print', planQty, 'charge', id, i.name);
    ctx.audit(actor, 'charge.create', 'charge', id, { kind: i.kind, name: i.name, qty: i.qty, planQty, amount: billQty * i.unitPrice });
  });
  ctx.notify('money', 'subs');
  return getCharge(ctx, id);
}

export function voidCharge(ctx: AppContext, actor: Actor, id: string, reason: string): ChargeDto {
  requirePerm(actor, 'charge.void');
  ctx.db.tx(() => {
    const c = ctx.db.get<Row>('SELECT * FROM charges WHERE id = ?', id);
    if (!c) throw notFound('Khoản phát sinh');
    if (['plan', 'rent'].includes(c.kind)) throw badRequest('Khoản gói / tiền thuê: hủy gói hoặc điều chỉnh hợp đồng thay vì hủy khoản');
    // Khoản sinh tự động (vé ngày, khách, phòng họp, vượt giờ) vẫn hủy được khi miễn phí cho khách: bắt buộc lý do.
    voidChargeRow(ctx, actor, id, reason);
    // hoàn trang in đã trừ gói
    if (c.plan_qty > 0) {
      for (const u of ctx.db.all<Row>("SELECT sub_id, SUM(qty) AS n FROM sub_usage WHERE ref_type = 'charge' AND ref_id = ? GROUP BY sub_id", id)) if (u.n > 0) useQuota(ctx, actor, u.sub_id, 'print', -u.n, 'charge', id, `Hủy ${c.code}`);
    }
  });
  ctx.notify('money', 'subs');
  return getCharge(ctx, id);
}

export function listCharges(ctx: AppContext, actor: Actor, q: z.infer<typeof ChargeQuery>): ChargeDto[] {
  requirePerm(actor, 'charge.create');
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.status === 'open') where.push('c.invoice_id IS NULL AND c.voided = 0');
  else if (q.status === 'billed') where.push('c.invoice_id IS NOT NULL');
  else if (q.status === 'void') where.push('c.voided = 1');
  if (q.accountType && q.accountId) {
    where.push('c.account_type = ? AND c.account_id = ?');
    params.push(q.accountType, q.accountId);
  }
  if (q.from || q.to) {
    const [s, e] = dayRange(ctx, q.from || q.to, q.to || q.from);
    where.push('c.created_at >= ? AND c.created_at < ?');
    params.push(s, e);
  }
  if (q.q) {
    where.push('(c.code LIKE ? OR c.name LIKE ? OR m.name LIKE ? OR co.name LIKE ? OR mm.name LIKE ?)');
    params.push(like(q.q), like(q.q), like(q.q), like(q.q), like(q.q));
  }
  return ctx.db.all<Row>(`${SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.created_at DESC LIMIT 2000`, ...params).map(dto);
}
