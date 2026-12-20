// SPDX-License-Identifier: GPL-3.0-or-later
// Phòng họp: lịch theo ngày (dòng = phòng, cột = giờ), đặt phòng có báo giá (trừ phút trong gói rồi tính
// phí vượt), nhận phòng, hoàn tất, đổi lịch, hủy, không đến; danh sách lượt đặt và xuất Excel (BR-B).
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react';
import { addDays, isRoomActive, minToHHMM, type CalendarDto, type CoworkPolicy, type MemberDto, type RoomBookingDto, type RoomQuoteDto } from '@coworking/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { serverNow, useTick } from '../lib/clock.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea, TimeInput } from '../components/ui.tsx';
import { CompanySelect, Info, MemberSelect, ReasonModal, RoomStatusBadge, Table, Td, dayOf, hhmmOf, msOf, useTz } from '../components/kit.tsx';

type Draft = { spaceId: string; day: string; from: string; to: string };

export default function Rooms() {
  const [tab, setTab] = useState<'cal' | 'list'>('cal');
  return (
    <div>
      <PageHeader tour="rooms-header" title={t('Phòng họp')} />
      <Tabs
        tour="rooms-tabs"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'cal', label: t('Lịch theo ngày') },
          { id: 'list', label: t('Danh sách lượt đặt') },
        ]}
      />
      {tab === 'cal' ? <Calendar /> : <BookingList />}
    </div>
  );
}

