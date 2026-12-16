// SPDX-License-Identifier: GPL-3.0-or-later
// Thành phần dùng chung của các màn nghiệp vụ: danh mục tải sẵn, chọn hội viên / công ty, ô thu tiền,
// hộp nhập lý do, nhãn trạng thái.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  PAY_METHOD_LABELS,
  PAY_METHODS,
  ROOM_STATUS_LABELS,
  SUB_PHASE_LABELS,
  localClock,
  localDayStart,
  minToHHMM,
  type AccountType,
  type CompanyDto,
  type InvoiceStatus,
  type MemberDto,
  type PayMethod,
  type PlanDto,
  type RoomBookingStatus,
  type ServiceDto,
  type ShopDto,
  type SpaceDto,
  type SubPhase,
} from '@coworking/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { Badge, Button, Field, Input, Modal, Select } from './ui.tsx';

// ---------- danh mục
export const useShop = () => useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop'), staleTime: 60_000 });
export const useSpaces = () => useQuery({ queryKey: ['spaces'], queryFn: () => api.get<SpaceDto[]>('/spaces') });
export const usePlans = () => useQuery({ queryKey: ['plans'], queryFn: () => api.get<PlanDto[]>('/plans') });
export const useServices = () => useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
export const useMembers = () => useQuery({ queryKey: ['members', 'all'], queryFn: () => api.get<MemberDto[]>('/members') });
export const useCompanies = () => useQuery({ queryKey: ['companies'], queryFn: () => api.get<CompanyDto[]>('/companies') });

/** Múi giờ của cơ sở (trống = giờ máy). */
export function useTz(): string | undefined {
  const shop = useShop();
  return shop.data?.timezone || undefined;
}

/** Mốc ms của ngày + "HH:MM" theo múi giờ cơ sở. */
export const msOf = (day: string, hhmm: string, tz?: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return localDayStart(day, tz) + ((h ?? 0) * 60 + (m ?? 0)) * 60_000;
};
/** "HH:MM" theo múi giờ cơ sở. */
export const hhmmOf = (ms: number, tz?: string) => minToHHMM(localClock(ms, tz).minute);
export const dayOf = (ms: number, tz?: string) => localClock(ms, tz).day;

