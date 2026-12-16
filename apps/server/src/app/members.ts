// SPDX-License-Identifier: GPL-3.0-or-later
// Hội viên và công ty: tìm theo tên, số điện thoại, mã, mã số thuế; hội viên thuộc công ty (BR-H04).
import type { z } from 'zod';
import { normalizeSearch, type CompanyDto, type CompanyInput, type MemberDto, type MemberInput } from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { today } from './common.ts';
import { debtOf } from './billing.ts';

function memberDto(ctx: AppContext, r: Row, day: string): MemberDto {
  const subs = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM subscriptions WHERE member_id = ? AND cancelled_at IS NULL AND start_day <= ? AND end_day >= ?', r.id, day, day)!.n as number;
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    code: r.code,
    companyId: r.company_id,
    companyName: r.company_name ?? '',
    note: r.note,
    active: !!r.active,
    activeSubs: subs,
    inHouse: !!ctx.db.get("SELECT 1 FROM visits WHERE member_id = ? AND status = 'in'", r.id),
    debt: debtOf(ctx, 'member', r.id).debt,
    createdAt: r.created_at,
  };
}

const MEMBER_SQL = 'SELECT m.*, c.name AS company_name FROM members m LEFT JOIN companies c ON c.id = m.company_id';

export function listMembers(ctx: AppContext, actor: Actor, q: string, companyId = ''): MemberDto[] {
  requirePerm(actor, 'desk.view');
  const nq = normalizeSearch(q);
  const day = today(ctx);
  const rows = companyId
    ? ctx.db.all<Row>(`${MEMBER_SQL} WHERE m.company_id = ? ORDER BY m.name`, companyId)
    : ctx.db.all<Row>(`${MEMBER_SQL} WHERE m.search_text LIKE ? OR m.phone LIKE ? ORDER BY m.active DESC, m.name LIMIT 300`, `%${nq}%`, `%${q.replace(/[%_]/g, '')}%`);
  return rows.map((r) => memberDto(ctx, r, day));
}

export function getMember(ctx: AppContext, actor: Actor, id: string): MemberDto {
  requirePerm(actor, 'desk.view');
  const r = ctx.db.get<Row>(`${MEMBER_SQL} WHERE m.id = ?`, id);
  if (!r) throw notFound('Hội viên');
  return memberDto(ctx, r, today(ctx));
}

export function saveMember(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof MemberInput>): MemberDto {
  requirePerm(actor, 'member.manage');
  const now = ctx.now();
  const mid = id ?? uuidv7();
  const search = normalizeSearch(`${i.name} ${i.phone} ${i.code} ${i.email}`);
  ctx.db.tx(() => {
    if (i.companyId && !ctx.db.get('SELECT 1 FROM companies WHERE id = ?', i.companyId)) throw badRequest('Công ty không tồn tại');
    if (i.code && ctx.db.get('SELECT 1 FROM members WHERE code = ? AND id <> ?', i.code, mid)) throw conflict('DUP_CODE', 'Mã thẻ đã dùng cho hội viên khác');
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', id);
      if (!cur) throw notFound('Hội viên');
      ctx.db.run('UPDATE members SET name=?, phone=?, email=?, code=?, company_id=?, note=?, search_text=?, active=?, updated_at=? WHERE id=?', i.name, i.phone, i.email, i.code, i.companyId, i.note, search, i.active, now, id);
      ctx.audit(actor, 'member.update', 'member', id, { before: { name: cur.name, phone: cur.phone, companyId: cur.company_id, active: !!cur.active }, after: i });
    } else {
      ctx.db.run('INSERT INTO members(id, name, phone, email, code, company_id, note, search_text, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', mid, i.name, i.phone, i.email, i.code, i.companyId, i.note, search, i.active, now, now);
      ctx.audit(actor, 'member.create', 'member', mid, i);
    }
  });
  ctx.notify('desk');
  return getMember(ctx, actor, mid);
}

function companyDto(ctx: AppContext, r: Row): CompanyDto {
  return {
    id: r.id,
    name: r.name,
    taxCode: r.tax_code,
    contactName: r.contact_name,
    phone: r.phone,
    email: r.email,
    address: r.address,
    note: r.note,
    active: !!r.active,
    members: ctx.db.get<Row>('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1', r.id)!.n as number,
    debt: debtOf(ctx, 'company', r.id).debt,
    createdAt: r.created_at,
  };
}

export function listCompanies(ctx: AppContext, actor: Actor, q: string): CompanyDto[] {
  requirePerm(actor, 'desk.view');
  const nq = normalizeSearch(q);
  return ctx.db.all<Row>('SELECT * FROM companies WHERE search_text LIKE ? ORDER BY active DESC, name LIMIT 300', `%${nq}%`).map((r) => companyDto(ctx, r));
}

export function saveCompany(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof CompanyInput>): CompanyDto {
  requirePerm(actor, 'member.manage');
  const now = ctx.now();
  const cid = id ?? uuidv7();
  const search = normalizeSearch(`${i.name} ${i.taxCode} ${i.phone} ${i.contactName}`);
  ctx.db.tx(() => {
    if (i.taxCode && ctx.db.get('SELECT 1 FROM companies WHERE tax_code = ? AND id <> ?', i.taxCode, cid)) throw conflict('DUP_TAX', 'Mã số thuế đã có công ty khác');
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM companies WHERE id = ?', id);
      if (!cur) throw notFound('Công ty');
      ctx.db.run(
        'UPDATE companies SET name=?, tax_code=?, contact_name=?, phone=?, email=?, address=?, note=?, search_text=?, active=?, updated_at=? WHERE id=?',
        i.name, i.taxCode, i.contactName, i.phone, i.email, i.address, i.note, search, i.active, now, id,
      );
      ctx.audit(actor, 'company.update', 'company', id, { before: { name: cur.name, taxCode: cur.tax_code }, after: i });
    } else {
      ctx.db.run(
        'INSERT INTO companies(id, name, tax_code, contact_name, phone, email, address, note, search_text, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        cid, i.name, i.taxCode, i.contactName, i.phone, i.email, i.address, i.note, search, i.active, now, now,
      );
      ctx.audit(actor, 'company.create', 'company', cid, i);
    }
  });
  return companyDto(ctx, ctx.db.get<Row>('SELECT * FROM companies WHERE id = ?', cid)!);
}
