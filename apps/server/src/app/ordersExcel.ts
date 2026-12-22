// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO (mẫu: HOLO POS): phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { CHARGE_KIND_LABELS, localClock, localDayStart, nextDay, type ChargeKind, type InvoiceLineDto } from '@coworking/shared';
import type { AppContext } from '../core/context.ts';
import { backupOptions } from '../core/backup.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { shopDay } from './shop.ts';
import { shopTz } from './common.ts';

/** Số file Excel giữ lại. */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export interface SheetColumn {
  key: string;
  header: string;
  type?: 'text' | 'money' | 'number' | 'datetime';
}
export interface Sheet {
  title: string;
  columns: SheetColumn[];
  rows: Record<string, string | number | null | undefined>[];
}

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('backupOrdersExcel', true);
}

export function setOrdersExcelEnabled(ctx: AppContext, on: boolean): void {
  ctx.setSetting('backupOrdersExcel', on);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupOptions(ctx.opts.dataDir).dir, 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const fileName = (day: string) => `DonHang_${day}.xlsx`;

/** Ngày (yyyy-mm-dd) cách hôm nay `back` ngày theo múi giờ của quán (lấy giữa trưa ngày trước: an toàn với giờ mùa hè). */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = shopTz(ctx);
  return shopDay(ctx, localDayStart(shopDay(ctx), tz) - back * DAY_MS + 12 * 3600_000);
}