// ---------- chọn hội viên / công ty
export function MemberSelect({ value, onChange, allowEmpty, emptyLabel }: { value: string; onChange: (id: string, m: MemberDto | null) => void; allowEmpty?: boolean; emptyLabel?: string }) {
  const members = useMembers();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const all = (members.data ?? []).filter((m) => m.active || m.id === value);
    const k = q.trim().toLowerCase();
    if (!k) return all;
    return all.filter((m) => m.id === value || `${m.name} ${m.phone} ${m.code} ${m.companyName}`.toLowerCase().includes(k));
  }, [members.data, q, value]);
  return (
    <div className="flex gap-2">
      <Input className="w-32 shrink-0" placeholder={t('Tìm…')} value={q} onChange={(e) => setQ(e.target.value)} />
      <Select
        value={value}
        onChange={(e) => {
          const id = e.target.value;
          onChange(id, (members.data ?? []).find((m) => m.id === id) ?? null);
        }}
      >
        {(allowEmpty || !value) && <option value="">{emptyLabel ?? t('Chọn hội viên')}</option>}
        {list.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.phone ? ` · ${m.phone}` : ''}
            {m.companyName ? ` · ${m.companyName}` : ''}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function CompanySelect({ value, onChange, allowEmpty, emptyLabel }: { value: string; onChange: (id: string) => void; allowEmpty?: boolean; emptyLabel?: string }) {
  const companies = useCompanies();
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {(allowEmpty || !value) && <option value="">{emptyLabel ?? t('Chọn công ty')}</option>}
      {(companies.data ?? [])
        .filter((c) => c.active || c.id === value)
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
    </Select>
  );
}

/** Tài khoản nhận hóa đơn: hội viên hoặc công ty. */
export function AccountPicker({ type, id, onChange }: { type: AccountType; id: string; onChange: (type: AccountType, id: string) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
      <Select value={type} onChange={(e) => onChange(e.target.value as AccountType, '')}>
        <option value="member">{t('Hội viên')}</option>
        <option value="company">{t('Công ty')}</option>
      </Select>
      {type === 'member' ? <MemberSelect value={id} onChange={(v) => onChange('member', v)} /> : <CompanySelect value={id} onChange={(v) => onChange('company', v)} />}
    </div>
  );
}

// ---------- thu tiền
export type PayNow = { method: PayMethod; amount: number };
export function PayFields({ value, onChange, label, max }: { value: PayNow; onChange: (v: PayNow) => void; label?: string; max?: number }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label={label ?? t('Thu ngay')} hint={max != null ? t('Tối đa {v}', { v: new Intl.NumberFormat('vi-VN').format(max) }) : undefined}>
        <Input type="number" min={0} step={1000} value={value.amount} onChange={(e) => onChange({ ...value, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
      </Field>
      <Field label={t('Hình thức')}>
        <Select value={value.method} onChange={(e) => onChange({ ...value, method: e.target.value as PayMethod })}>
          {PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {t(PAY_METHOD_LABELS[m])}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

// ---------- hộp nhập lý do
export function ReasonModal({
  title,
  onClose,
  onSubmit,
  busy,
  children,
  confirmLabel,
  danger,
  optional,
}: {
  title: ReactNode;
  onClose: () => void;
  onSubmit: (reason: string) => void;
  busy?: boolean;
  children?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  optional?: boolean;
}) {
  const [reason, setReason] = useState('');
  const ok = optional || reason.trim().length >= 3;
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={!ok} loading={busy} onClick={() => onSubmit(reason.trim())}>
            {confirmLabel ?? t('Xác nhận')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <Field label={optional ? t('Ghi chú') : t('Lý do')} hint={optional ? undefined : t('Tối thiểu 3 ký tự, ghi vào nhật ký.')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

// ---------- nhãn trạng thái
const PHASE_COLOR: Record<SubPhase, string> = { upcoming: 'blue', active: 'emerald', used_up: 'amber', expired: 'slate', cancelled: 'red' };
export const PhaseBadge = ({ phase }: { phase: SubPhase }) => <Badge color={PHASE_COLOR[phase]}>{t(SUB_PHASE_LABELS[phase])}</Badge>;

const ROOM_COLOR: Record<RoomBookingStatus, string> = { confirmed: 'blue', checked_in: 'emerald', completed: 'slate', cancelled: 'red', no_show: 'amber' };
export const RoomStatusBadge = ({ status }: { status: RoomBookingStatus }) => <Badge color={ROOM_COLOR[status]}>{t(ROOM_STATUS_LABELS[status])}</Badge>;

const INV_LABEL: Record<InvoiceStatus, string> = { unpaid: 'Chưa thu', partial: 'Thu một phần', paid: 'Đã thu đủ', void: 'Đã hủy' };
const INV_COLOR: Record<InvoiceStatus, string> = { unpaid: 'amber', partial: 'blue', paid: 'emerald', void: 'slate' };
export const InvoiceBadge = ({ status, overdue }: { status: InvoiceStatus; overdue?: boolean }) => (
  <span className="inline-flex gap-1">
    <Badge color={INV_COLOR[status]}>{t(INV_LABEL[status])}</Badge>
    {overdue && <Badge color="red">{t('Quá hạn')}</Badge>}
  </span>
);

/** Bảng gọn dùng chung. */
export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className, onClick }: { children?: ReactNode; className?: string; onClick?: () => void }) => (
  <td className={`border-t border-slate-100 px-3 py-2 ${className ?? ''}`} onClick={onClick}>
    {children}
  </td>
);

/** Dòng thông tin nhãn – giá trị. */
export const Info = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
  <div className="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-sm last:border-0">
    <span className="text-slate-500">{label}</span>
    <span className="text-right font-medium">{children}</span>
  </div>
);
