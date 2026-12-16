// SPDX-License-Identifier: GPL-3.0-or-later
// Hàm dùng chung: sinh mã chứng từ, ngày nghiệp vụ, múi giờ, chính sách, tên tài khoản, khoảng ngày.
import { DEFAULT_POLICY, localDayStart, nextDay, type AccountType, type CoworkPolicy } from '@coworking/shared';
import type { AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, notFound } from '../core/errors.ts';
import { getShop, shopDay } from './shop.ts';

/** Số thứ tự tăng dần theo ngày cho một loại mã. Nằm trong transaction gọi ngoài. */
export function nextDailySeq(ctx: AppContext, scope: string, day: string): number {
  const key = `seq:${scope}:${day}`;
  const cur = Number(ctx.getMeta(key) ?? '0') + 1;
  ctx.setMeta(key, String(cur));
  return cur;
}

/** Mã hiển thị: tiền tố + yyMMdd + 4 số, vd HD2612160007. */
export function genCode(prefix: string, day: string, seq: number): string {
  return `${prefix}${day.slice(2).replace(/-/g, '')}${String(seq).padStart(4, '0')}`;
}

/** Mã chứng từ mới theo ngày của cơ sở (trong transaction). */
export function newCode(ctx: AppContext, prefix: string): string {
  const day = shopDay(ctx);
  return genCode(prefix, day, nextDailySeq(ctx, prefix, day));
}

export const shopTz = (ctx: AppContext) => getShop(ctx).timezone || undefined;
export const today = (ctx: AppContext) => shopDay(ctx);

export function getPolicy(ctx: AppContext): CoworkPolicy {
  return { ...DEFAULT_POLICY, ...ctx.getSetting<Partial<CoworkPolicy>>('policy', {}) };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** [đầu ngày from, đầu ngày sau to) theo múi giờ của cơ sở. */
export function dayRange(ctx: AppContext, from: string, to: string): [number, number] {
  if (!DAY_RE.test(from) || !DAY_RE.test(to)) throw badRequest('Ngày không hợp lệ');
  if (from > to) throw badRequest('Từ ngày phải trước đến ngày');
  const tz = shopTz(ctx);
  return [localDayStart(from, tz), localDayStart(nextDay(to), tz)];
}

export function userName(ctx: AppContext, id: string | null | undefined): string {
  if (!id) return '';
  return (ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', id)?.full_name as string) ?? '';
}

export interface AccountInfo {
  type: AccountType;
  id: string;
  name: string;
  phone: string;
  taxCode: string;
  address: string;
}

/** Thông tin tài khoản nhận hóa đơn (hội viên hoặc công ty). */
export function accountOf(ctx: AppContext, type: AccountType, id: string): AccountInfo {
  if (type === 'company') {
    const c = ctx.db.get<Row>('SELECT * FROM companies WHERE id = ?', id);
    if (!c) throw notFound('Công ty');
    return { type, id, name: c.name, phone: c.phone, taxCode: c.tax_code, address: c.address };
  }
  const m = ctx.db.get<Row>('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('Hội viên');
  return { type, id, name: m.name, phone: m.phone, taxCode: '', address: '' };
}

export const like = (q: string) => `%${q.replace(/[%_]/g, '')}%`;