const METHOD: Record<string, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ', deposit: 'Cấn trừ cọc' };
const INV_KIND: Record<string, string> = { sale: 'Bán lẻ / dịch vụ', plan: 'Gói thành viên', monthly: 'Thuê văn phòng tháng', settlement: 'Thanh lý hợp đồng' };
const PAY_KIND: Record<string, string> = { deposit_in: 'Nhận cọc', deposit_out: 'Trả / cấn trừ cọc', payment: 'Thu tiền', refund: 'Hoàn tiền' };
const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày.
 * HOLO Coworking: trang Hóa đơn (bán lẻ / vé ngày / phòng họp, gói thành viên chỗ ngồi, thuê văn phòng tháng, thanh lý
 * lập trong ngày; hóa đơn bị hủy trong ngày (theo nhật ký) kèm lý do; chứng từ điều chỉnh) + trang Chi tiết (các khoản trên hóa đơn:
 * gói, vé ngày, quá giờ, khách, phòng họp, in ấn, đồ uống, tiền thuê…) + trang Thu chi (thu, hoàn, nhận / trả cọc trong ngày).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const tz = shopTz(ctx);
  const start = localDayStart(day, tz);
  const end = localDayStart(nextDay(day), tz);
  const invs = ctx.db.all<Row>(
    `SELECT i.*, c.code AS contract_code, i.account_name AS tenant, sp.name AS room_name, u.full_name AS creator,
            (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0) FROM payments p WHERE p.invoice_id = i.id AND p.kind IN ('payment','refund')) AS paid,
            (SELECT COALESCE(SUM(a.amount), 0) FROM invoice_adjustments a WHERE a.invoice_id = i.id) AS adjusted
     FROM invoices i LEFT JOIN contracts c ON c.id = i.contract_id LEFT JOIN spaces sp ON sp.id = c.space_id
       LEFT JOIN users u ON u.id = i.created_by
     WHERE (i.created_at >= ? AND i.created_at < ?)
        OR (i.voided = 1 AND EXISTS (SELECT 1 FROM audit_log l WHERE l.action = 'invoice.void' AND l.entity_id = i.id AND l.created_at >= ? AND l.created_at < ?))
     ORDER BY i.created_at, i.code`,
    start,
    end,
    start,
    end,
  );
  const adjs = ctx.db.all<Row>(
    `SELECT a.*, i.code AS invoice_code, i.period, c.code AS contract_code, i.account_name AS tenant, sp.name AS room_name, u.full_name AS creator
     FROM invoice_adjustments a JOIN invoices i ON i.id = a.invoice_id LEFT JOIN contracts c ON c.id = i.contract_id
       LEFT JOIN spaces sp ON sp.id = c.space_id LEFT JOIN users u ON u.id = a.created_by
     WHERE a.created_at >= ? AND a.created_at < ? ORDER BY a.created_at`,
    start,
    end,
  );
  const pays = ctx.db.all<Row>(
    `SELECT p.*, i.code AS invoice_code, c.code AS contract_code, sp.name AS room_name, u.full_name AS creator,
            COALESCE(i.account_name, co.name, mb.name, '') AS tenant
     FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN contracts c ON c.id = COALESCE(p.contract_id, i.contract_id)
       LEFT JOIN spaces sp ON sp.id = c.space_id LEFT JOIN users u ON u.id = p.created_by
       LEFT JOIN companies co ON p.account_type = 'company' AND co.id = p.account_id
       LEFT JOIN members mb ON p.account_type = 'member' AND mb.id = p.account_id
     WHERE p.created_at >= ? AND p.created_at < ? ORDER BY p.created_at, p.code`,
    start,
    end,
  );

  type R = Sheet['rows'][number] & { _at: number };
  const rows: R[] = invs.map((i) => {
    const total = i.subtotal - i.discount + i.adjusted;
    return {
      _at: i.created_at,
      code: i.code,
      at: i.created_at,
      kind: INV_KIND[i.kind] ?? i.kind,
      period: i.period,
      status: i.voided ? 'Đã hủy' : i.paid >= total ? 'Đã thu đủ' : i.paid > 0 ? 'Thu một phần' : 'Chưa thu',
      contract: i.contract_code ?? '',
      tenant: i.tenant,
      room: i.room_name ?? '',
      due: dmy(i.due_date),
      subtotal: i.subtotal,
      discount: i.discount,
      adjusted: i.adjusted,
      total,
      paid: i.paid,
      remain: i.voided ? 0 : Math.max(0, total - i.paid),
      creator: i.creator ?? '',
      ref: '',
      note: i.voided ? `Hủy: ${i.void_reason}` : [i.discount_reason ? `Giảm giá: ${i.discount_reason}` : '', i.note].filter(Boolean).join('; '),
    };
  });
  for (const a of adjs)
    rows.push({
      _at: a.created_at,
      code: '',
      at: a.created_at,
      kind: 'Điều chỉnh',
      period: a.period,
      status: a.amount < 0 ? 'Giảm' : 'Tăng',
      contract: a.contract_code ?? '',
      tenant: a.tenant,
      room: a.room_name ?? '',
      adjusted: a.amount,
      creator: a.creator ?? '',
      ref: a.invoice_code,
      note: a.reason,
    });
  rows.sort((x, y) => x._at - y._at);

  const details: Sheet['rows'] = [];
  for (const i of invs)
    for (const l of JSON.parse(i.lines_json) as InvoiceLineDto[])
      details.push({
        code: i.code,
        room: i.tenant,
        kind: CHARGE_KIND_LABELS[l.kind as ChargeKind] ?? l.kind,
        name: l.name,
        detail: l.detail,
        qty: l.qty,
        price: l.unitPrice,
        amount: l.amount,
        status: i.voided ? 'Đã hủy' : '',
      });

  return [
    {
      title: 'Hóa đơn',
      columns: [
        { key: 'code', header: 'Số hóa đơn' },
        { key: 'at', header: 'Thời điểm', type: 'datetime' },
        { key: 'kind', header: 'Loại' },
        { key: 'period', header: 'Kỳ' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'contract', header: 'Hợp đồng' },
        { key: 'tenant', header: 'Khách / công ty' },
        { key: 'room', header: 'Văn phòng' },
        { key: 'due', header: 'Hạn thanh toán' },
        { key: 'subtotal', header: 'Tiền hóa đơn', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'adjusted', header: 'Điều chỉnh', type: 'money' },
        { key: 'total', header: 'Phải thu', type: 'money' },
        { key: 'paid', header: 'Đã thu', type: 'money' },
        { key: 'remain', header: 'Còn lại', type: 'money' },
        { key: 'creator', header: 'Người lập' },
        { key: 'ref', header: 'Hóa đơn gốc' },
        { key: 'note', header: 'Ghi chú / lý do' },
      ],
      rows: rows.map(({ _at: _, ...r }) => r),
    },
    {
      title: 'Chi tiết',
      columns: [
        { key: 'code', header: 'Số hóa đơn' },
        { key: 'room', header: 'Khách / công ty' },
        { key: 'kind', header: 'Loại' },
        { key: 'name', header: 'Khoản' },
        { key: 'detail', header: 'Diễn giải' },
        { key: 'qty', header: 'Số lượng', type: 'number' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'amount', header: 'Thành tiền', type: 'money' },
        { key: 'status', header: 'Trạng thái' },
      ],
      rows: details,
    },
    {
      title: 'Thu chi',
      columns: [
        { key: 'code', header: 'Số phiếu' },
        { key: 'at', header: 'Thời điểm', type: 'datetime' },
        { key: 'kind', header: 'Loại' },
        { key: 'contract', header: 'Hợp đồng' },
        { key: 'tenant', header: 'Khách / công ty' },
        { key: 'room', header: 'Văn phòng' },
        { key: 'invoice', header: 'Hóa đơn' },
        { key: 'method', header: 'Hình thức' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'creator', header: 'Người thu / chi' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: pays.map((p) => ({
        code: p.code,
        at: p.created_at,
        kind: PAY_KIND[p.kind] ?? p.kind,
        contract: p.contract_code ?? '',
        tenant: p.tenant,
        room: p.room_name ?? '',
        invoice: p.invoice_code ?? '',
        method: METHOD[p.method] ?? p.method,
        amount: p.kind === 'refund' || p.kind === 'deposit_out' ? -p.amount : p.amount,
        creator: p.creator ?? '',
        note: p.note,
      })),
    },
  ];
}

/** Giờ địa phương của quán dưới dạng ngày Excel (Excel không có múi giờ: ghi đúng giờ treo tường). */
function excelDate(ms: number, tz: string | undefined): Date {
  const c = localClock(ms, tz);
  const [y, m, d] = c.day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, Math.floor(c.minute / 60), c.minute % 60));
}

