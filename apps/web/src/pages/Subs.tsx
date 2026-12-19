// SPDX-License-Identifier: GPL-3.0-or-later
// Gói thuê đã bán: bán gói (lập hóa đơn gói, thu ngay một phần / đủ), xem số dư lượt / giờ / phút phòng họp /
// trang in / lượt khách, lịch sử trừ, gia hạn, hủy có gợi ý hoàn tiền (BR-P).
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { BALANCE_LABELS, PERIOD_UNIT_LABELS, SUB_PHASE_LABELS, planEndDay, type MemberDto, type PlanDto, type SubDto, type SubPhase, type UsageRowDto } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Button, Empty, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';
import { Info, MemberSelect, PayFields, PhaseBadge, Table, Td, usePlans, useSpaces, type PayNow } from '../components/kit.tsx';

const planLabel = (p: { name: string; count: number; unit: keyof typeof PERIOD_UNIT_LABELS }) => `${p.name} (${p.count} ${t(PERIOD_UNIT_LABELS[p.unit])})`;

const fmtBalance = (b: SubDto['balances'][number]) => {
  const f = (n: number) => (b.kind === 'desk_minutes' ? `${Math.floor(n / 60)}h${n % 60 ? String(n % 60).padStart(2, '0') : ''}` : String(n));
  return b.quota == null ? t('Không giới hạn') : `${f(b.left ?? 0)} / ${f(b.quota)}`;
};

