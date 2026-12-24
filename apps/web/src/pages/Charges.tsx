// SPDX-License-Identifier: GPL-3.0-or-later
// Dịch vụ phát sinh: ghi in ấn (trừ trang in trong gói trước), đồ uống, nhận thư… vào tài khoản hội viên /
// công ty; các khoản chưa lập hóa đơn được gom vào một hóa đơn để thu (BR-D).
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { CHARGE_KIND_LABELS, type AccountType, type ChargeDto, type InvoiceDto, type ServiceKind } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t, viDates } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd } from '../lib/format.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';
import { AccountPicker, MemberSelect, PayFields, ReasonModal, Table, Td, useServices, type PayNow } from '../components/kit.tsx';

export default function Charges() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const qs = `status=${status}&q=${encodeURIComponent(q)}`;
  const list = useQuery({ queryKey: ['charges', qs], queryFn: () => api.get<ChargeDto[]>(`/charges?${qs}`) });
  const [add, setAdd] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [voiding, setVoiding] = useState<ChargeDto | null>(null);
  const [billing, setBilling] = useState<ChargeDto[] | null>(null);
  const rows = useMemo(() => list.data ?? [], [list.data]);
  const picked = rows.filter((r) => sel.has(r.id));
  const sameAccount = picked.length > 0 && picked.every((r) => r.accountType === picked[0]!.accountType && r.accountId === picked[0]!.accountId);
  const toggle = (c: ChargeDto) => {
    const n = new Set(sel);
    if (n.has(c.id)) n.delete(c.id);
    else n.add(c.id);
    setSel(n);
  };
  const voidM = useMutation({
    mutationFn: ({ c, reason }: { c: ChargeDto; reason: string }) => api.post(`/charges/${c.id}/void`, { reason }),
    onSuccess: () => {
      setVoiding(null);
      void qc.invalidateQueries({ queryKey: ['charges'] });
      toast(t('Đã hủy khoản'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <div className="space-y-3">
      <PageHeader
        tour="charges-header"
        title={t('Dịch vụ phát sinh')}
        actions={
          <>
            {can('payment.process') && status === 'open' && (
              <Button variant="outline" disabled={!sameAccount} onClick={() => setBilling(picked)} title={t('Chọn các khoản của cùng một tài khoản')}>
                <FileText size={16} /> {t('Lập hóa đơn ({n})', { n: picked.length })}
              </Button>
            )}
            {can('charge.create') && (
              <Button onClick={() => setAdd(true)}>
                <Plus size={16} /> {t('Ghi dịch vụ')}
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Select
          className="w-48"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setSel(new Set());
          }}
        >
          <option value="open">{t('Chưa lập hóa đơn')}</option>
          <option value="billed">{t('Đã lập hóa đơn')}</option>
          <option value="void">{t('Đã hủy')}</option>
          <option value="">{t('Tất cả')}</option>
        </Select>
        <Input className="w-64" placeholder={t('Tìm tên, tài khoản…')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty title={t('Không có khoản nào')} />
      ) : (
        <Table head={['', t('Mã'), t('Lúc'), t('Tài khoản'), t('Loại'), t('Nội dung'), t('SL'), t('Trừ gói'), t('Thành tiền'), t('Hóa đơn'), '']}>
          {rows.map((c) => (
            <tr key={c.id} className={c.voided ? 'text-slate-400 line-through' : ''}>
              <Td>{!c.invoiceId && !c.voided && <input type="checkbox" checked={sel.has(c.id)} onChange={() => toggle(c)} />}</Td>
              <Td className="font-mono text-xs">{c.code}</Td>
              <Td className="whitespace-nowrap">{fmtDateTime(c.createdAt)}</Td>
              <Td>
                <div>{c.accountName}</div>
                {c.memberName && c.memberName !== c.accountName && <div className="text-xs text-slate-500">{c.memberName}</div>}
              </Td>
              <Td>
                <Badge>{t(CHARGE_KIND_LABELS[c.kind])}</Badge>
              </Td>
              <Td>
                {c.name}
                {c.detail && <div className="text-xs text-slate-500">{viDates(c.detail)}</div>}
              </Td>
              <Td className="tabular-nums">{c.qty}</Td>
              <Td className="tabular-nums">{c.planQty || ''}</Td>
              <Td className="tabular-nums">{fmtVnd(c.amount)}</Td>
              <Td className="font-mono text-xs">{c.invoiceCode}</Td>
              <Td>
                {!c.invoiceId && !c.voided && can('charge.void') && (
                  <Button size="xs" variant="ghost" onClick={() => setVoiding(c)}>
                    {t('Hủy')}
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {add && <AddModal onClose={() => setAdd(false)} />}
      {voiding && <ReasonModal title={t('Hủy khoản {c}', { c: voiding.code })} danger busy={voidM.isPending} onClose={() => setVoiding(null)} onSubmit={(reason) => voidM.mutate({ c: voiding, reason })} />}
      {billing && (
        <BillModal
          charges={billing}
          onClose={() => setBilling(null)}
          onDone={() => {
            setBilling(null);
            setSel(new Set());
          }}
        />
      )}
    </div>
  );
}

function AddModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const services = useServices();
  const [key, resetKey] = useStableKey();
  const [f, setF] = useState({ accountType: 'member' as AccountType, accountId: '', memberId: '', serviceId: '', kind: 'other' as ServiceKind, name: '', qty: 1, unitPrice: 0, note: '' });
  const pick = (id: string) => {
    const s = services.data?.find((x) => x.id === id);
    setF({ ...f, serviceId: id, kind: s?.kind ?? 'other', name: s?.name ?? '', unitPrice: s?.price ?? 0 });
  };
  const m = useMutation({
    mutationFn: () =>
      api.post<ChargeDto>('/charges', {
        clientKey: key(),
        ...f,
        memberId: f.accountType === 'member' ? f.accountId : f.memberId || null,
        serviceId: f.serviceId || null,
      }),
    onSuccess: (c) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['charges'] });
      toast(c.planQty ? t('Đã ghi, trừ {n} trang trong gói', { n: c.planQty }) : t('Đã ghi {v}', { v: fmtVnd(c.amount) }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Ghi dịch vụ phát sinh')}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!f.accountId || !f.name.trim()}>
          {t('Ghi')} · {fmtVnd(f.qty * f.unitPrice)}
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tài khoản')} className="sm:col-span-2">
          <AccountPicker type={f.accountType} id={f.accountId} onChange={(type, id) => setF({ ...f, accountType: type, accountId: id })} />
        </Field>
        {f.accountType === 'company' && f.kind === 'print' && (
          <Field label={t('Hội viên in')} hint={t('Trừ trang in trong gói của hội viên này trước.')} className="sm:col-span-2">
            <MemberSelect allowEmpty emptyLabel={t('Không chọn')} value={f.memberId} onChange={(id) => setF({ ...f, memberId: id })} />
          </Field>
        )}
        <Field label={t('Dịch vụ')}>
          <Select value={f.serviceId} onChange={(e) => pick(e.target.value)}>
            <option value="">{t('Khác (nhập tay)')}</option>
            {(services.data ?? [])
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {fmtVnd(s.price)}
                  {s.unit ? `/${s.unit}` : ''}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Tên')}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Số lượng')}>
          <Input type="number" min={1} value={f.qty} onChange={(e) => setF({ ...f, qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
        </Field>
        <Field label={t('Đơn giá')}>
          <Input type="number" min={0} step={1000} value={f.unitPrice} onChange={(e) => setF({ ...f, unitPrice: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function BillModal({ charges, onClose, onDone }: { charges: ChargeDto[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [key, resetKey] = useStableKey();
  const sum = charges.reduce((s, c) => s + c.amount, 0);
  const [discount, setDiscount] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const [pay, setPay] = useState<PayNow>({ method: 'cash', amount: sum });
  const m = useMutation({
    mutationFn: () =>
      api.post<InvoiceDto>('/invoices', {
        clientKey: key(),
        accountType: charges[0]!.accountType,
        accountId: charges[0]!.accountId,
        chargeIds: charges.map((c) => c.id),
        discount,
        discountReason,
        pay,
      }),
    onSuccess: (inv) => {
      resetKey();
      void qc.invalidateQueries({ queryKey: ['charges'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      toast(t('Đã lập hóa đơn {c}', { c: inv.code }));
      onDone();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Lập hóa đơn cho {a}', { a: charges[0]!.accountName })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending}>
          {t('Lập hóa đơn')} · {fmtVnd(Math.max(0, sum - discount))}
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="text-sm">
          {charges.map((c) => (
            <div key={c.id} className="flex justify-between">
              <span>
                {c.name} × {c.qty}
              </span>
              <span className="tabular-nums">{fmtVnd(c.amount)}</span>
            </div>
          ))}
        </div>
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
        <PayFields value={pay} onChange={setPay} max={Math.max(0, sum - discount)} label={t('Thu ngay (0 = ghi nợ)')} />
      </div>
    </Modal>
  );
}
