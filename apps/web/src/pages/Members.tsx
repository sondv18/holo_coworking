// SPDX-License-Identifier: GPL-3.0-or-later
// Hội viên và công ty: hồ sơ, công ty của hội viên, số gói đang dùng, đang ngồi, công nợ.
import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { CompanyDto, MemberDto } from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Tabs, Textarea } from '../components/ui.tsx';
import { CompanySelect, Table, Td } from '../components/kit.tsx';

export default function Members() {
  const [tab, setTab] = useState<'member' | 'company'>('member');
  return (
    <div>
      <PageHeader tour="members-header" title={t('Hội viên & công ty')} />
      <Tabs
        tour="members-tabs"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'member', label: t('Hội viên') },
          { id: 'company', label: t('Công ty') },
        ]}
      />
      {tab === 'member' ? <MemberList /> : <CompanyList />}
    </div>
  );
}

type MemberForm = Omit<MemberDto, 'companyName' | 'activeSubs' | 'inHouse' | 'debt' | 'createdAt' | 'id'> & { id: string | null };
const emptyMember = (): MemberForm => ({ id: null, name: '', phone: '', email: '', code: '', companyId: null, note: '', active: true });

function MemberList() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['members', q], queryFn: () => api.get<MemberDto[]>(`/members?q=${encodeURIComponent(q)}`) });
  const [form, setForm] = useState<MemberForm | null>(null);
  const save = useMutation({
    mutationFn: ({ id, ...body }: MemberForm) => (id ? api.put(`/members/${id}`, body) : api.post('/members', body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['companies'] });
      setForm(null);
      toast(t('Đã lưu'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input className="w-64" placeholder={t('Tìm tên, số điện thoại, mã thẻ…')} value={q} onChange={(e) => setQ(e.target.value)} />
        {can('member.manage') && (
          <Button className="ml-auto" onClick={() => setForm(emptyMember())}>
            <Plus size={16} /> {t('Thêm hội viên')}
          </Button>
        )}
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có hội viên')} />
      ) : (
        <Table head={[t('Tên'), t('Số điện thoại'), t('Mã thẻ'), t('Công ty'), t('Gói đang dùng'), t('Công nợ'), '']}>
          {list.data.map((m) => (
            <tr key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => can('member.manage') && setForm({ id: m.id, name: m.name, phone: m.phone, email: m.email, code: m.code, companyId: m.companyId, note: m.note, active: m.active })}>
              <Td>
                <span className="font-medium">{m.name}</span> {m.inHouse && <Badge color="emerald">{t('Đang ngồi')}</Badge>} {!m.active && <Badge>{t('Ngừng')}</Badge>}
              </Td>
              <Td>{m.phone}</Td>
              <Td>{m.code}</Td>
              <Td>{m.companyName}</Td>
              <Td>
                <Link className="text-brand-700 hover:underline" to={`/subs?memberId=${m.id}`} onClick={(e) => e.stopPropagation()}>
                  {m.activeSubs}
                </Link>
              </Td>
              <Td className={`tabular-nums ${m.debt > 0 ? 'text-red-600' : ''}`}>{m.debt ? fmtVnd(m.debt) : ''}</Td>
              <Td />
            </tr>
          ))}
        </Table>
      )}
      {form && (
        <Modal
          open
          onClose={() => setForm(null)}
          title={form.id ? t('Sửa hội viên') : t('Thêm hội viên')}
          footer={
            <Button onClick={() => save.mutate(form)} loading={save.isPending} disabled={!form.name.trim()}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên')} className="sm:col-span-2">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label={t('Email')}>
              <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label={t('Mã thẻ')}>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </Field>
            <Field label={t('Công ty')}>
              <CompanySelect allowEmpty emptyLabel={t('Không thuộc công ty')} value={form.companyId ?? ''} onChange={(id) => setForm({ ...form, companyId: id || null })} />
            </Field>
            <Field label={t('Ghi chú')} className="sm:col-span-2">
              <Textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> {t('Đang hoạt động')}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}

type CompanyForm = Omit<CompanyDto, 'members' | 'debt' | 'createdAt' | 'id'> & { id: string | null };
const emptyCompany = (): CompanyForm => ({ id: null, name: '', taxCode: '', contactName: '', phone: '', email: '', address: '', note: '', active: true });

function CompanyList() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['companies', q], queryFn: () => api.get<CompanyDto[]>(`/companies?q=${encodeURIComponent(q)}`) });
  const [form, setForm] = useState<CompanyForm | null>(null);
  const save = useMutation({
    mutationFn: ({ id, ...body }: CompanyForm) => (id ? api.put(`/companies/${id}`, body) : api.post('/companies', body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['companies'] });
      setForm(null);
      toast(t('Đã lưu'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const set = (k: keyof CompanyForm) => (e: { target: { value: string } }) => form && setForm({ ...form, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input className="w-64" placeholder={t('Tìm tên, mã số thuế…')} value={q} onChange={(e) => setQ(e.target.value)} />
        {can('member.manage') && (
          <Button className="ml-auto" onClick={() => setForm(emptyCompany())}>
            <Plus size={16} /> {t('Thêm công ty')}
          </Button>
        )}
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có công ty')} />
      ) : (
        <Table head={[t('Tên công ty'), t('Mã số thuế'), t('Người liên hệ'), t('Số điện thoại'), t('Hội viên'), t('Công nợ')]}>
          {list.data.map((c) => (
            <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => can('member.manage') && setForm({ id: c.id, name: c.name, taxCode: c.taxCode, contactName: c.contactName, phone: c.phone, email: c.email, address: c.address, note: c.note, active: c.active })}>
              <Td>
                <span className="font-medium">{c.name}</span> {!c.active && <Badge>{t('Ngừng')}</Badge>}
              </Td>
              <Td>{c.taxCode}</Td>
              <Td>{c.contactName}</Td>
              <Td>{c.phone}</Td>
              <Td>{c.members}</Td>
              <Td className={`tabular-nums ${c.debt > 0 ? 'text-red-600' : ''}`}>{c.debt ? fmtVnd(c.debt) : ''}</Td>
            </tr>
          ))}
        </Table>
      )}
      {form && (
        <Modal
          open
          onClose={() => setForm(null)}
          title={form.id ? t('Sửa công ty') : t('Thêm công ty')}
          footer={
            <Button onClick={() => save.mutate(form)} loading={save.isPending} disabled={!form.name.trim()}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên công ty')} className="sm:col-span-2">
              <Input value={form.name} onChange={set('name')} autoFocus />
            </Field>
            <Field label={t('Mã số thuế')}>
              <Input value={form.taxCode} onChange={set('taxCode')} />
            </Field>
            <Field label={t('Người liên hệ')}>
              <Input value={form.contactName} onChange={set('contactName')} />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={form.phone} onChange={set('phone')} />
            </Field>
            <Field label={t('Email')}>
              <Input value={form.email} onChange={set('email')} />
            </Field>
            <Field label={t('Địa chỉ')} className="sm:col-span-2">
              <Input value={form.address} onChange={set('address')} />
            </Field>
            <Field label={t('Ghi chú')} className="sm:col-span-2">
              <Textarea rows={2} value={form.note} onChange={set('note')} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> {t('Đang hoạt động')}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