async function toXlsx(ctx: AppContext, sheets: Sheet[]): Promise<Buffer> {
  const tz = shopTz(ctx);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HOLO';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.type === 'datetime' ? 18 : c.type === 'money' ? 14 : Math.min(40, Math.max(12, c.header.length + 2)),
      style: c.type === 'money' ? { numFmt: '#,##0' } : c.type === 'datetime' ? { numFmt: 'hh:mm dd/mm/yyyy' } : {},
    }));
    ws.getRow(1).font = { bold: true };
    for (const r of s.rows) {
      const out: Record<string, unknown> = {};
      for (const c of s.columns) {
        const v = r[c.key];
        if (v === null || v === undefined || v === '') out[c.key] = null;
        else if (c.type === 'datetime') out[c.key] = typeof v === 'number' ? excelDate(v, tz) : v;
        else if (c.type === 'money' || c.type === 'number') out[c.key] = Number(v);
        else out[c.key] = v;
      }
      ws.addRow(out);
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  if (!DAY_RE.test(day)) throw badRequest('Ngày không hợp lệ');
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const buf = await toXlsx(ctx, sheets);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), buf);
  prune(dir);
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì quán còn đang bán.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

/** Hẹn giờ: kiểm tra mỗi giờ (lần đầu sau 1 phút). */
export function scheduleDailyOrdersExcel(ctx: AppContext, log: (msg: string, err?: unknown) => void): NodeJS.Timeout {
  const tick = () => {
    runDailyOrdersExcel(ctx).then(
      (files) => files.length && log(`orders excel ok: ${files.join(', ')}`),
      (e) => log('orders excel failed', e),
    );
  };
  setTimeout(tick, 60_000).unref();
  const t = setInterval(tick, 3600_000);
  t.unref();
  return t;
}

export function listOrdersExcel(ctx: AppContext): { name: string; size: number; createdAt: number }[] {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((name) => {
      const st = fs.statSync(path.join(dir, name));
      return { name, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
