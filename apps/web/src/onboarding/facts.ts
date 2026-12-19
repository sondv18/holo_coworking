// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn của HOLO Coworking (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

const nonEmpty = (v: unknown): boolean | undefined => (Array.isArray(v) ? v.length > 0 : undefined);

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [shop, spaces, plans, members, subs, visits] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/shop')),
    safe(() => apiGet<unknown[]>('/spaces')),
    safe(() => apiGet<unknown[]>('/plans')),
    has('member.manage') ? safe(() => apiGet<unknown[]>('/members')) : undefined,
    has('member.manage') ? safe(() => apiGet<unknown[]>('/subs')) : undefined,
    // Lượt check-in: cả quá khứ (máy chủ lọc theo khoảng ngày, mặc định chỉ hôm nay)
    has('desk.view') ? safe(() => apiGet<unknown[]>('/visits?from=2000-01-01&to=2999-12-31')) : undefined,
  ]);
  const hasSpace = nonEmpty(spaces);
  const hasPlanOnly = nonEmpty(plans);
  return {
    shopInfo: shop ? !!(shop.phone?.trim() || shop.address?.trim()) : undefined,
    hasPlan: hasSpace === undefined || hasPlanOnly === undefined ? undefined : hasSpace && hasPlanOnly,
    hasMember: nonEmpty(members),
    hasSub: nonEmpty(subs),
    hasVisit: nonEmpty(visits),
  };
}
