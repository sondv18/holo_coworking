// SPDX-License-Identifier: GPL-3.0-or-later
// Danh mục: không gian (chỗ linh hoạt, chỗ cố định, văn phòng riêng, phòng họp), gói thuê, dịch vụ (BR-S).
import type { z } from 'zod';
import type { PlanDto, PlanInput, PlanSnapshot, ServiceDto, ServiceInput, SpaceDto, SpaceInput, SpaceKind } from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { today } from './common.ts';

// ---------- không gian

/** Tình trạng hiện tại của không gian: đang dùng, người giữ, đang bảo trì. */
export function spaceState(ctx: AppContext, s: Row, now = ctx.now(), day = today(ctx)): { inUse: number; holder: string; maintenance: boolean } {
  const maintenance = !!ctx.db.get('SELECT 1 FROM space_blocks WHERE space_id = ? AND removed = 0 AND start_at <= ? AND end_at > ?', s.id, now, now);
  const kind = s.kind as SpaceKind;
  if (kind === 'hot_desk' || kind === 'fixed_desk') {
    const r = ctx.db.get<Row>("SELECT COUNT(*) AS n, COALESCE(SUM(guests),0) AS g FROM visits WHERE space_id = ? AND status = 'in'", s.id)!;
    let holder = '';
    if (kind === 'fixed_desk') {
      const h = ctx.db.get<Row>(
        'SELECT m.name FROM subscriptions su JOIN members m ON m.id = su.member_id WHERE su.seat_space_id = ? AND su.cancelled_at IS NULL AND su.start_day <= ? AND su.end_day >= ? LIMIT 1',
        s.id,
        day,
        day,
      );
      holder = h?.name ?? '';
    }
    return { inUse: (r.n as number) + (r.g as number), holder, maintenance };
  }
  if (kind === 'private_office') {
    const c = ctx.db.get<Row>(
      'SELECT co.name FROM contracts c JOIN companies co ON co.id = c.company_id WHERE c.space_id = ? AND c.start_day <= ? AND COALESCE(c.terminated_on, c.end_day) >= ? LIMIT 1',
      s.id,
      day,
      day,
    );
    return { inUse: c ? 1 : 0, holder: c?.name ?? '', maintenance };
  }
  const b = ctx.db.get<Row>(
    "SELECT customer_name FROM room_bookings WHERE space_id = ? AND (status = 'checked_in' OR (status = 'confirmed' AND start_at <= ? AND end_at > ?)) LIMIT 1",
    s.id,
    now,
    now,
  );
  return { inUse: b ? 1 : 0, holder: b?.customer_name ?? '', maintenance };
}

export function spaceDto(ctx: AppContext, r: Row): SpaceDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    floor: r.floor,
    capacity: r.capacity,
    areaM2: r.area_m2,
    amenities: r.amenities,
    priceHour: r.price_hour,
    priceDay: r.price_day,
    priceMonth: r.price_month,
    sort: r.sort,
    active: !!r.active,
    ...spaceState(ctx, r),
  };
}

export function loadSpace(ctx: AppContext, id: string): Row {
  const s = ctx.db.get<Row>('SELECT * FROM spaces WHERE id = ?', id);
  if (!s) throw notFound('Không gian');
  return s;
}

export function listSpaces(ctx: AppContext): SpaceDto[] {
  return ctx.db.all<Row>('SELECT * FROM spaces ORDER BY kind, sort, code').map((r) => spaceDto(ctx, r));
}

export function saveSpace(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof SpaceInput>): SpaceDto {
  requirePerm(actor, 'catalog.manage');
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM spaces WHERE code = ? AND id <> ?', i.code, sid);
    if (dup) throw conflict('DUP_CODE', 'Mã không gian đã dùng');
    if (id) {
      const cur = loadSpace(ctx, id);
      if (cur.kind !== i.kind && ctx.db.get('SELECT 1 FROM visits WHERE space_id = ? UNION SELECT 1 FROM room_bookings WHERE space_id = ? UNION SELECT 1 FROM contracts WHERE space_id = ? LIMIT 1', id, id, id))
        throw conflict('IN_USE', 'Không gian đã có dữ liệu sử dụng, không đổi loại được');
      ctx.db.run(
        'UPDATE spaces SET code=?, name=?, kind=?, floor=?, capacity=?, area_m2=?, amenities=?, price_hour=?, price_day=?, price_month=?, sort=?, active=?, updated_at=? WHERE id=?',
        i.code, i.name, i.kind, i.floor, i.capacity, i.areaM2, i.amenities, i.priceHour, i.priceDay, i.priceMonth, i.sort, i.active, now, id,
      );
      ctx.audit(actor, 'space.update', 'space', id, { before: { name: cur.name, priceHour: cur.price_hour, priceDay: cur.price_day, priceMonth: cur.price_month, capacity: cur.capacity }, after: i });
    } else {
      ctx.db.run(
        'INSERT INTO spaces(id, code, name, kind, floor, capacity, area_m2, amenities, price_hour, price_day, price_month, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        sid, i.code, i.name, i.kind, i.floor, i.capacity, i.areaM2, i.amenities, i.priceHour, i.priceDay, i.priceMonth, i.sort, i.active, now, now,
      );
      ctx.audit(actor, 'space.create', 'space', sid, i);
    }
  });
  ctx.notify('catalog', 'desk', 'rooms');
  return spaceDto(ctx, loadSpace(ctx, sid));
}

