// SPDX-License-Identifier: GPL-3.0-or-later
// Danh mục: không gian (chỗ linh hoạt, chỗ cố định, văn phòng riêng, phòng họp), gói thuê, dịch vụ phát sinh,
// lịch bảo trì / khóa không gian (BR-S).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import {
  PERIOD_UNIT_LABELS,
  PERIOD_UNITS,
  SERVICE_KINDS,
  SPACE_KIND_LABELS,
  SPACE_KINDS,
  USAGE_MODE_LABELS,
  USAGE_MODES,
  CHARGE_KIND_LABELS,
  type BlockDto,
  type PeriodUnit,
  type PlanDto,
  type ServiceDto,
  type ServiceKind,
  type SpaceDto,
  type SpaceKind,
  type UsageMode,
} from '@coworking/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from '../components/ui.tsx';
import { ReasonModal, Table, Td, msOf, usePlans, useServices, useSpaces, useTz } from '../components/kit.tsx';

type Tab = 'spaces' | 'plans' | 'services' | 'blocks';

export default function Catalog() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<Tab>(can('catalog.manage') ? 'spaces' : 'blocks');
  const items: { id: Tab; label: string }[] = [
    ...(can('catalog.manage')
      ? [
          { id: 'spaces' as Tab, label: t('Không gian') },
          { id: 'plans' as Tab, label: t('Gói thuê') },
          { id: 'services' as Tab, label: t('Dịch vụ') },
        ]
      : []),
    { id: 'blocks', label: t('Bảo trì') },
  ];
  return (
    <div>
      <PageHeader tour="catalog-header" title={t('Không gian & gói')} />
      <Tabs tour="catalog-tabs" value={tab} onChange={setTab} items={items} />
      {tab === 'spaces' && <Spaces />}
      {tab === 'plans' && <Plans />}
      {tab === 'services' && <Services />}
      {tab === 'blocks' && <Blocks />}
    </div>
  );
}

function useSave<T extends { id: string | null }>(path: string, key: string, done: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: T) => (id ? api.put(`${path}/${id}`, body) : api.post(path, body)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [key] });
      done();
      toast(t('Đã lưu'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
}

const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));

// ---------- không gian
type SpaceForm = Omit<SpaceDto, 'id' | 'inUse' | 'holder' | 'maintenance'> & { id: string | null };
const emptySpace = (): SpaceForm => ({ id: null, code: '', name: '', kind: 'hot_desk', floor: '', capacity: 1, areaM2: 0, amenities: '', priceHour: 0, priceDay: 0, priceMonth: 0, sort: 0, active: true });

