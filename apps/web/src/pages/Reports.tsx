// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo theo kỳ: doanh thu theo loại khoản và theo không gian, tiền thu theo hình thức, công suất chỗ ngồi
// và phòng họp, tỷ lệ lấp đầy văn phòng, tỷ lệ gia hạn, đối soát sử dụng gói; xuất Excel (BR-R).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { BALANCE_LABELS, CHARGE_KIND_LABELS, PAY_METHOD_LABELS, PAY_METHODS, SPACE_KIND_LABELS, type ReportDto } from '@coworking/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtNum, fmtVnd, todayIso } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Input, Loading, PageHeader } from '../components/ui.tsx';
import { Info, Table, Td } from '../components/kit.tsx';

export default function Reports() {
  const [from, setFrom] = useState(`${todayIso().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayIso());
  const q = useQuery({ queryKey: ['reports', from, to], queryFn: () => api.get<ReportDto>(`/reports?from=${from}&to=${to}`), enabled: !!from && !!to });
  const exportX = async () => {
    try {
      await download(`/reports/export?from=${from}&to=${to}`, 'bao-cao.xlsx');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const r = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        tour="reports-filter"
        title={t('Báo cáo')}
        actions={
          <>
            <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
            <Button data-tour="reports-export" variant="outline" onClick={() => void exportX()}>
              <Download size={16} /> {t('Xuất Excel')}
            </Button>
          </>
        }
      />
      {/* Ba thẻ đầu luôn có (cả khi đang tải) để bước Hướng dẫn chỉ vào được ngay từ lúc vào màn */}
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card tour="reports-revenue" title={t('Doanh thu')}>
          {!r ? (
            <Loading />
          ) : (
            <>
              <Info label={t('Tổng phát sinh')}>{fmtVnd(r.revenue.gross)}</Info>
              <Info label={t('Giảm giá')}>−{fmtVnd(r.revenue.discount)}</Info>
              <Info label={t('Điều chỉnh')}>{fmtVnd(r.revenue.adjustments)}</Info>
              <Info label={t('Doanh thu thuần')}>
                <b>{fmtVnd(r.revenue.net)}</b>
              </Info>
              <Info label={t('Gói đã bán')}>{r.subsSold}</Info>
            </>
          )}
        </Card>
        <Card title={t('Tiền thu')}>
          {!r ? (
            <Loading />
          ) : (
            <>
              {PAY_METHODS.map((m) => (
                <Info key={m} label={t(PAY_METHOD_LABELS[m])}>
                  {fmtVnd(r.collected[m])}
                </Info>
              ))}
              <Info label={t('Đã hoàn')}>−{fmtVnd(r.refunds)}</Info>
            </>
          )}
        </Card>
        <Card tour="reports-capacity" title={t('Công suất')}>
          {!r ? (
            <Loading />
          ) : (
            <>
              <Info label={t('Chỗ linh hoạt')}>
                {r.desk.pct}% · {t('{n} lượt', { n: r.desk.visits })}
              </Info>
              <Info label={t('Thời gian ngồi trung bình')}>{t('{m} phút', { m: r.desk.avgMinutes })}</Info>
              <Info label={t('Văn phòng lấp đầy')}>
                {r.offices.occupied}/{r.offices.total} · {r.offices.pct}%
              </Info>
              <Info label={t('Tỷ lệ gia hạn')}>
                {r.renewal.renewed}/{r.renewal.ended} · {r.renewal.pct}%
              </Info>
            </>
          )}
        </Card>
        {r && (
          <>
            <Card title={t('Theo loại khoản')}>
              {r.byKind.map((k) => (
                <Info key={k.kind} label={t(CHARGE_KIND_LABELS[k.kind])}>
                  {fmtVnd(k.amount)}
                </Info>
              ))}
            </Card>
            <Card title={t('Theo không gian')}>
              {r.bySpace.map((s) => (
                <Info key={s.spaceId || 'none'} label={`${s.spaceName || t('Không gắn không gian')}${s.kind ? ` · ${t(SPACE_KIND_LABELS[s.kind])}` : ''}`}>
                  {fmtVnd(s.amount)}
                </Info>
              ))}
            </Card>
            <Card title={t('Đối soát sử dụng gói')}>
              {r.usage.map((u) => (
                <Info key={u.kind} label={t(BALANCE_LABELS[u.kind])}>
                  {fmtNum(u.used)}
                  {u.restored ? ` (${t('hoàn')} ${fmtNum(u.restored)})` : ''}
                </Info>
              ))}
            </Card>
            <div className="xl:col-span-3">
              <Table head={[t('Phòng họp'), t('Lượt đặt'), t('Giờ đã đặt'), t('Công suất'), t('Hủy'), t('Không đến')]}>
                {r.rooms.map((m) => (
                  <tr key={m.spaceId}>
                    <Td className="font-medium">{m.name}</Td>
                    <Td>{m.bookings}</Td>
                    <Td className="tabular-nums">{fmtNum(Math.round((m.bookedMinutes / 60) * 10) / 10)}</Td>
                    <Td className="tabular-nums">{m.pct}%</Td>
                    <Td>{m.cancelled}</Td>
                    <Td>{m.noShow}</Td>
                  </tr>
                ))}
              </Table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
