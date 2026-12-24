// SPDX-License-Identifier: GPL-3.0-or-later
// Hóa đơn và công nợ: danh sách theo trạng thái / loại / kỳ, chi tiết dòng, thu tiền nhiều lần, hoàn tiền,
// điều chỉnh có lý do (không sửa dòng đã lập), hủy hóa đơn chưa thu, in; công nợ theo tài khoản (BR-M).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { CHARGE_KIND_LABELS, PAY_METHOD_LABELS, type DebtRowDto, type InvoiceDto, type InvoiceKind, type InvoiceRowDto, type ShopDto } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t, viDates } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd } from '../lib/format.ts';
import { useStableKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from '../components/ui.tsx';
import { Info, InvoiceBadge, PayFields, Table, Td, useShop, type PayNow } from '../components/kit.tsx';

const KIND_LABEL: Record<InvoiceKind, string> = { sale: 'Dịch vụ', plan: 'Gói thuê', monthly: 'Tiền thuê tháng', settlement: 'Thanh lý' };

export default function Invoices() {
  const [tab, setTab] = useState<'inv' | 'debt'>('inv');
  const [accountId, setAccountId] = useState('');
  return (
    <div>
      <PageHeader tour="invoices-header" title={t('Hóa đơn & công nợ')} />
      <Tabs
        tour="invoices-tabs"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'inv', label: t('Hóa đơn') },
          { id: 'debt', label: t('Công nợ') },
        ]}
      />
      {tab === 'inv' ? (
        <InvoiceList accountId={accountId} clearAccount={() => setAccountId('')} />
      ) : (
        <Debts
          onPick={(id) => {
            setAccountId(id);
            setTab('inv');
          }}
        />
      )}
    </div>
  );
}