export default function Subs() {
  const can = useApp((s) => s.can);
  const [sp] = useSearchParams();
  const [q, setQ] = useState('');
  const [phase, setPhase] = useState(sp.get('phase') ?? '');
  const memberId = sp.get('memberId') ?? '';
  const qs = `q=${encodeURIComponent(q)}&phase=${phase}&memberId=${memberId}`;
  const list = useQuery({ queryKey: ['subs', qs], queryFn: () => api.get<SubDto[]>(`/subs?${qs}`) });
  const [sell, setSell] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <PageHeader
        tour="subs-header"
        title={t('Gói thuê')}
        actions={
          can('sub.sell') && (
            <Button onClick={() => setSell(true)}>
              <Plus size={16} /> {t('Bán gói')}
            </Button>
          )
        }
      />
      <div data-tour="subs-filter" className="flex flex-wrap gap-2">
        <Input className="w-64" placeholder={t('Tìm mã gói, hội viên, số điện thoại…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-48" value={phase} onChange={(e) => setPhase(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          {(Object.keys(SUB_PHASE_LABELS) as SubPhase[]).map((p) => (
            <option key={p} value={p}>
              {t(SUB_PHASE_LABELS[p])}
            </option>
          ))}
          <option value="expiring">{t('Cần gia hạn')}</option>
        </Select>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có gói nào')} />
      ) : (
        <Table head={[t('Mã'), t('Hội viên'), t('Gói'), t('Chỗ'), t('Hiệu lực'), t('Số dư'), t('Giá'), t('Đã thu'), t('Trạng thái')]}>
          {list.data.map((s) => (
            <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(s.id)}>
              <Td className="font-mono text-xs">{s.code}</Td>
              <Td>
                <div className="font-medium">{s.memberName}</div>
                <div className="text-xs text-slate-500">{s.companyName}</div>
              </Td>
              <Td>{planLabel(s.plan)}</Td>
              <Td>{s.seatName}</Td>
              <Td className="whitespace-nowrap">
                {fmtDate(s.startDay)} – {fmtDate(s.endDay)}
              </Td>
              <Td className="text-xs">
                {s.balances
                  .filter((b) => b.quota != null && b.quota > 0)
                  .map((b) => (
                    <div key={b.kind}>
                      {t(BALANCE_LABELS[b.kind])}: {fmtBalance(b)}
                    </div>
                  ))}
              </Td>
              <Td className="tabular-nums">{fmtVnd(s.price)}</Td>
              <Td className="tabular-nums">{fmtVnd(s.paid)}</Td>
              <Td>
                <PhaseBadge phase={s.phase} />
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {sell && <SellModal onClose={() => setSell(false)} defaultMember={memberId} />}
      {open && <SubModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function SellModal({ onClose, defaultMember }: { onClose: () => void; defaultMember: string }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const plans = usePlans();
  const spaces = useSpaces();
  const [key, resetKey] = useStableKey();
  const [member, setMember] = useState<MemberDto | null>(null);
  const [f, setF] = useState({ memberId: defaultMember, planId: '', startDay: todayIso(), seatSpaceId: '', billToCompany: false, discount: 0, discountReason: '', note: '' });
  const [pay, setPay] = useState<PayNow>({ method: 'cash', amount: 0 });
  const plan: PlanDto | undefined = plans.data?.find((p) => p.id === f.planId);
  const total = Math.max(0, (plan?.price ?? 0) - f.discount);
  const seats = (spaces.data ?? []).filter((s) => s.kind === 'fixed_desk' && s.active);
  const pickPlan = (id: string) => {
    const p = plans.data?.find((x) => x.id === id);
    setF({ ...f, planId: id, seatSpaceId: p?.seat === 'fixed_desk' ? f.seatSpaceId : '' });
    setPay({ ...pay, amount: Math.max(0, (p?.price ?? 0) - f.discount) });
  };
  const m = useMutation({
    mutationFn: () => api.post<SubDto>('/subs', { clientKey: key(), ...f, seatSpaceId: f.seatSpaceId || null, pay }),
    onSuccess: (s) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['subs'] });
      toast(t('Đã bán gói {c}', { c: s.code }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Bán gói thuê')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!f.memberId || !plan || (plan.seat === 'fixed_desk' && !f.seatSpaceId)}>
            {t('Bán gói')} · {fmtVnd(total)}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Hội viên')} className="sm:col-span-2">
          <MemberSelect
            value={f.memberId}
            onChange={(id, mb) => {
              setMember(mb);
              setF({ ...f, memberId: id, billToCompany: false });
            }}
          />
        </Field>
        <Field label={t('Gói')}>
          <Select value={f.planId} onChange={(e) => pickPlan(e.target.value)}>
            <option value="">{t('Chọn gói')}</option>
            {(plans.data ?? [])
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {planLabel(p)} · {fmtVnd(p.price)}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Bắt đầu từ')} hint={plan ? t('Hết hạn ngày {d}', { d: fmtDate(planEndDay(f.startDay, plan.unit, plan.count)) }) : undefined}>
          <Input type="date" value={f.startDay} onChange={(e) => setF({ ...f, startDay: e.target.value })} />
        </Field>
        {plan?.seat === 'fixed_desk' && (
          <Field label={t('Chỗ cố định')} className="sm:col-span-2">
            <Select value={f.seatSpaceId} onChange={(e) => setF({ ...f, seatSpaceId: e.target.value })}>
              <option value="">{t('Chọn chỗ')}</option>
              {seats.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                  {s.holder ? ` · ${t('đang giữ: {h}', { h: s.holder })}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {plan && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2">
            {plan.usage === 'entries' && <div>{t('{n} lượt vào', { n: plan.quota })}</div>}
            {plan.usage === 'hours' && <div>{t('{n} giờ ngồi', { n: plan.quota })}</div>}
            {plan.usage === 'unlimited' && <div>{t('Không giới hạn lượt vào trong hạn')}</div>}
            {plan.meetingMinutes > 0 && <div>{t('{n} giờ phòng họp', { n: plan.meetingMinutes / 60 })}</div>}
            {plan.printPages > 0 && <div>{t('{n} trang in', { n: plan.printPages })}</div>}
            {plan.guestPasses > 0 && <div>{t('{n} lượt khách đi cùng', { n: plan.guestPasses })}</div>}
          </div>
        )}
        {member?.companyId && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.billToCompany} onChange={(e) => setF({ ...f, billToCompany: e.target.checked })} /> {t('Lập hóa đơn cho công ty {c}', { c: member.companyName })}
          </label>
        )}
        {can('payment.discount') && (
          <>
            <Field label={t('Giảm giá')}>
              <Input type="number" min={0} step={1000} value={f.discount} onChange={(e) => setF({ ...f, discount: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
            <Field label={t('Lý do giảm')}>
              <Input value={f.discountReason} disabled={!f.discount} onChange={(e) => setF({ ...f, discountReason: e.target.value })} />
            </Field>
          </>
        )}
        {can('payment.process') && (
          <div className="sm:col-span-2">
            <PayFields value={pay} onChange={setPay} max={total} label={t('Thu ngay (0 = ghi nợ)')} />
          </div>
        )}
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function SubModal({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['sub', id], queryFn: () => api.get<SubDto>(`/subs/${id}`) });
  const usage = useQuery({ queryKey: ['usage', id], queryFn: () => api.get<UsageRowDto[]>(`/usage?subId=${id}`) });
  const [act, setAct] = useState<'' | 'renew' | 'cancel'>('');
  const s = q.data;
  const canRenew = s && can('sub.sell') && !s.renewedToId && s.phase !== 'cancelled';
  const canCancel = s && can('sub.cancel') && s.phase !== 'cancelled' && s.phase !== 'expired';
  return (
    <>
      <Modal
        open
        wide
        onClose={onClose}
        title={s ? t('Gói {c}', { c: s.code }) : t('Gói')}
        footer={
          s && (
            <>
              {canCancel && (
                <Button variant="outline" onClick={() => setAct('cancel')}>
                  {t('Hủy gói')}
                </Button>
              )}
              {canRenew && <Button onClick={() => setAct('renew')}>{t('Gia hạn')}</Button>}
            </>
          )
        }
      >
        {!s ? (
          <Loading />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Info label={t('Trạng thái')}>
                <PhaseBadge phase={s.phase} />
              </Info>
              <Info label={t('Hội viên')}>
                {s.memberName}
                {s.companyName ? ` · ${s.companyName}` : ''}
              </Info>
              <Info label={t('Gói')}>{planLabel(s.plan)}</Info>
              {s.seatName && <Info label={t('Chỗ cố định')}>{s.seatName}</Info>}
              <Info label={t('Hiệu lực')}>
                {fmtDate(s.startDay)} – {fmtDate(s.endDay)}
              </Info>
              <Info label={t('Giá')}>{fmtVnd(s.price)}</Info>
              <Info label={t('Đã thu')}>{fmtVnd(s.paid)}</Info>
              {s.invoiceCode && <Info label={t('Hóa đơn')}>{s.invoiceCode}</Info>}
              {s.cancelledAt && (
                <Info label={t('Đã hủy')}>
                  {fmtDateTime(s.cancelledAt)} · {s.cancelReason} · {t('hoàn')} {fmtVnd(s.refund)}
                </Info>
              )}
            </div>
            <div>
              <div className="mb-1 text-sm font-semibold">{t('Số dư')}</div>
              {s.balances.map((b) => (
                <Info key={b.kind} label={t(BALANCE_LABELS[b.kind])}>
                  {fmtBalance(b)}
                </Info>
              ))}
            </div>
            <div className="md:col-span-2">
              <div className="mb-1 text-sm font-semibold">{t('Lịch sử trừ / hoàn')}</div>
              {!usage.data ? (
                <Loading />
              ) : usage.data.length === 0 ? (
                <div className="text-sm text-slate-500">{t('Chưa dùng')}</div>
              ) : (
                <Table head={[t('Lúc'), t('Loại'), t('Số lượng'), t('Từ'), t('Người làm')]}>
                  {usage.data.map((u) => (
                    <tr key={u.id}>
                      <Td>{fmtDateTime(u.createdAt)}</Td>
                      <Td>{t(BALANCE_LABELS[u.kind])}</Td>
                      <Td className={`tabular-nums ${u.qty < 0 ? 'text-emerald-600' : ''}`}>{u.qty < 0 ? `+${-u.qty}` : `−${u.qty}`}</Td>
                      <Td>{[u.refCode, u.note].filter(Boolean).join(' · ')}</Td>
                      <Td>{u.userName}</Td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </div>
        )}
      </Modal>
      {s && act === 'renew' && <RenewModal s={s} onClose={() => setAct('')} />}
      {s && act === 'cancel' && <CancelModal s={s} onClose={() => setAct('')} />}
    </>
  );
}

function RenewModal({ s, onClose }: { s: SubDto; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useApp((st) => st.can);
  const plans = usePlans();
  const [key, resetKey] = useStableKey();
  const [planId, setPlanId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const price = (planId ? plans.data?.find((p) => p.id === planId)?.price : (plans.data?.find((p) => p.name === s.plan.name)?.price ?? s.plan.price)) ?? 0;
  const [pay, setPay] = useState<PayNow>({ method: 'cash', amount: 0 });
  const m = useMutation({
    mutationFn: () => api.post<SubDto>(`/subs/${s.id}/renew`, { clientKey: key(), planId: planId || null, discount, discountReason, pay }),
    onSuccess: (n) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['subs'] });
      void qc.invalidateQueries({ queryKey: ['sub'] });
      toast(t('Đã gia hạn: gói mới {c} từ {d}', { c: n.code, d: fmtDate(n.startDay) }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Gia hạn gói {c}', { c: s.code })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending}>
          {t('Gia hạn')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Gói mới bắt đầu ngay sau ngày hết hạn của gói cũ (hoặc hôm nay nếu gói cũ đã hết hạn). Số dư không cộng dồn.')}</p>
        <Field label={t('Gói')}>
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">{t('Giữ gói cũ: {p}', { p: planLabel(s.plan) })}</option>
            {(plans.data ?? [])
              .filter((p) => p.active && p.seat === s.plan.seat)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {planLabel(p)} · {fmtVnd(p.price)}
                </option>
              ))}
          </Select>
        </Field>
        {can('payment.discount') && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Giảm giá')}>
              <Input type="number" min={0} step={1000} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
            <Field label={t('Lý do giảm')}>
              <Input value={discountReason} disabled={!discount} onChange={(e) => setDiscountReason(e.target.value)} />
            </Field>
          </div>
        )}
        <div className="text-sm">
          {t('Thành tiền')}: <b>{fmtVnd(Math.max(0, price - discount))}</b>
        </div>
        {can('payment.process') && <PayFields value={pay} onChange={setPay} max={Math.max(0, price - discount)} label={t('Thu ngay (0 = ghi nợ)')} />}
      </div>
    </Modal>
  );
}

function CancelModal({ s, onClose }: { s: SubDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [key, resetKey] = useStableKey();
  const [reason, setReason] = useState('');
  const [pay, setPay] = useState<PayNow>({ method: 'cash', amount: s.refundSuggest });
  const m = useMutation({
    mutationFn: () => api.post(`/subs/${s.id}/cancel`, { clientKey: key(), reason, refund: pay.amount, method: pay.method }),
    onSuccess: () => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['subs'] });
      void qc.invalidateQueries({ queryKey: ['sub'] });
      toast(t('Đã hủy gói'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Hủy gói {c}', { c: s.code })}
      footer={
        <Button variant="danger" onClick={() => m.mutate()} loading={m.isPending} disabled={reason.trim().length < 3}>
          {t('Hủy gói')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          {t('Đã thu {p}. Gợi ý hoàn theo phần thời gian / số dư chưa dùng: {r}.', { p: fmtVnd(s.paid), r: fmtVnd(s.refundSuggest) })}
        </p>
        <PayFields value={pay} onChange={setPay} max={s.paid} label={t('Hoàn tiền')} />
        <Field label={t('Lý do')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
