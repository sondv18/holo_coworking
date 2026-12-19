// SPDX-License-Identifier: GPL-3.0-or-later
// Lễ tân: tình trạng khu chỗ ngồi, check-in theo gói (trừ lượt / giờ) hoặc vé ngày, khách đi cùng,
// check-out (tính vượt giờ), hủy lượt (BR-V).
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, UserPlus, Users } from 'lucide-react';
import { BALANCE_LABELS, SPACE_KIND_LABELS, fmtDuration, type FrontDeskDto, type MemberDto, type SubDto, type VisitDto } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { serverNow, useTick } from '../lib/clock.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from '../components/ui.tsx';
import { MemberSelect, ReasonModal, Table, Td } from '../components/kit.tsx';

type Tab = 'in' | 'today';

export default function Desk() {
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['desk'], queryFn: () => api.get<FrontDeskDto>('/desk'), refetchInterval: 30_000 });
  const [tab, setTab] = useState<Tab>('in');
  const [checkin, setCheckin] = useState(false);
  if (!q.data) return <Loading />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        tour="desk-header"
        title={t('Lễ tân')}
        subtitle={t('{n} người đang ngồi', { n: d.inHouse.length })}
        actions={
          can('desk.checkin') && (
            <Button onClick={() => setCheckin(true)}>
              <LogIn size={16} /> {t('Check-in')}
            </Button>
          )
        }
      />
      <div data-tour="desk-zones" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {d.zones.map((z) => {
          const full = z.inUse >= z.capacity;
          return (
            <div key={z.id} className={`rounded-xl border p-3 ${z.maintenance ? 'border-amber-300 bg-amber-50' : full ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{z.code}</span>
                <span className="text-xs text-slate-500">{t(SPACE_KIND_LABELS[z.kind])}</span>
              </div>
              <div className="truncate text-sm text-slate-600">{z.name}</div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                {z.inUse}/{z.capacity}
              </div>
              {z.holder && <div className="truncate text-xs text-slate-500">{z.holder}</div>}
              {z.maintenance && <Badge color="amber">{t('Bảo trì')}</Badge>}
            </div>
          );
        })}
      </div>
      <Tabs
        tour="desk-tabs"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'in', label: t('Đang ngồi') },
          { id: 'today', label: t('Lượt trong ngày') },
        ]}
      />
      {tab === 'in' ? <InHouse rows={d.inHouse} /> : <TodayVisits />}
      {checkin && <CheckinModal zones={d.zones} onClose={() => setCheckin(false)} />}
    </div>
  );
}

function InHouse({ rows }: { rows: VisitDto[] }) {
  useTick(30_000);
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [guests, setGuests] = useState<VisitDto | null>(null);
  const [voiding, setVoiding] = useState<VisitDto | null>(null);
  const out = useMutation({
    mutationFn: (v: VisitDto) => api.post<VisitDto>(`/visits/${v.id}/checkout`),
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: ['desk'] });
      toast(v.overMinutes > 0 ? t('Đã check-out, vượt {m} phút', { m: v.overMinutes }) : t('Đã check-out'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const voidM = useMutation({
    mutationFn: ({ v, reason }: { v: VisitDto; reason: string }) => api.post(`/visits/${v.id}/void`, { reason }),
    onSuccess: () => {
      setVoiding(null);
      void qc.invalidateQueries({ queryKey: ['desk'] });
      toast(t('Đã hủy lượt'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (rows.length === 0) return <Empty title={t('Chưa có ai check-in')} />;
  return (
    <>
      <Table head={[t('Mã'), t('Hội viên'), t('Chỗ ngồi'), t('Gói'), t('Vào lúc'), t('Đã ngồi'), t('Khách'), t('Phí'), '']}>
        {rows.map((v) => (
          <tr key={v.id}>
            <Td className="font-mono text-xs">{v.code}</Td>
            <Td>
              <div className="font-medium">{v.memberName}</div>
              <div className="text-xs text-slate-500">{[v.memberPhone, v.companyName].filter(Boolean).join(' · ')}</div>
            </Td>
            <Td>{v.spaceName}</Td>
            <Td>{v.subId ? `${v.planName} (${v.subCode})` : <Badge color="violet">{t('Vé ngày')}</Badge>}</Td>
            <Td>{fmtDateTime(v.checkinAt)}</Td>
            <Td className="tabular-nums">{fmtDuration(serverNow() - v.checkinAt, false)}</Td>
            <Td>{v.guests > 0 ? v.guests : ''}</Td>
            <Td className="tabular-nums">{v.fee ? fmtVnd(v.fee) : ''}</Td>
            <Td className="whitespace-nowrap text-right">
              {can('desk.checkin') && (
                <>
                  <Button size="xs" variant="ghost" onClick={() => setGuests(v)} title={t('Thêm khách đi cùng')}>
                    <Users size={14} />
                  </Button>
                  <Button size="xs" variant="outline" onClick={() => out.mutate(v)} loading={out.isPending && out.variables?.id === v.id}>
                    <LogOut size={14} /> {t('Check-out')}
                  </Button>
                </>
              )}
              {can('desk.void') && (
                <Button size="xs" variant="ghost" onClick={() => setVoiding(v)}>
                  {t('Hủy lượt')}
                </Button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {guests && <GuestModal v={guests} onClose={() => setGuests(null)} />}
      {voiding && (
        <ReasonModal title={t('Hủy lượt {c}', { c: voiding.code })} danger busy={voidM.isPending} onClose={() => setVoiding(null)} onSubmit={(reason) => voidM.mutate({ v: voiding, reason })}>
          <p className="text-sm text-slate-600">{t('Hoàn lại lượt / giờ đã trừ và hủy các khoản phí chưa lập hóa đơn của lượt này.')}</p>
        </ReasonModal>
      )}
    </>
  );
}

function TodayVisits() {
  const day = todayIso();
  const q = useQuery({ queryKey: ['visits', day], queryFn: () => api.get<VisitDto[]>(`/visits?from=${day}&to=${day}`) });
  if (!q.data) return <Loading />;
  if (q.data.length === 0) return <Empty title={t('Chưa có lượt nào hôm nay')} />;
  const label = { in: t('Đang ngồi'), out: t('Đã về'), void: t('Đã hủy') };
  return (
    <Table head={[t('Mã'), t('Hội viên'), t('Chỗ ngồi'), t('Gói'), t('Vào'), t('Ra'), t('Phút ngồi'), t('Phí'), t('Trạng thái')]}>
      {q.data.map((v) => (
        <tr key={v.id}>
          <Td className="font-mono text-xs">{v.code}</Td>
          <Td>{v.memberName}</Td>
          <Td>{v.spaceName}</Td>
          <Td>{v.subId ? v.subCode : t('Vé ngày')}</Td>
          <Td>{fmtDateTime(v.checkinAt)}</Td>
          <Td>{fmtDateTime(v.checkoutAt)}</Td>
          <Td className="tabular-nums">{v.deskMinutes || ''}</Td>
          <Td className="tabular-nums">{v.fee ? fmtVnd(v.fee) : ''}</Td>
          <Td>
            <Badge color={v.status === 'in' ? 'emerald' : v.status === 'void' ? 'red' : 'slate'}>{label[v.status]}</Badge>
          </Td>
        </tr>
      ))}
    </Table>
  );
}

function GuestModal({ v, onClose }: { v: VisitDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [key, resetKey] = useStableKey();
  const [n, setN] = useState(1);
  const [names, setNames] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/visits/${v.id}/guests`, { clientKey: key(), guests: n, guestNames: names }),
    onSuccess: () => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['desk'] });
      toast(t('Đã thêm khách'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Khách đi cùng {name}', { name: v.memberName })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending}>
          {t('Thêm khách')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Trừ lượt khách miễn phí trong gói trước; hết lượt thì tính phí khách theo chính sách.')}</p>
        <Field label={t('Số khách')}>
          <Input type="number" min={1} max={20} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} />
        </Field>
        <Field label={t('Tên khách')}>
          <Input value={names} onChange={(e) => setNames(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CheckinModal({ zones, onClose }: { zones: FrontDeskDto['zones']; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [key, resetKey] = useStableKey();
  const [memberId, setMemberId] = useState('');
  const [quick, setQuick] = useState<{ name: string; phone: string } | null>(null);
  const [subId, setSubId] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const [guests, setGuests] = useState(0);
  const [guestNames, setGuestNames] = useState('');
  const [note, setNote] = useState('');
  const seats = zones.filter((z) => (z.kind === 'hot_desk' || z.kind === 'fixed_desk') && !z.maintenance);
  const subs = useQuery({
    queryKey: ['subs', 'member', memberId],
    queryFn: () => api.get<SubDto[]>(`/subs?memberId=${memberId}&phase=active`),
    enabled: !!memberId,
  });
  const active = useMemo(() => subs.data ?? [], [subs.data]);
  const sub = active.find((s) => s.id === subId) ?? null;
  // Chọn sẵn gói đầu tiên; gói chỗ cố định thì chọn sẵn chỗ của gói
  useEffect(() => {
    if (!memberId) return;
    setSubId(active[0]?.id ?? '');
  }, [memberId, active]);
  useEffect(() => {
    if (sub?.seatSpaceId) setSpaceId(sub.seatSpaceId);
    else if (!spaceId || !seats.some((z) => z.id === spaceId && z.kind === 'hot_desk')) setSpaceId(seats.find((z) => z.kind === 'hot_desk')?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub?.id]);

  const addMember = useMutation({
    mutationFn: (f: { name: string; phone: string }) => api.post<MemberDto>('/members', { name: f.name, phone: f.phone }),
    onSuccess: (m) => {
      void qc.invalidateQueries({ queryKey: ['members'] });
      setMemberId(m.id);
      setQuick(null);
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const m = useMutation({
    mutationFn: () => api.post<VisitDto>('/visits', { clientKey: key(), memberId, subscriptionId: subId || null, spaceId, guests, guestNames, note }),
    onSuccess: (v) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['desk'] });
      toast(v.subId ? (v.entryUsed ? t('Đã check-in, trừ 1 lượt') : t('Đã check-in')) : t('Đã check-in vé ngày {v}', { v: fmtVnd(v.fee) }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Check-in')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!memberId || !spaceId}>
            <LogIn size={16} /> {t('Check-in')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Hội viên')}>
          <MemberSelect value={memberId} onChange={(id) => setMemberId(id)} />
        </Field>
        {can('member.manage') &&
          (quick ? (
            <div className="grid items-end gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label={t('Tên khách mới')}>
                <Input value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} autoFocus />
              </Field>
              <Field label={t('Số điện thoại')}>
                <Input value={quick.phone} onChange={(e) => setQuick({ ...quick, phone: e.target.value })} />
              </Field>
              <Button onClick={() => addMember.mutate(quick)} loading={addMember.isPending} disabled={!quick.name.trim()}>
                {t('Lưu')}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setQuick({ name: '', phone: '' })}>
              <UserPlus size={14} /> {t('Khách mới (vé ngày)')}
            </Button>
          ))}
        {memberId && (
          <Field label={t('Dùng gói')} hint={active.length === 0 ? t('Hội viên không có gói đang hiệu lực: tính vé ngày theo giá của khu.') : undefined}>
            <Select value={subId} onChange={(e) => setSubId(e.target.value)}>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.plan.name} · {s.code} ·{' '}
                  {s.balances
                    .filter((b) => (b.kind === 'entry' || b.kind === 'desk_minutes') && b.left != null)
                    .map((b) => `${t(BALANCE_LABELS[b.kind])}: ${b.kind === 'desk_minutes' ? Math.floor((b.left ?? 0) / 60) + 'h' : b.left}`)
                    .join(', ') || t('Không giới hạn lượt')}
                </option>
              ))}
              <option value="">{t('Vé ngày (không dùng gói)')}</option>
            </Select>
          </Field>
        )}
        <Field label={t('Chỗ ngồi')}>
          <Select value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
            <option value="">{t('Chọn chỗ ngồi')}</option>
            {seats.map((z) => (
              <option key={z.id} value={z.id} disabled={z.inUse >= z.capacity}>
                {z.code} · {z.name} ({z.inUse}/{z.capacity}){z.holder ? ` · ${z.holder}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label={t('Khách đi cùng')}>
            <Input type="number" min={0} max={20} value={guests} onChange={(e) => setGuests(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
          <Field label={t('Tên khách')}>
            <Input value={guestNames} onChange={(e) => setGuestNames(e.target.value)} disabled={guests === 0} />
          </Field>
        </div>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