function Calendar() {
  const can = useApp((s) => s.can);
  const tz = useTz();
  const [day, setDay] = useState(todayIso());
  const q = useQuery({ queryKey: ['calendar', day], queryFn: () => api.get<CalendarDto>(`/calendar?day=${day}`), refetchInterval: 60_000 });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useTick(60_000);
  // Khung lịch (data-tour) có ngay từ lúc vào màn, kể cả khi dữ liệu chưa về (module Hướng dẫn)
  if (!q.data)
    return (
      <Card tour="rooms-calendar">
        <Loading />
      </Card>
    );
  const c = q.data;
  const start = c.openMin;
  const end = c.closeMin > c.openMin ? c.closeMin : c.closeMin + 1440;
  const span = Math.max(60, end - start);
  const dayStart = msOf(c.day, '00:00', tz);
  const pos = (ms: number) => Math.min(100, Math.max(0, (((ms - dayStart) / 60_000 - start) / span) * 100));
  const hours: number[] = [];
  for (let m = Math.ceil(start / 60) * 60; m <= end; m += 60) hours.push(m);
  const nowPct = pos(serverNow());
  const book = (spaceId: string, ev: React.MouseEvent<HTMLDivElement>) => {
    if (!can('room.book')) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const step = c.slotMinutes;
    const m = start + Math.floor((((ev.clientX - r.left) / r.width) * span) / step) * step;
    const from = minToHHMM(m % 1440);
    const to = minToHHMM(Math.min(m + 60, 1440) % 1440 || 0);
    setDraft({ spaceId, day: c.day, from, to: to === '00:00' ? '23:59' : to });
  };
  return (
    <Card tour="rooms-calendar">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setDay(addDays(day, -1))} aria-label={t('Hôm trước')}>
          <ChevronLeft size={16} />
        </Button>
        <Input type="date" className="w-44" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="sm" variant="ghost" onClick={() => setDay(addDays(day, 1))} aria-label={t('Hôm sau')}>
          <ChevronRight size={16} />
        </Button>
        <Button size="sm" variant="outline" onClick={() => setDay(todayIso())}>
          {t('Hôm nay')}
        </Button>
        <span className="text-sm text-slate-500">{t('Bấm vào chỗ trống để đặt phòng.')}</span>
        {can('room.book') && (
          <Button className="ml-auto" size="sm" onClick={() => setDraft({ spaceId: c.rooms[0]?.id ?? '', day: c.day, from: '09:00', to: '10:00' })}>
            <Plus size={14} /> {t('Đặt phòng')}
          </Button>
        )}
      </div>
      {c.rooms.length === 0 ? (
        <Empty title={t('Chưa có phòng họp')} />
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="ml-40 flex h-6 text-xs text-slate-500">
              <div className="relative flex-1">
                {hours.map((h) => (
                  <span key={h} className="absolute -translate-x-1/2" style={{ left: `${((h - start) / span) * 100}%` }}>
                    {minToHHMM(h % 1440)}
                  </span>
                ))}
              </div>
            </div>
            {c.rooms.map((r) => (
              <div key={r.id} className="flex border-t border-slate-100">
                <div className="w-40 shrink-0 py-2 pr-2">
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-slate-500">
                    {t('{n} người', { n: r.capacity })} · {fmtVnd(r.priceHour)}/{t('giờ')}
                  </div>
                </div>
                <div className="relative h-14 flex-1 cursor-pointer bg-slate-50" onClick={(e) => book(r.id, e)}>
                  {hours.map((h) => (
                    <div key={h} className="absolute inset-y-0 border-l border-slate-200" style={{ left: `${((h - start) / span) * 100}%` }} />
                  ))}
                  {c.blocks
                    .filter((b) => b.spaceId === r.id)
                    .map((b) => (
                      <div
                        key={b.id}
                        className="absolute inset-y-1 rounded bg-[repeating-linear-gradient(45deg,#fde68a,#fde68a_6px,#fef3c7_6px,#fef3c7_12px)] px-1 text-[11px] text-amber-900"
                        style={{ left: `${pos(b.start)}%`, width: `${pos(b.end) - pos(b.start)}%` }}
                        title={b.reason}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {t('Bảo trì')}
                      </div>
                    ))}
                  {c.items
                    .filter((b) => b.spaceId === r.id)
                    .map((b) => (
                      <button
                        key={b.id}
                        className={`absolute inset-y-1 overflow-hidden rounded px-1.5 text-left text-[11px] leading-tight text-white ${
                          b.status === 'checked_in' ? 'bg-emerald-600' : b.status === 'confirmed' ? 'bg-brand-600' : b.status === 'no_show' ? 'bg-amber-500' : 'bg-slate-400'
                        }`}
                        style={{ left: `${pos(b.start)}%`, width: `${Math.max(1, pos(b.end) - pos(b.start))}%` }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(b.id);
                        }}
                        title={`${hhmmOf(b.start, tz)}–${hhmmOf(b.end, tz)} ${b.memberName || b.companyName || b.customerName}`}
                      >
                        <div className="font-semibold">
                          {hhmmOf(b.start, tz)}–{hhmmOf(b.end, tz)}
                        </div>
                        <div className="truncate">{b.memberName || b.companyName || b.customerName}</div>
                      </button>
                    ))}
                  {c.day === dayOf(serverNow(), tz) && nowPct > 0 && nowPct < 100 && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${nowPct}%` }} />}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {draft && <BookModal draft={draft} rooms={c.rooms} onClose={() => setDraft(null)} />}
      {open && <BookingModal id={open} rooms={c.rooms} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function useQuote(spaceId: string, start: number, end: number, memberId: string, excludeId = '') {
  const [qv, setQv] = useState<RoomQuoteDto | null>(null);
  useEffect(() => {
    if (!spaceId || !(end > start)) return setQv(null);
    let live = true;
    const h = setTimeout(() => {
      api
        .get<RoomQuoteDto>(`/rooms/quote?spaceId=${spaceId}&start=${start}&end=${end}&memberId=${memberId}&excludeId=${excludeId}`)
        .then((r) => live && setQv(r))
        .catch(() => live && setQv(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [spaceId, start, end, memberId, excludeId]);
  return qv;
}

function QuoteBox({ q, useSub }: { q: RoomQuoteDto | null; useSub: boolean }) {
  if (!q) return null;
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      {q.error && <div className="mb-1 text-red-600">{t(q.error)}</div>}
      {q.conflict && <div className="mb-1 text-red-600">{t('Trùng lịch: {c}', { c: q.conflict })}</div>}
      <div>
        {t('{m} phút', { m: q.minutes })} · {fmtVnd(q.priceHour)}/{t('giờ')}
      </div>
      {useSub && q.left != null ? (
        <div>
          {t('Gói {c} còn {l} phút: trừ {i} phút, vượt {o} phút', { c: q.subCode, l: q.left, i: q.included, o: q.overage })}
        </div>
      ) : null}
      <div className="mt-1 text-base font-semibold">
        {t('Phí')}: {fmtVnd(useSub ? q.fee : Math.ceil((q.minutes * q.priceHour) / 60 / 1000) * 1000)}
      </div>
    </div>
  );
}

/** Bước lịch phòng họp theo chính sách (15 / 30 / 60 phút): ô chọn phút chỉ có các mốc hợp lệ. */
function useSlotMinutes(): number {
  const q = useQuery({ queryKey: ['policy'], queryFn: () => api.get<CoworkPolicy>('/policy'), staleTime: 60_000 });
  return q.data?.slotMinutes ?? 15;
}

function BookModal({ draft, rooms, onClose }: { draft: Draft; rooms: CalendarDto['rooms']; onClose: () => void }) {
  const qc = useQueryClient();
  const slot = useSlotMinutes();
  const tz = useTz();
  const [key, resetKey] = useStableKey();
  const [f, setF] = useState({ ...draft, who: 'member' as 'member' | 'company' | 'guest', memberId: '', companyId: '', customerName: '', phone: '', attendees: 1, useSubscription: true, note: '' });
  const start = msOf(f.day, f.from, tz);
  const end = f.to <= f.from ? msOf(addDays(f.day, 1), f.to, tz) : msOf(f.day, f.to, tz);
  const quote = useQuote(f.spaceId, start, end, f.who === 'member' ? f.memberId : '');
  const m = useMutation({
    mutationFn: () =>
      api.post<RoomBookingDto>('/rooms', {
        clientKey: key(),
        spaceId: f.spaceId,
        start,
        end,
        memberId: f.who === 'member' ? f.memberId || null : null,
        companyId: f.who === 'company' ? f.companyId || null : null,
        customerName: f.customerName,
        phone: f.phone,
        attendees: f.attendees,
        useSubscription: f.who === 'member' && f.useSubscription,
        note: f.note,
      }),
    onSuccess: (b) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['calendar'] });
      toast(t('Đã đặt {c}', { c: b.code }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const onMember = (id: string, mb: MemberDto | null) => setF({ ...f, memberId: id, customerName: mb?.name ?? '', phone: mb?.phone ?? '' });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Đặt phòng họp')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!f.spaceId || !!quote?.conflict || !!quote?.error}>
            {t('Đặt phòng')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Phòng')}>
          <Select value={f.spaceId} onChange={(e) => setF({ ...f, spaceId: e.target.value })}>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({t('{n} người', { n: r.capacity })})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ngày')}>
          <Input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        </Field>
        <Field label={t('Từ')}>
          <TimeInput step={slot} value={f.from} onChange={(v) => setF({ ...f, from: v })} />
        </Field>
        <Field label={t('Đến')}>
          <TimeInput step={slot} value={f.to} onChange={(v) => setF({ ...f, to: v })} />
        </Field>
        <Field label={t('Người đặt')}>
          <Select value={f.who} onChange={(e) => setF({ ...f, who: e.target.value as typeof f.who })}>
            <option value="member">{t('Hội viên')}</option>
            <option value="company">{t('Công ty')}</option>
            <option value="guest">{t('Khách ngoài')}</option>
          </Select>
        </Field>
        <Field label={t('Số người')}>
          <Input type="number" min={1} value={f.attendees} onChange={(e) => setF({ ...f, attendees: Math.max(1, Number(e.target.value) || 1) })} />
        </Field>
        {f.who === 'member' && (
          <Field label={t('Hội viên')} className="sm:col-span-2">
            <MemberSelect value={f.memberId} onChange={onMember} />
          </Field>
        )}
        {f.who === 'company' && (
          <Field label={t('Công ty')} className="sm:col-span-2">
            <CompanySelect value={f.companyId} onChange={(id) => setF({ ...f, companyId: id })} />
          </Field>
        )}
        {f.who !== 'member' && (
          <>
            <Field label={t('Tên người liên hệ')}>
              <Input value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
          </>
        )}
        {f.who === 'member' && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.useSubscription} onChange={(e) => setF({ ...f, useSubscription: e.target.checked })} /> {t('Trừ phút phòng họp trong gói của hội viên')}
          </label>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <QuoteBox q={quote} useSub={f.who === 'member' && f.useSubscription} />
        </div>
      </div>
    </Modal>
  );
}

function BookingModal({ id, rooms, onClose }: { id: string; rooms: CalendarDto['rooms']; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const tz = useTz();
  const q = useQuery({ queryKey: ['room', id], queryFn: () => api.get<RoomBookingDto>(`/rooms/${id}`) });
  const [act, setAct] = useState<'' | 'resched' | 'cancel' | 'noshow'>('');
  const [cancelKind, setCancelKind] = useState<'customer' | 'venue'>('customer');
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['calendar'] });
    void qc.invalidateQueries({ queryKey: ['room', id] });
    void qc.invalidateQueries({ queryKey: ['rooms'] });
    setAct('');
    toast(msg);
  };
  const run = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => api.post(`/rooms/${id}/${path}`, body),
    onSuccess: (_r, v) => done(v.path === 'checkin' ? t('Đã nhận phòng') : v.path === 'complete' ? t('Đã hoàn tất') : v.path === 'cancel' ? t('Đã hủy lượt đặt') : v.path === 'no-show' ? t('Đã ghi không đến') : t('Đã đổi lịch')),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const b = q.data;
  return (
    <>
      <Modal open onClose={onClose} title={b ? t('Lượt đặt {c}', { c: b.code }) : t('Lượt đặt')}>
        {!b ? (
          <Loading />
        ) : (
          <div className="space-y-3">
            <div>
              <Info label={t('Trạng thái')}>
                <RoomStatusBadge status={b.status} />
              </Info>
              <Info label={t('Phòng')}>{b.spaceName}</Info>
              <Info label={t('Thời gian')}>
                {fmtDate(dayOf(b.start, tz))} {hhmmOf(b.start, tz)}–{hhmmOf(b.end, tz)}
              </Info>
              <Info label={t('Người đặt')}>{[...new Set([b.memberName, b.companyName, b.customerName].filter(Boolean))].join(' · ') || '—'}</Info>
              {b.phone && <Info label={t('Số điện thoại')}>{b.phone}</Info>}
              <Info label={t('Số người')}>{b.attendees}</Info>
              {b.subCode && <Info label={t('Trừ gói')}>{t('{c}: {m} phút', { c: b.subCode, m: b.includedMinutes })}</Info>}
              <Info label={t('Phí vượt')}>{b.fee ? `${fmtVnd(b.fee)} (${t('{m} phút', { m: b.overageMinutes })})` : fmtVnd(0)}</Info>
              {b.cancelReason && <Info label={t('Lý do hủy')}>{b.cancelReason}</Info>}
              {b.note && <Info label={t('Ghi chú')}>{b.note}</Info>}
              <Info label={t('Người tạo')}>
                {b.userName} · {fmtDateTime(b.createdAt)}
              </Info>
            </div>
            {isRoomActive(b.status) && (
              <div className="flex flex-wrap gap-2">
                {b.status === 'confirmed' && can('room.book') && (
                  <Button onClick={() => run.mutate({ path: 'checkin' })} loading={run.isPending}>
                    {t('Nhận phòng')}
                  </Button>
                )}
                {b.status === 'checked_in' && can('room.book') && (
                  <Button onClick={() => run.mutate({ path: 'complete' })} loading={run.isPending}>
                    {t('Hoàn tất')}
                  </Button>
                )}
                {can('room.book') && (
                  <Button variant="outline" onClick={() => setAct('resched')}>
                    {b.status === 'checked_in' ? t('Gia hạn') : t('Đổi lịch')}
                  </Button>
                )}
                {b.status === 'confirmed' && can('room.cancel') && (
                  <>
                    <Button variant="outline" onClick={() => setAct('cancel')}>
                      {t('Hủy')}
                    </Button>
                    <Button variant="ghost" onClick={() => setAct('noshow')}>
                      {t('Không đến')}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
      {b && act === 'resched' && <RescheduleModal b={b} rooms={rooms} onClose={() => setAct('')} onDone={() => done(t('Đã đổi lịch'))} />}
      {b && act === 'cancel' && (
        <ReasonModal title={t('Hủy lượt đặt {c}', { c: b.code })} danger busy={run.isPending} onClose={() => setAct('')} onSubmit={(reason) => run.mutate({ path: 'cancel', body: { kind: cancelKind, reason } })}>
          <Field label={t('Bên hủy')} hint={t('Khách hủy: áp chính sách hủy muộn. Cơ sở hủy: hoàn phút và bỏ toàn bộ phí.')}>
            <Select value={cancelKind} onChange={(e) => setCancelKind(e.target.value as 'customer' | 'venue')}>
              <option value="customer">{t('Khách hủy')}</option>
              <option value="venue">{t('Cơ sở hủy')}</option>
            </Select>
          </Field>
        </ReasonModal>
      )}
      {b && act === 'noshow' && <ReasonModal title={t('Ghi không đến {c}', { c: b.code })} optional busy={run.isPending} onClose={() => setAct('')} onSubmit={(reason) => run.mutate({ path: 'no-show', body: { reason } })} />}
    </>
  );
}

function RescheduleModal({ b, rooms, onClose, onDone }: { b: RoomBookingDto; rooms: CalendarDto['rooms']; onClose: () => void; onDone: () => void }) {
  const tz = useTz();
  const slot = useSlotMinutes();
  const extendOnly = b.status === 'checked_in';
  const [f, setF] = useState({ spaceId: b.spaceId, day: dayOf(b.start, tz), from: hhmmOf(b.start, tz), to: hhmmOf(b.end, tz), reason: '' });
  const start = extendOnly ? b.start : msOf(f.day, f.from, tz);
  const end = f.to <= f.from ? msOf(addDays(f.day, 1), f.to, tz) : msOf(f.day, f.to, tz);
  const quote = useQuote(f.spaceId, start, end, b.memberId ?? '', b.id);
  const m = useMutation({
    mutationFn: () => api.post(`/rooms/${b.id}/reschedule`, { spaceId: f.spaceId, start, end, reason: f.reason }),
    onSuccess: onDone,
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={extendOnly ? t('Gia hạn {c}', { c: b.code }) : t('Đổi lịch {c}', { c: b.code })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={f.reason.trim().length < 3 || !!quote?.conflict}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Phòng')}>
          <Select value={f.spaceId} disabled={extendOnly} onChange={(e) => setF({ ...f, spaceId: e.target.value })}>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ngày')}>
          <Input type="date" disabled={extendOnly} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        </Field>
        <Field label={t('Từ')}>
          <TimeInput step={slot} disabled={extendOnly} value={f.from} onChange={(v) => setF({ ...f, from: v })} />
        </Field>
        <Field label={t('Đến')}>
          <TimeInput step={slot} value={f.to} onChange={(v) => setF({ ...f, to: v })} />
        </Field>
        <Field label={t('Lý do')} className="sm:col-span-2">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <QuoteBox q={quote} useSub={!!b.subId} />
        </div>
      </div>
    </Modal>
  );
}

function BookingList() {
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(addDays(todayIso(), 7));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const tz = useTz();
  const qs = `from=${from}&to=${to}&q=${encodeURIComponent(q)}&status=${status}`;
  const list = useQuery({ queryKey: ['rooms', qs], queryFn: () => api.get<RoomBookingDto[]>(`/rooms?${qs}`) });
  const cal = useQuery({ queryKey: ['calendar', from], queryFn: () => api.get<CalendarDto>(`/calendar?day=${from}`) });
  const exportX = async () => {
    try {
      await download(`/rooms/export?${qs}`, 'phong-hop.xlsx');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          <option value="confirmed">{t('Đã đặt')}</option>
          <option value="checked_in">{t('Đang họp')}</option>
          <option value="completed">{t('Đã xong')}</option>
          <option value="cancelled">{t('Đã hủy')}</option>
          <option value="no_show">{t('Không đến')}</option>
        </Select>
        <Input className="w-56" placeholder={t('Tìm mã, tên, số điện thoại…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Button className="ml-auto" variant="outline" size="sm" onClick={() => void exportX()}>
          <Download size={14} /> {t('Xuất Excel')}
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có lượt đặt')} />
      ) : (
        <Table head={[t('Mã'), t('Phòng'), t('Ngày'), t('Giờ'), t('Người đặt'), t('Trừ gói (phút)'), t('Phí'), t('Trạng thái')]}>
          {list.data.map((b) => (
            <tr key={b.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(b.id)}>
              <Td className="font-mono text-xs">{b.code}</Td>
              <Td>{b.spaceName}</Td>
              <Td>{fmtDate(dayOf(b.start, tz))}</Td>
              <Td>
                {hhmmOf(b.start, tz)}–{hhmmOf(b.end, tz)}
              </Td>
              <Td>{b.memberName || b.companyName || b.customerName}</Td>
              <Td className="tabular-nums">{b.includedMinutes || ''}</Td>
              <Td className="tabular-nums">{b.fee ? fmtVnd(b.fee) : ''}</Td>
              <Td>
                <RoomStatusBadge status={b.status} />
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {open && <BookingModal id={open} rooms={cal.data?.rooms ?? []} onClose={() => setOpen(null)} />}
    </div>
  );
}
