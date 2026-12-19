// SPDX-License-Identifier: GPL-3.0-or-later
// Tổng quan trong ngày: chỗ đang ngồi, chỗ cố định / văn phòng đã thuê, phòng họp, doanh thu và tiền thu,
// lịch phòng họp hôm nay, gói sắp hết hạn, công nợ (BR-R).
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { DashboardDto } from '@coworking/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtVnd } from '../lib/format.ts';
import { Card, Empty, Loading, PageHeader } from '../components/ui.tsx';
import { OnboardingChecklist } from '../onboarding/index.ts';
import { PhaseBadge, RoomStatusBadge, hhmmOf, useTz } from '../components/kit.tsx';

function Tile({ label, value, sub, to }: { label: string; value: string; sub?: string; to?: string }) {
  const body = (
    <div className="rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-300">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');

export default function Dashboard() {
  const tz = useTz();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<DashboardDto>('/dashboard'), refetchInterval: 60_000 });
  if (!q.data) return <Loading />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title={t('Tổng quan')} subtitle={fmtDate(d.today)} />
      <OnboardingChecklist />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={t('Chỗ linh hoạt đang ngồi')} value={`${d.deskInUse}/${d.deskCapacity}`} sub={pct(d.deskInUse, d.deskCapacity)} to="/desk" />
        <Tile label={t('Chỗ cố định đã thuê')} value={`${d.fixedTaken}/${d.fixedTotal}`} sub={pct(d.fixedTaken, d.fixedTotal)} />
        <Tile label={t('Văn phòng đã thuê')} value={`${d.officesTaken}/${d.officesTotal}`} sub={pct(d.officesTaken, d.officesTotal)} to="/contracts" />
        <Tile label={t('Phòng họp đang dùng')} value={`${d.roomsInUse}/${d.roomsTotal}`} to="/rooms" />
        <Tile label={t('Doanh thu hôm nay')} value={fmtVnd(d.revenueToday)} />
        <Tile label={t('Tiền thu hôm nay')} value={fmtVnd(d.collectedToday)} to="/shifts" />
        <Tile label={t('Gói đang hiệu lực')} value={String(d.activeSubs)} to="/subs" />
        <Tile label={t('Công nợ')} value={fmtVnd(d.debt)} sub={d.overdue ? t('Quá hạn {v}', { v: fmtVnd(d.overdue) }) : undefined} to="/invoices" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t('Phòng họp hôm nay')}>
          {d.bookingsToday.length === 0 ? (
            <Empty title={t('Không có lượt đặt')} />
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {d.bookingsToday.map((b) => (
                <div key={b.id} className="flex items-center gap-3 py-2">
                  <span className="w-24 tabular-nums">
                    {hhmmOf(b.start, tz)}–{hhmmOf(b.end, tz)}
                  </span>
                  <span className="w-28 font-medium">{b.spaceName}</span>
                  <span className="flex-1 truncate">{b.memberName || b.companyName || b.customerName}</span>
                  <RoomStatusBadge status={b.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card
          title={t('Gói sắp hết hạn')}
          actions={
            <Link className="text-sm text-brand-700 hover:underline" to="/subs?phase=expiring">
              {t('Xem tất cả')}
            </Link>
          }
        >
          {d.expiring.length === 0 ? (
            <Empty title={t('Không có gói cần gia hạn')} />
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {d.expiring.map((s) => (
                <div key={s.id} className="flex items-center gap-3 py-2">
                  <span className="flex-1 truncate font-medium">{s.memberName}</span>
                  <span className="flex-1 truncate">{s.plan.name}</span>
                  <span className="w-24">{fmtDate(s.endDay)}</span>
                  <PhaseBadge phase={s.phase} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      {d.openCharges > 0 && (
        <div className="text-sm text-slate-600">
          <Link className="text-brand-700 hover:underline" to="/charges">
            {t('Có {v} dịch vụ phát sinh chưa lập hóa đơn', { v: fmtVnd(d.openCharges) })}
          </Link>
        </div>
      )}
    </div>
  );
}
