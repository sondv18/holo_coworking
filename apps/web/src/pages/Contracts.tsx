// SPDX-License-Identifier: GPL-3.0-or-later
// Hợp đồng văn phòng riêng: lập hợp đồng (tiền thuê tháng, cọc, số chỗ, thẻ ra vào), thu cọc, lập hóa đơn
// tháng hàng loạt theo kỳ (tính theo ngày cho tháng lẻ), sửa / gia hạn, thanh lý có cấn trừ cọc (BR-H).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePlus2, Plus } from 'lucide-react';
import { PAY_METHOD_LABELS, addMonths, addDays, type ContractDto, type ContractPhase, type GenerateResultDto, type InvoiceRowDto, type LedgerDto, type SettlementDto } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select, Textarea } from '../components/ui.tsx';
import { CompanySelect, Info, InvoiceBadge, PayFields, Table, Td, useSpaces, type PayNow } from '../components/kit.tsx';

const PHASE: Record<ContractPhase, { label: string; color: string }> = {
  upcoming: { label: 'Chưa bắt đầu', color: 'blue' },
  active: { label: 'Đang hiệu lực', color: 'emerald' },
  ended: { label: 'Đã hết hạn', color: 'slate' },
  terminated: { label: 'Đã thanh lý', color: 'red' },
};
const PhaseTag = ({ p }: { p: ContractPhase }) => <Badge color={PHASE[p].color}>{t(PHASE[p].label)}</Badge>;