// ---------- gói thuê

export function planSnapshot(r: Row): PlanSnapshot {
  return {
    name: r.name,
    seat: r.seat,
    unit: r.unit,
    count: r.count,
    usage: r.usage,
    quota: r.quota,
    meetingMinutes: r.meeting_minutes,
    printPages: r.print_pages,
    guestPasses: r.guest_passes,
    price: r.price,
  };
}

function planDto(ctx: AppContext, r: Row): PlanDto {
  const sold = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM subscriptions WHERE plan_id = ?', r.id)!.n as number;
  return { id: r.id, ...planSnapshot(r), sort: r.sort, active: !!r.active, sold };
}

export function loadPlan(ctx: AppContext, id: string): Row {
  const p = ctx.db.get<Row>('SELECT * FROM plans WHERE id = ?', id);
  if (!p) throw notFound('Gói thuê');
  return p;
}

export function listPlans(ctx: AppContext): PlanDto[] {
  return ctx.db.all<Row>('SELECT * FROM plans ORDER BY sort, price').map((r) => planDto(ctx, r));
}

/** Sửa gói không đổi các gói đã bán (đã chốt plan_json) — BR-S02. */
export function savePlan(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof PlanInput>): PlanDto {
  requirePerm(actor, 'catalog.manage');
  const now = ctx.now();
  const pid = id ?? uuidv7();
  const quota = i.usage === 'unlimited' ? 0 : i.quota;
  ctx.db.tx(() => {
    if (id) {
      const cur = loadPlan(ctx, id);
      ctx.db.run(
        'UPDATE plans SET name=?, seat=?, unit=?, count=?, usage=?, quota=?, meeting_minutes=?, print_pages=?, guest_passes=?, price=?, sort=?, active=?, updated_at=? WHERE id=?',
        i.name, i.seat, i.unit, i.count, i.usage, quota, i.meetingMinutes, i.printPages, i.guestPasses, i.price, i.sort, i.active, now, id,
      );
      ctx.audit(actor, 'plan.update', 'plan', id, { before: planSnapshot(cur), after: i });
    } else {
      ctx.db.run(
        'INSERT INTO plans(id, name, seat, unit, count, usage, quota, meeting_minutes, print_pages, guest_passes, price, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        pid, i.name, i.seat, i.unit, i.count, i.usage, quota, i.meetingMinutes, i.printPages, i.guestPasses, i.price, i.sort, i.active, now, now,
      );
      ctx.audit(actor, 'plan.create', 'plan', pid, i);
    }
  });
  ctx.notify('catalog');
  return planDto(ctx, loadPlan(ctx, pid));
}

// ---------- dịch vụ

const serviceDto = (r: Row): ServiceDto => ({ id: r.id, name: r.name, kind: r.kind, unit: r.unit, price: r.price, sort: r.sort, active: !!r.active });

export function listServices(ctx: AppContext): ServiceDto[] {
  return ctx.db.all<Row>('SELECT * FROM services ORDER BY kind, sort, name').map(serviceDto);
}

export function saveService(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof ServiceInput>): ServiceDto {
  requirePerm(actor, 'catalog.manage');
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', id);
      if (!cur) throw notFound('Dịch vụ');
      ctx.db.run('UPDATE services SET name=?, kind=?, unit=?, price=?, sort=?, active=?, updated_at=? WHERE id=?', i.name, i.kind, i.unit, i.price, i.sort, i.active, now, id);
      ctx.audit(actor, 'service.update', 'service', id, { before: serviceDto(cur), after: i });
    } else {
      ctx.db.run('INSERT INTO services(id, name, kind, unit, price, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', sid, i.name, i.kind, i.unit, i.price, i.sort, i.active, now, now);
      ctx.audit(actor, 'service.create', 'service', sid, i);
    }
  });
  ctx.notify('catalog');
  return serviceDto(ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', sid)!);
}