function InvoiceList({ accountId, clearAccount }: { accountId: string; clearAccount: () => void }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(accountId ? 'open' : '');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const qs = `q=${encodeURIComponent(q)}&status=${status}&kind=${kind}&from=${from}&to=${to}&accountId=${accountId}`;
  const list = useQuery({ queryKey: ['invoices', qs], queryFn: () => api.get<InvoiceRowDto[]>(`/invoices?${qs}`) });
  const total = (list.data ?? []).reduce((s, r) => s + r.balance, 0);
  return (
    <div className="space-y-3">
      <div data-tour="invoices-filter" className="flex flex-wrap items-center gap-2">
        <Input className="w-56" placeholder={t('Tìm mã, tên tài khoản…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          <option value="open">{t('Còn nợ')}</option>
          <option value="overdue">{t('Quá hạn')}</option>
          <option value="paid">{t('Đã thu đủ')}</option>
          <option value="void">{t('Đã hủy')}</option>
        </Select>
        <Select className="w-44" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">{t('Mọi loại')}</option>
          {(Object.keys(KIND_LABEL) as InvoiceKind[]).map((k) => (
            <option key={k} value={k}>
              {t(KIND_LABEL[k])}
            </option>
          ))}
        </Select>
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        {accountId && (
          <Button size="sm" variant="ghost" onClick={clearAccount}>
            {t('Bỏ lọc tài khoản')}
          </Button>
        )}
        <span className="ml-auto text-sm text-slate-500">
          {t('Còn nợ')}: <b className="text-slate-800">{fmtVnd(total)}</b>
        </span>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có hóa đơn')} />
      ) : (
        <Table head={[t('Mã'), t('Ngày lập'), t('Tài khoản'), t('Loại'), t('Kỳ'), t('Hạn'), t('Tổng'), t('Đã thu'), t('Còn nợ'), t('Trạng thái')]}>
          {list.data.map((r) => (
            <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(r.id)}>
              <Td className="font-mono text-xs">{r.code}</Td>
              <Td>{fmtDate(r.issuedOn)}</Td>
              <Td className="font-medium">{r.accountName}</Td>
              <Td>{t(KIND_LABEL[r.kind])}</Td>
              <Td>{r.period}</Td>
              <Td>{fmtDate(r.dueDate)}</Td>
              <Td className="tabular-nums">{fmtVnd(r.total)}</Td>
              <Td className="tabular-nums">{fmtVnd(r.paid)}</Td>
              <Td className="tabular-nums">{fmtVnd(r.balance)}</Td>
              <Td>
                <InvoiceBadge status={r.status} overdue={r.overdue} />
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {open && <InvoiceModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Debts({ onPick }: { onPick: (accountId: string) => void }) {
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['debts', q], queryFn: () => api.get<DebtRowDto[]>(`/debts?q=${encodeURIComponent(q)}`) });
  return (
    <div className="space-y-3">
      <Input className="w-64" placeholder={t('Tìm tên…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có công nợ')} />
      ) : (
        <Table head={[t('Tài khoản'), t('Loại'), t('Số điện thoại'), t('Số hóa đơn'), t('Còn nợ'), t('Quá hạn'), t('Hạn sớm nhất'), t('Khoản chưa lập hóa đơn')]}>
          {list.data.map((d) => (
            <tr key={d.accountId} className="cursor-pointer hover:bg-slate-50" onClick={() => onPick(d.accountId)}>
              <Td className="font-medium">{d.accountName}</Td>
              <Td>{d.accountType === 'company' ? t('Công ty') : t('Hội viên')}</Td>
              <Td>{d.phone}</Td>
              <Td>{d.invoices}</Td>
              <Td className="tabular-nums">{fmtVnd(d.debt)}</Td>
              <Td className={`tabular-nums ${d.overdue ? 'text-red-600' : ''}`}>{d.overdue ? fmtVnd(d.overdue) : ''}</Td>
              <Td>{fmtDate(d.oldestDue)}</Td>
              <Td className="tabular-nums">{d.openCharges ? fmtVnd(d.openCharges) : ''}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

function InvoiceModal({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const shop = useShop();
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<InvoiceDto>(`/invoices/${id}`) });
  const [act, setAct] = useState<'' | 'pay' | 'refund' | 'adjust' | 'void'>('');
  const inv = q.data;
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['invoice', id] });
    void qc.invalidateQueries({ queryKey: ['invoices'] });
    void qc.invalidateQueries({ queryKey: ['debts'] });
    setAct('');
    toast(msg);
  };
  const live = inv && inv.status !== 'void';
  return (
    <>
      <Modal
        open
        wide
        onClose={onClose}
        title={inv ? t('Hóa đơn {c}', { c: inv.code }) : t('Hóa đơn')}
        footer={
          inv && (
            <>
              <Button variant="ghost" onClick={() => shop.data && printInvoice(inv, shop.data)}>
                <Printer size={16} /> {t('In')}
              </Button>
              {live && can('invoice.adjust') && (
                <Button variant="outline" onClick={() => setAct('adjust')}>
                  {t('Điều chỉnh')}
                </Button>
              )}
              {live && inv.paid === 0 && inv.kind !== 'plan' && can('invoice.adjust') && (
                <Button variant="outline" onClick={() => setAct('void')}>
                  {t('Hủy hóa đơn')}
                </Button>
              )}
              {live && inv.paid > 0 && can('payment.refund') && (
                <Button variant="outline" onClick={() => setAct('refund')}>
                  {t('Hoàn tiền')}
                </Button>
              )}
              {live && inv.balance > 0 && can('payment.process') && <Button onClick={() => setAct('pay')}>{t('Thu tiền')}</Button>}
            </>
          )
        }
      >
        {!inv ? (
          <Loading />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Info label={t('Trạng thái')}>
                  <InvoiceBadge status={inv.status} overdue={inv.overdue} />
                </Info>
                <Info label={t('Tài khoản')}>{inv.accountName}</Info>
                <Info label={t('Loại')}>{t(KIND_LABEL[inv.kind])}</Info>
                {inv.period && <Info label={t('Kỳ')}>{inv.period}</Info>}
                {inv.contractCode && <Info label={t('Hợp đồng')}>{inv.contractCode}</Info>}
              </div>
              <div>
                <Info label={t('Ngày lập')}>{fmtDate(inv.issuedOn)}</Info>
                <Info label={t('Hạn thanh toán')}>{fmtDate(inv.dueDate)}</Info>
                <Info label={t('Người lập')}>{inv.createdBy}</Info>
                {inv.voidReason && <Info label={t('Lý do hủy')}>{inv.voidReason}</Info>}
                {inv.note && <Info label={t('Ghi chú')}>{inv.note}</Info>}
              </div>
            </div>
            <Table head={[t('Nội dung'), t('SL'), t('Đơn giá'), t('Thành tiền')]}>
              {inv.lines.map((l, i) => (
                <tr key={i}>
                  <Td>
                    <Badge className="mr-1">{t(CHARGE_KIND_LABELS[l.kind])}</Badge>
                    {l.name}
                    {l.detail && <div className="text-xs text-slate-500">{viDates(l.detail)}</div>}
                  </Td>
                  <Td className="tabular-nums">{l.qty}</Td>
                  <Td className="tabular-nums">{fmtVnd(l.unitPrice)}</Td>
                  <Td className="tabular-nums">{fmtVnd(l.amount)}</Td>
                </tr>
              ))}
            </Table>
            <div className="ml-auto max-w-sm">
              <Info label={t('Cộng')}>{fmtVnd(inv.subtotal)}</Info>
              {inv.discount > 0 && (
                <Info label={`${t('Giảm giá')} (${inv.discountReason})`}>−{fmtVnd(inv.discount)}</Info>
              )}
              {inv.adjustments.map((a) => (
                <Info key={a.id} label={`${t('Điều chỉnh')}: ${a.reason}`}>
                  {a.amount > 0 ? '+' : ''}
                  {fmtVnd(a.amount)}
                </Info>
              ))}
              <Info label={t('Tổng')}>
                <b>{fmtVnd(inv.total)}</b>
              </Info>
              <Info label={t('Đã thu')}>{fmtVnd(inv.paid)}</Info>
              <Info label={t('Còn nợ')}>
                <b className={inv.balance > 0 ? 'text-red-600' : ''}>{fmtVnd(inv.balance)}</b>
              </Info>
            </div>
            {inv.payments.length > 0 && (
              <div>
                <div className="mb-1 text-sm font-semibold">{t('Thu / hoàn')}</div>
                <Table head={[t('Mã'), t('Lúc'), t('Loại'), t('Hình thức'), t('Số tiền'), t('Ghi chú'), t('Người làm')]}>
                  {inv.payments.map((p) => (
                    <tr key={p.id}>
                      <Td className="font-mono text-xs">{p.code}</Td>
                      <Td>{fmtDateTime(p.createdAt)}</Td>
                      <Td>{p.kind === 'refund' ? t('Hoàn tiền') : t('Thu')}</Td>
                      <Td>{t(PAY_METHOD_LABELS[p.method])}</Td>
                      <Td className={`tabular-nums ${p.kind === 'refund' ? 'text-red-600' : ''}`}>{fmtVnd(p.amount)}</Td>
                      <Td>{p.note}</Td>
                      <Td>{p.userName}</Td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </div>
        )}
      </Modal>
      {inv && act === 'pay' && <MoneyModal inv={inv} kind="pay" onClose={() => setAct('')} onDone={() => done(t('Đã thu tiền'))} />}
      {inv && act === 'refund' && <MoneyModal inv={inv} kind="refund" onClose={() => setAct('')} onDone={() => done(t('Đã hoàn tiền'))} />}
      {inv && act === 'adjust' && <AdjustModal inv={inv} onClose={() => setAct('')} onDone={() => done(t('Đã điều chỉnh'))} />}
      {inv && act === 'void' && <VoidModal inv={inv} onClose={() => setAct('')} onDone={() => done(t('Đã hủy hóa đơn'))} />}
    </>
  );
}

function MoneyModal({ inv, kind, onClose, onDone }: { inv: InvoiceDto; kind: 'pay' | 'refund'; onClose: () => void; onDone: () => void }) {
  const [key, resetKey] = useStableKey();
  const [pay, setPay] = useState<PayNow>({ method: 'cash', amount: kind === 'pay' ? inv.balance : 0 });
  const [text, setText] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/invoices/${inv.id}/${kind}`, kind === 'pay' ? { clientKey: key(), ...pay, note: text } : { clientKey: key(), ...pay, reason: text }),
    onSuccess: () => {
      resetKey();
      onDone();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === 'pay' ? t('Thu tiền {c}', { c: inv.code }) : t('Hoàn tiền {c}', { c: inv.code })}
      footer={
        <Button variant={kind === 'pay' ? 'primary' : 'danger'} onClick={() => m.mutate()} loading={m.isPending} disabled={!pay.amount || (kind === 'refund' && text.trim().length < 3)}>
          {kind === 'pay' ? t('Thu tiền') : t('Hoàn tiền')}
        </Button>
      }
    >
      <div className="space-y-3">
        <PayFields value={pay} onChange={setPay} label={t('Số tiền')} max={kind === 'pay' ? inv.balance : inv.paid} />
        <Field label={kind === 'pay' ? t('Ghi chú') : t('Lý do')}>
          <Input value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function AdjustModal({ inv, onClose, onDone }: { inv: InvoiceDto; onClose: () => void; onDone: () => void }) {
  const [key, resetKey] = useStableKey();
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/invoices/${inv.id}/adjust`, { clientKey: key(), amount, reason }),
    onSuccess: () => {
      resetKey();
      onDone();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Điều chỉnh {c}', { c: inv.code })}
      footer={
        <Button onClick={() => m.mutate()} loading={m.isPending} disabled={!amount || reason.trim().length < 3}>
          {t('Điều chỉnh')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Hóa đơn đã lập không sửa dòng. Nhập số âm để giảm, số dương để tăng tổng tiền.')}</p>
        <Field label={t('Số tiền điều chỉnh')}>
          <Input type="number" step={1000} value={amount} onChange={(e) => setAmount(Math.round(Number(e.target.value) || 0))} />
        </Field>
        <Field label={t('Lý do')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function VoidModal({ inv, onClose, onDone }: { inv: InvoiceDto; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/invoices/${inv.id}/void`, { reason }),
    onSuccess: onDone,
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Hủy hóa đơn {c}', { c: inv.code })}
      footer={
        <Button variant="danger" onClick={() => m.mutate()} loading={m.isPending} disabled={reason.trim().length < 3}>
          {t('Hủy hóa đơn')}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Các khoản trong hóa đơn trở lại danh sách chưa lập hóa đơn.')}</p>
        <Field label={t('Lý do')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** In hóa đơn khổ máy in nhiệt (58 / 80 mm) bằng cửa sổ in của trình duyệt. */
function printInvoice(inv: InvoiceDto, shop: ShopDto) {
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) return toast(t('Trình duyệt chặn cửa sổ in'), 'error');
  const width = shop.paperWidth === '58' ? '54mm' : '76mm';
  const row = (a: string, b: string) => `<tr><td>${esc(a)}</td><td style="text-align:right">${esc(b)}</td></tr>`;
  const lines = inv.lines.map((l) => row(`${l.name} × ${l.qty}`, fmtVnd(l.amount))).join('');
  const adj = inv.adjustments.map((a) => row(`${t('Điều chỉnh')}: ${a.reason}`, fmtVnd(a.amount))).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.code)}</title>
<style>body{font:12px/1.4 system-ui,sans-serif;width:${width};margin:0 auto}h1{font-size:15px;text-align:center;margin:4px 0}
.c{text-align:center}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}hr{border:0;border-top:1px dashed #000}</style></head><body>
<h1>${esc(shop.name)}</h1><div class="c">${esc(shop.address)}${shop.phone ? ' · ' + esc(shop.phone) : ''}</div><hr>
<div class="c"><b>${esc(t('HÓA ĐƠN'))} ${esc(inv.code)}</b></div>
<div>${esc(t('Khách'))}: ${esc(inv.accountName)}</div>${inv.period ? `<div>${esc(t('Kỳ'))}: ${esc(inv.period)}</div>` : ''}
<div>${esc(t('Ngày lập'))}: ${esc(fmtDate(inv.issuedOn))} · ${esc(t('Hạn'))}: ${esc(fmtDate(inv.dueDate))}</div><hr>
<table>${lines}</table><hr><table>${row(t('Cộng'), fmtVnd(inv.subtotal))}${inv.discount ? row(t('Giảm giá'), '−' + fmtVnd(inv.discount)) : ''}${adj}
${row(t('Tổng'), fmtVnd(inv.total))}${row(t('Đã thu'), fmtVnd(inv.paid))}${row(t('Còn nợ'), fmtVnd(inv.balance))}</table><hr>
<div class="c">${esc(shop.receiptFooter)}</div></body></html>`);
  w.document.close();
  // Trang in không chạy script riêng (CSP script-src self): gọi in từ cửa sổ chính
  setTimeout(() => {
    w.focus();
    w.print();
    w.close();
  }, 250);
}