export default function Contracts() {
  const list = useQuery({ queryKey: ['contracts'], queryFn: () => api.get<ContractDto[]>('/contracts') });
  const [create, setCreate] = useState(false);
  const [gen, setGen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <PageHeader
        tour="contracts-header"
        title={t('Hợp đồng văn phòng')}
        actions={
          <>
            <Button variant="outline" onClick={() => setGen(true)}>
              <FilePlus2 size={16} /> {t('Lập hóa đơn tháng')}
            </Button>
            <Button onClick={() => setCreate(true)}>
              <Plus size={16} /> {t('Lập hợp đồng')}
            </Button>
          </>
        }
      />
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có hợp đồng')} />
      ) : (
        <Table head={[t('Mã'), t('Công ty'), t('Văn phòng'), t('Thời hạn'), t('Tiền thuê / tháng'), t('Cọc đang giữ'), t('Kỳ đã lập'), t('Công nợ'), t('Trạng thái')]}>
          {list.data.map((c) => (
            <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(c.id)}>
              <Td className="font-mono text-xs">{c.code}</Td>
              <Td className="font-medium">{c.companyName}</Td>
              <Td>{c.spaceName}</Td>
              <Td className="whitespace-nowrap">
                {fmtDate(c.startDay)} – {fmtDate(c.terminatedOn ?? c.endDay)}
              </Td>
              <Td className="tabular-nums">{fmtVnd(c.monthlyRent)}</Td>
              <Td className={`tabular-nums ${c.depositHeld < c.deposit ? 'text-amber-600' : ''}`}>
                {fmtVnd(c.depositHeld)} / {fmtVnd(c.deposit)}
              </Td>
              <Td>{c.lastPeriod}</Td>
              <Td className={`tabular-nums ${c.debt > 0 ? 'text-red-600' : ''}`}>{c.debt ? fmtVnd(c.debt) : ''}</Td>
              <Td>
                <PhaseTag p={c.phase} />
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {create && <CreateModal onClose={() => setCreate(false)} />}
      {gen && <GenerateModal onClose={() => setGen(false)} />}
      {open && <ContractModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const spaces = useSpaces();
  const [key, resetKey] = useStableKey();
  const start = todayIso();
  const [f, setF] = useState({ companyId: '', spaceId: '', startDay: start, endDay: addDays(addMonths(start, 12), -1), monthlyRent: 0, deposit: 0, seats: 1, accessCards: '', note: '' });
  const offices = (spaces.data ?? []).filter((s) => s.kind === 'private_office' && s.active);
  const pickSpace = (id: string) => {
    const s = offices.find((o) => o.id === id);
    setF({ ...f, spaceId: id, monthlyRent: s?.priceMonth ?? f.monthlyRent, deposit: s ? s.priceMonth * 2 : f.deposit, seats: s?.capacity ?? f.seats });
  };
  const m = useMutation({
    mutationFn: () => api.post<ContractDto>('/contracts', { clientKey: key(), ...f }),
    onSuccess: (c) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['contracts'] });
      toast(t('Đã lập hợp đồng {c}', { c: c.code }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const num = (k: 'monthlyRent' | 'deposit' | 'seats') => (e: { target: { value: string } }) => setF({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Lập hợp đồng văn phòng')}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!f.companyId || !f.spaceId || !f.monthlyRent}>
          {t('Lập hợp đồng')}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Công ty')}>
          <CompanySelect value={f.companyId} onChange={(id) => setF({ ...f, companyId: id })} />
        </Field>
        <Field label={t('Văn phòng')}>
          <Select value={f.spaceId} onChange={(e) => pickSpace(e.target.value)}>
            <option value="">{t('Chọn văn phòng')}</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.code} · {o.name}
                {o.holder ? ` · ${t('đang thuê: {h}', { h: o.holder })}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Từ ngày')}>
          <Input type="date" value={f.startDay} onChange={(e) => setF({ ...f, startDay: e.target.value })} />
        </Field>
        <Field label={t('Đến ngày')}>
          <Input type="date" value={f.endDay} onChange={(e) => setF({ ...f, endDay: e.target.value })} />
        </Field>
        <Field label={t('Tiền thuê / tháng')}>
          <Input type="number" min={0} step={100000} value={f.monthlyRent} onChange={num('monthlyRent')} />
        </Field>
        <Field label={t('Tiền cọc')}>
          <Input type="number" min={0} step={100000} value={f.deposit} onChange={num('deposit')} />
        </Field>
        <Field label={t('Số chỗ')}>
          <Input type="number" min={1} value={f.seats} onChange={num('seats')} />
        </Field>
        <Field label={t('Thẻ ra vào')}>
          <Input value={f.accessCards} onChange={(e) => setF({ ...f, accessCards: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function GenerateModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  const [res, setRes] = useState<GenerateResultDto | null>(null);
  const m = useMutation({
    mutationFn: () => api.post<GenerateResultDto>('/contracts/generate', { period }),
    onSuccess: (r) => {
      setRes(r);
      void qc.invalidateQueries({ queryKey: ['contracts'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Lập hóa đơn tiền thuê tháng')}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending}>
          {t('Lập hóa đơn')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Lập hóa đơn cho mọi hợp đồng có hiệu lực trong kỳ. Tháng lẻ tính theo số ngày. Kỳ đã lập sẽ được bỏ qua, chạy lại không tạo trùng.')}</p>
        <Field label={t('Kỳ (tháng)')}>
          <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </Field>
        {res && (
          <div className="space-y-2 text-sm">
            <div className="font-semibold">{t('Đã lập {n} hóa đơn', { n: res.created.length })}</div>
            {res.created.map((c) => (
              <div key={c.invoiceCode}>
                {c.contractCode} → {c.invoiceCode}: {fmtVnd(c.total)}
              </div>
            ))}
            {res.skipped.length > 0 && <div className="font-semibold">{t('Bỏ qua {n}', { n: res.skipped.length })}</div>}
            {res.skipped.map((s) => (
              <div key={s.contractCode} className="text-slate-500">
                {s.contractCode}: {t(s.reason)}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

type Full = ContractDto & { invoices: InvoiceRowDto[]; ledger: LedgerDto[] };

function ContractModal({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['contract', id], queryFn: () => api.get<Full>(`/contracts/${id}`) });
  const [act, setAct] = useState<'' | 'deposit' | 'edit' | 'terminate'>('');
  const c = q.data;
  const live = c && (c.phase === 'active' || c.phase === 'upcoming');
  return (
    <>
      <Modal
        open
        wide
        onClose={onClose}
        title={c ? t('Hợp đồng {c}', { c: c.code }) : t('Hợp đồng')}
        footer={
          live && (
            <>
              {can('payment.process') && c.depositHeld < c.deposit && (
                <Button variant="outline" onClick={() => setAct('deposit')}>
                  {t('Thu cọc')}
                </Button>
              )}
              <Button variant="outline" onClick={() => setAct('edit')}>
                {t('Sửa / gia hạn')}
              </Button>
              <Button variant="danger" onClick={() => setAct('terminate')}>
                {t('Thanh lý')}
              </Button>
            </>
          )
        }
      >
        {!c ? (
          <Loading />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Info label={t('Trạng thái')}>
                <PhaseTag p={c.phase} />
              </Info>
              <Info label={t('Công ty')}>{c.companyName}</Info>
              <Info label={t('Văn phòng')}>{c.spaceName}</Info>
              <Info label={t('Thời hạn')}>
                {fmtDate(c.startDay)} – {fmtDate(c.endDay)}
              </Info>
              {c.terminatedOn && <Info label={t('Thanh lý ngày')}>{fmtDate(c.terminatedOn)}</Info>}
              <Info label={t('Tiền thuê / tháng')}>{fmtVnd(c.monthlyRent)}</Info>
              <Info label={t('Cọc')}>
                {fmtVnd(c.depositHeld)} / {fmtVnd(c.deposit)}
              </Info>
              <Info label={t('Số chỗ')}>{c.seats}</Info>
              {c.accessCards && <Info label={t('Thẻ ra vào')}>{c.accessCards}</Info>}
              <Info label={t('Công nợ')}>{fmtVnd(c.debt)}</Info>
              {c.note && <Info label={t('Ghi chú')}>{c.note}</Info>}
            </div>
            <div>
              <div className="mb-1 text-sm font-semibold">{t('Sổ cọc')}</div>
              {c.ledger.length === 0 ? (
                <div className="text-sm text-slate-500">{t('Chưa có')}</div>
              ) : (
                c.ledger.map((l) => (
                  <Info key={l.id} label={`${fmtDateTime(l.createdAt)} · ${t(PAY_METHOD_LABELS[l.method])}`}>
                    <span className={l.kind === 'deposit_out' ? 'text-red-600' : ''}>
                      {l.kind === 'deposit_out' ? '−' : '+'}
                      {fmtVnd(l.amount)}
                    </span>
                  </Info>
                ))
              )}
            </div>
            <div className="md:col-span-2">
              <div className="mb-1 text-sm font-semibold">{t('Hóa đơn')}</div>
              {c.invoices.length === 0 ? (
                <div className="text-sm text-slate-500">{t('Chưa có')}</div>
              ) : (
                <Table head={[t('Mã'), t('Kỳ'), t('Hạn'), t('Tổng'), t('Đã thu'), t('Còn nợ'), t('Trạng thái')]}>
                  {c.invoices.map((i) => (
                    <tr key={i.id}>
                      <Td className="font-mono text-xs">{i.code}</Td>
                      <Td>{i.period}</Td>
                      <Td>{fmtDate(i.dueDate)}</Td>
                      <Td className="tabular-nums">{fmtVnd(i.total)}</Td>
                      <Td className="tabular-nums">{fmtVnd(i.paid)}</Td>
                      <Td className="tabular-nums">{fmtVnd(i.balance)}</Td>
                      <Td>
                        <InvoiceBadge status={i.status} overdue={i.overdue} />
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </div>
        )}
      </Modal>
      {c && act === 'deposit' && <DepositModal c={c} onClose={() => setAct('')} />}
      {c && act === 'edit' && <EditModal c={c} onClose={() => setAct('')} />}
      {c && act === 'terminate' && <TerminateModal c={c} onClose={() => setAct('')} />}
    </>
  );
}

function useRefresh(id: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['contracts'] });
    void qc.invalidateQueries({ queryKey: ['contract', id] });
    void qc.invalidateQueries({ queryKey: ['invoices'] });
  };
}

function DepositModal({ c, onClose }: { c: ContractDto; onClose: () => void }) {
  const refresh = useRefresh(c.id);
  const [key, resetKey] = useStableKey();
  const [pay, setPay] = useState<PayNow>({ method: 'transfer', amount: c.deposit - c.depositHeld });
  const m = useMutation({
    mutationFn: () => api.post(`/contracts/${c.id}/deposit`, { clientKey: key(), ...pay }),
    onSuccess: () => {
      resetKey();
      refresh();
      toast(t('Đã thu cọc'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thu cọc {c}', { c: c.code })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!pay.amount}>
          {t('Thu cọc')}
        </Button>
      }
    >
      <PayFields value={pay} onChange={setPay} label={t('Số tiền')} max={c.deposit - c.depositHeld} />
    </Modal>
  );
}

function EditModal({ c, onClose }: { c: ContractDto; onClose: () => void }) {
  const refresh = useRefresh(c.id);
  const [f, setF] = useState({ endDay: c.endDay, seats: c.seats, accessCards: c.accessCards, note: c.note, reason: '' });
  const m = useMutation({
    mutationFn: () => api.put(`/contracts/${c.id}`, f),
    onSuccess: () => {
      refresh();
      toast(t('Đã lưu'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Sửa hợp đồng {c}', { c: c.code })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={f.reason.trim().length < 3}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Đến ngày')} hint={t('Lùi ngày kết thúc để gia hạn.')}>
          <Input type="date" value={f.endDay} onChange={(e) => setF({ ...f, endDay: e.target.value })} />
        </Field>
        <Field label={t('Số chỗ')}>
          <Input type="number" min={1} value={f.seats} onChange={(e) => setF({ ...f, seats: Math.max(1, Number(e.target.value) || 1) })} />
        </Field>
        <Field label={t('Thẻ ra vào')} className="sm:col-span-2">
          <Input value={f.accessCards} onChange={(e) => setF({ ...f, accessCards: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <Field label={t('Lý do')} className="sm:col-span-2">
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function TerminateModal({ c, onClose }: { c: ContractDto; onClose: () => void }) {
  const refresh = useRefresh(c.id);
  const [key, resetKey] = useStableKey();
  const [f, setF] = useState({ endDay: todayIso() < c.endDay ? todayIso() : c.endDay, damages: 0, reason: '', method: 'cash' as PayNow['method'] });
  const [preview, setPreview] = useState<SettlementDto | null>(null);
  const body = (p: boolean) => ({ clientKey: p ? `${key()}-preview` : key(), ...f, preview: p });
  const pv = useMutation({
    mutationFn: () => api.post<SettlementDto>(`/contracts/${c.id}/terminate`, body(true)),
    onSuccess: setPreview,
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const m = useMutation({
    mutationFn: () => api.post<SettlementDto>(`/contracts/${c.id}/terminate`, body(false)),
    onSuccess: (r) => {
      resetKey();
      refresh();
      toast(r.refund ? t('Đã thanh lý, hoàn cọc {v}', { v: fmtVnd(r.refund) }) : t('Đã thanh lý'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const set = (p: Partial<typeof f>) => {
    setF({ ...f, ...p });
    setPreview(null);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thanh lý hợp đồng {c}', { c: c.code })}
      footer={
        <>
          <Button variant="outline" onClick={() => pv.mutate()} loading={pv.isPending} disabled={f.reason.trim().length < 3}>
            {t('Xem quyết toán')}
          </Button>
          <Button variant="danger" onClick={() => m.mutate()} loading={m.isPending} disabled={!preview}>
            {t('Thanh lý')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Ngày kết thúc thực tế')}>
          <Input type="date" value={f.endDay} onChange={(e) => set({ endDay: e.target.value })} />
        </Field>
        <Field label={t('Bồi thường hư hỏng')}>
          <Input type="number" min={0} step={10000} value={f.damages} onChange={(e) => set({ damages: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label={t('Hoàn cọc bằng')}>
          <Select value={f.method} onChange={(e) => set({ method: e.target.value as PayNow['method'] })}>
            <option value="cash">{t('Tiền mặt')}</option>
            <option value="transfer">{t('Chuyển khoản')}</option>
          </Select>
        </Field>
        <Field label={t('Lý do')}>
          <Input value={f.reason} onChange={(e) => set({ reason: e.target.value })} />
        </Field>
        {preview && (
          <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2">
            <Info label={t('Công nợ tới ngày kết thúc')}>{fmtVnd(preview.debt)}</Info>
            <Info label={t('Bồi thường')}>{fmtVnd(preview.damages)}</Info>
            <Info label={t('Cọc đang giữ')}>{fmtVnd(preview.depositHeld)}</Info>
            <Info label={t('Cấn trừ từ cọc')}>{fmtVnd(preview.applied)}</Info>
            <Info label={t('Hoàn lại khách')}>{fmtVnd(preview.refund)}</Info>
            <Info label={t('Khách còn nợ')}>{fmtVnd(preview.stillOwed)}</Info>
          </div>
        )}
      </div>
    </Modal>
  );
}