function Spaces() {
  const list = useSpaces();
  const [f, setF] = useState<SpaceForm | null>(null);
  const save = useSave<SpaceForm>('/spaces', 'spaces', () => setF(null));
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setF(emptySpace())}>
          <Plus size={16} /> {t('Thêm không gian')}
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có không gian')} />
      ) : (
        <Table head={[t('Mã'), t('Tên'), t('Loại'), t('Tầng'), t('Sức chứa'), t('Giá giờ'), t('Vé ngày'), t('Giá tháng'), t('Đang dùng'), '']}>
          {list.data.map((s) => (
            <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setF({ ...s })}>
              <Td className="font-mono text-xs">{s.code}</Td>
              <Td className="font-medium">{s.name}</Td>
              <Td>{t(SPACE_KIND_LABELS[s.kind])}</Td>
              <Td>{s.floor}</Td>
              <Td>{s.capacity}</Td>
              <Td className="tabular-nums">{s.priceHour ? fmtVnd(s.priceHour) : ''}</Td>
              <Td className="tabular-nums">{s.priceDay ? fmtVnd(s.priceDay) : ''}</Td>
              <Td className="tabular-nums">{s.priceMonth ? fmtVnd(s.priceMonth) : ''}</Td>
              <Td>
                {s.inUse > 0 ? (s.kind === 'hot_desk' || s.kind === 'fixed_desk' ? `${s.inUse}/${s.capacity}` : t('Có')) : ''}
                {s.holder && <div className="text-xs text-slate-500">{s.holder}</div>}
              </Td>
              <Td>
                {s.maintenance && <Badge color="amber">{t('Bảo trì')}</Badge>} {!s.active && <Badge>{t('Ngừng')}</Badge>}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {f && (
        <Modal
          open
          wide
          onClose={() => setF(null)}
          title={f.id ? t('Sửa không gian') : t('Thêm không gian')}
          footer={
            <Button onClick={() => save.mutate(f)} loading={save.isPending} disabled={!f.code.trim() || !f.name.trim()}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('Mã')}>
              <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
            </Field>
            <Field label={t('Tên')} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label={t('Loại')}>
              <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as SpaceKind })}>
                {SPACE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(SPACE_KIND_LABELS[k])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Tầng / khu')}>
              <Input value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })} />
            </Field>
            <Field label={f.kind === 'hot_desk' ? t('Số chỗ') : t('Số người tối đa')}>
              <Input type="number" min={1} value={f.capacity} onChange={(e) => setF({ ...f, capacity: Math.max(1, num(e.target.value)) })} />
            </Field>
            <Field label={t('Giá giờ')} hint={f.kind === 'meeting_room' ? t('Giá thuê phòng họp theo giờ.') : t('Chỗ ngồi: phí vượt giờ cho gói theo giờ.')}>
              <Input type="number" min={0} step={1000} value={f.priceHour} onChange={(e) => setF({ ...f, priceHour: num(e.target.value) })} />
            </Field>
            <Field label={t('Vé ngày')} hint={t('Chỗ linh hoạt: giá cho khách không có gói.')}>
              <Input type="number" min={0} step={1000} value={f.priceDay} onChange={(e) => setF({ ...f, priceDay: num(e.target.value) })} />
            </Field>
            <Field label={t('Giá tháng')} hint={t('Văn phòng riêng: gợi ý khi lập hợp đồng.')}>
              <Input type="number" min={0} step={100000} value={f.priceMonth} onChange={(e) => setF({ ...f, priceMonth: num(e.target.value) })} />
            </Field>
            <Field label={t('Diện tích (m²)')}>
              <Input type="number" min={0} value={f.areaM2} onChange={(e) => setF({ ...f, areaM2: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
            <Field label={t('Tiện ích')} className="sm:col-span-2">
              <Input value={f.amenities} onChange={(e) => setF({ ...f, amenities: e.target.value })} />
            </Field>
            <Field label={t('Thứ tự')}>
              <Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Math.round(Number(e.target.value) || 0) })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {t('Đang dùng')}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- gói thuê
type PlanForm = Omit<PlanDto, 'id' | 'sold'> & { id: string | null };
const emptyPlan = (): PlanForm => ({ id: null, name: '', seat: 'hot_desk', unit: 'month', count: 1, usage: 'unlimited', quota: 0, meetingMinutes: 0, printPages: 0, guestPasses: 0, price: 0, sort: 0, active: true });

function Plans() {
  const list = usePlans();
  const [f, setF] = useState<PlanForm | null>(null);
  const save = useSave<PlanForm>('/plans', 'plans', () => setF(null));
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setF(emptyPlan())}>
          <Plus size={16} /> {t('Thêm gói')}
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có gói')} />
      ) : (
        <Table head={[t('Tên gói'), t('Chỗ'), t('Thời hạn'), t('Sử dụng'), t('Giờ phòng họp'), t('Trang in'), t('Lượt khách'), t('Giá'), t('Đã bán'), '']}>
          {list.data.map((p) => (
            <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setF({ ...p })}>
              <Td className="font-medium">{p.name}</Td>
              <Td>{t(SPACE_KIND_LABELS[p.seat])}</Td>
              <Td>
                {p.count} {t(PERIOD_UNIT_LABELS[p.unit])}
              </Td>
              <Td>
                {t(USAGE_MODE_LABELS[p.usage])}
                {p.usage === 'entries' ? ` · ${p.quota}` : p.usage === 'hours' ? ` · ${p.quota}h` : ''}
              </Td>
              <Td>{p.meetingMinutes ? p.meetingMinutes / 60 : ''}</Td>
              <Td>{p.printPages || ''}</Td>
              <Td>{p.guestPasses || ''}</Td>
              <Td className="tabular-nums">{fmtVnd(p.price)}</Td>
              <Td>{p.sold}</Td>
              <Td>{!p.active && <Badge>{t('Ngừng')}</Badge>}</Td>
            </tr>
          ))}
        </Table>
      )}
      {f && (
        <Modal
          open
          wide
          onClose={() => setF(null)}
          title={f.id ? t('Sửa gói') : t('Thêm gói')}
          footer={
            <Button onClick={() => save.mutate(f)} loading={save.isPending} disabled={!f.name.trim()}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <p className="text-sm text-slate-500 sm:col-span-3">{t('Gói đã bán giữ nguyên điều kiện lúc bán: sửa gói chỉ áp dụng cho lần bán sau.')}</p>
            <Field label={t('Tên gói')} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label={t('Loại chỗ')}>
              <Select value={f.seat} onChange={(e) => setF({ ...f, seat: e.target.value as PlanForm['seat'] })}>
                <option value="hot_desk">{t(SPACE_KIND_LABELS.hot_desk)}</option>
                <option value="fixed_desk">{t(SPACE_KIND_LABELS.fixed_desk)}</option>
              </Select>
            </Field>
            <Field label={t('Thời hạn')}>
              <Input type="number" min={1} max={36} value={f.count} onChange={(e) => setF({ ...f, count: Math.max(1, num(e.target.value)) })} />
            </Field>
            <Field label={t('Đơn vị')}>
              <Select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value as PeriodUnit })}>
                {PERIOD_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t(PERIOD_UNIT_LABELS[u])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Giá')}>
              <Input type="number" min={0} step={10000} value={f.price} onChange={(e) => setF({ ...f, price: num(e.target.value) })} />
            </Field>
            <Field label={t('Cách sử dụng')}>
              <Select value={f.usage} onChange={(e) => setF({ ...f, usage: e.target.value as UsageMode })}>
                {USAGE_MODES.map((u) => (
                  <option key={u} value={u}>
                    {t(USAGE_MODE_LABELS[u])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={f.usage === 'hours' ? t('Số giờ ngồi') : t('Số lượt vào')}>
              <Input type="number" min={0} disabled={f.usage === 'unlimited'} value={f.quota} onChange={(e) => setF({ ...f, quota: num(e.target.value) })} />
            </Field>
            <Field label={t('Phút phòng họp kèm gói')}>
              <Input type="number" min={0} step={30} value={f.meetingMinutes} onChange={(e) => setF({ ...f, meetingMinutes: num(e.target.value) })} />
            </Field>
            <Field label={t('Trang in kèm gói')}>
              <Input type="number" min={0} value={f.printPages} onChange={(e) => setF({ ...f, printPages: num(e.target.value) })} />
            </Field>
            <Field label={t('Lượt khách miễn phí')}>
              <Input type="number" min={0} value={f.guestPasses} onChange={(e) => setF({ ...f, guestPasses: num(e.target.value) })} />
            </Field>
            <Field label={t('Thứ tự')}>
              <Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Math.round(Number(e.target.value) || 0) })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {t('Đang bán')}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- dịch vụ
type ServiceForm = Omit<ServiceDto, 'id'> & { id: string | null };

function Services() {
  const list = useServices();
  const [f, setF] = useState<ServiceForm | null>(null);
  const save = useSave<ServiceForm>('/services', 'services', () => setF(null));
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setF({ id: null, name: '', kind: 'drink', unit: '', price: 0, sort: 0, active: true })}>
          <Plus size={16} /> {t('Thêm dịch vụ')}
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Chưa có dịch vụ')} />
      ) : (
        <Table head={[t('Tên'), t('Loại'), t('Đơn vị'), t('Giá'), '']}>
          {list.data.map((s) => (
            <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setF({ ...s })}>
              <Td className="font-medium">{s.name}</Td>
              <Td>{t(CHARGE_KIND_LABELS[s.kind])}</Td>
              <Td>{s.unit}</Td>
              <Td className="tabular-nums">{fmtVnd(s.price)}</Td>
              <Td>{!s.active && <Badge>{t('Ngừng')}</Badge>}</Td>
            </tr>
          ))}
        </Table>
      )}
      {f && (
        <Modal
          open
          onClose={() => setF(null)}
          title={f.id ? t('Sửa dịch vụ') : t('Thêm dịch vụ')}
          footer={
            <Button onClick={() => save.mutate(f)} loading={save.isPending} disabled={!f.name.trim()}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên')} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label={t('Loại')} hint={f.kind === 'print' ? t('In ấn: trừ trang in trong gói trước khi tính tiền.') : undefined}>
              <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ServiceKind })}>
                {SERVICE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(CHARGE_KIND_LABELS[k])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Đơn vị')}>
              <Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
            </Field>
            <Field label={t('Giá')}>
              <Input type="number" min={0} step={1000} value={f.price} onChange={(e) => setF({ ...f, price: num(e.target.value) })} />
            </Field>
            <Field label={t('Thứ tự')}>
              <Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Math.round(Number(e.target.value) || 0) })} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {t('Đang bán')}
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- bảo trì
function Blocks() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const tz = useTz();
  const spaces = useSpaces();
  const list = useQuery({ queryKey: ['blocks'], queryFn: () => api.get<BlockDto[]>('/blocks') });
  const [f, setF] = useState<{ spaceId: string; fromDay: string; from: string; toDay: string; to: string; reason: string } | null>(null);
  const [removing, setRemoving] = useState<BlockDto | null>(null);
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['blocks'] });
    void qc.invalidateQueries({ queryKey: ['spaces'] });
    void qc.invalidateQueries({ queryKey: ['calendar'] });
    toast(msg);
  };
  const add = useMutation({
    mutationFn: () => api.post('/blocks', { spaceId: f!.spaceId, start: msOf(f!.fromDay, f!.from, tz), end: msOf(f!.toDay, f!.to, tz), reason: f!.reason }),
    onSuccess: () => {
      setF(null);
      done(t('Đã đặt lịch bảo trì'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const del = useMutation({
    mutationFn: (b: BlockDto) => api.del(`/blocks/${b.id}`),
    onSuccess: () => {
      setRemoving(null);
      done(t('Đã bỏ lịch bảo trì'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <div className="space-y-3">
      {can('space.maintain') && (
        <div className="flex justify-end">
          <Button onClick={() => setF({ spaceId: '', fromDay: todayIso(), from: '08:00', toDay: todayIso(), to: '12:00', reason: '' })}>
            <Plus size={16} /> {t('Đặt lịch bảo trì')}
          </Button>
        </div>
      )}
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có lịch bảo trì')} />
      ) : (
        <Table head={[t('Không gian'), t('Từ'), t('Đến'), t('Lý do'), '']}>
          {list.data.map((b) => (
            <tr key={b.id}>
              <Td className="font-medium">{b.spaceName}</Td>
              <Td>{fmtDateTime(b.start)}</Td>
              <Td>{fmtDateTime(b.end)}</Td>
              <Td>{b.reason}</Td>
              <Td className="text-right">
                {can('space.maintain') && (
                  <Button size="xs" variant="ghost" onClick={() => setRemoving(b)} aria-label={t('Bỏ')}>
                    <Trash2 size={14} />
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {f && (
        <Modal
          open
          onClose={() => setF(null)}
          title={t('Đặt lịch bảo trì')}
          footer={
            <Button onClick={() => add.mutate()} loading={add.isPending} disabled={!f.spaceId || f.reason.trim().length < 3}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Không gian')} className="sm:col-span-2">
              <Select value={f.spaceId} onChange={(e) => setF({ ...f, spaceId: e.target.value })}>
                <option value="">{t('Chọn không gian')}</option>
                {(spaces.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Từ ngày')}>
              <Input type="date" value={f.fromDay} onChange={(e) => setF({ ...f, fromDay: e.target.value })} />
            </Field>
            <Field label={t('Giờ')}>
              <Input type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            </Field>
            <Field label={t('Đến ngày')}>
              <Input type="date" value={f.toDay} onChange={(e) => setF({ ...f, toDay: e.target.value })} />
            </Field>
            <Field label={t('Giờ')}>
              <Input type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </Field>
            <Field label={t('Lý do')} className="sm:col-span-2">
              <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
      {removing && (
        <ReasonModal title={t('Bỏ lịch bảo trì {s}', { s: removing.spaceName })} optional busy={del.isPending} onClose={() => setRemoving(null)} onSubmit={() => del.mutate(removing)} confirmLabel={t('Bỏ')} />
      )}
    </div>
  );
}
