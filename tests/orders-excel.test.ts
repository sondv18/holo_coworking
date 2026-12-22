// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày (coworking): tùy chọn trong Cài đặt > Dữ liệu & sao lưu, mặc định bật, giữ 5 bản gần nhất.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../apps/server/src/core/context.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/app/ordersExcel.ts';
import { localDayStart, MINUTE, type ChargeDto, type InvoiceDto } from '../packages/shared/src/index.ts';
import { Client, makeApp, setupOwner, TZ, type Clock } from './helpers.ts';

const D = '2026-12-16';
const at = (hhmm: string, day = D) => {
  const [h, m] = hhmm.split(':').map(Number);
  return localDayStart(day, TZ) + (h! * 60 + m!) * MINUTE;
};
// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');

let clock: Clock;
let app: FastifyInstance;
let ctx: AppContext;
let c: Client;
let an: string;
let binh: string;
let dir: string;
let keySeq = 0;
const key = () => `xl-key-${++keySeq}-xxxxxxxx`;
const prevDir = process.env.CK_BACKUP_DIR;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coworking-xl-'));
  process.env.CK_BACKUP_DIR = dir;
  clock = { now: at('09:00') };
  ({ app, ctx } = await makeApp({ clock }));
  c = await setupOwner(app);
  await c.ok('PUT', '/shop', { name: 'Cowork Test', timezone: TZ, requireShift: true, openMin: 7 * 60, closeMin: 22 * 60 });
  an = (await c.ok<{ id: string }>('POST', '/members', { name: 'An', phone: '0901' })).id;
  binh = (await c.ok<{ id: string }>('POST', '/members', { name: 'Bình', phone: '0902' })).id;
  await c.ok('POST', '/shifts', { openingCash: 0 });
});
afterEach(async () => {
  await app.close();
  if (prevDir === undefined) delete process.env.CK_BACKUP_DIR;
  else process.env.CK_BACKUP_DIR = prevDir;
  fs.rmSync(dir, { recursive: true, force: true });
});

const charge = (accountId: string, kind: string, name: string, qty: number, unitPrice: number) =>
  c.ok<ChargeDto>('POST', '/charges', { clientKey: key(), accountType: 'member', accountId, kind, name, qty, unitPrice });

/** Một ngày: Bình uống 1 trà 30k trả tiền mặt (10:00); An thuê tủ khóa 100k, hóa đơn lập rồi hủy (11:00). */
async function oneDay(): Promise<InvoiceDto> {
  clock.now = at('10:00');
  const tea = await charge(binh, 'drink', 'Trà', 1, 30_000);
  const paid = await c.ok<InvoiceDto>('POST', '/invoices', { clientKey: key(), accountType: 'member', accountId: binh, chargeIds: [tea.id], pay: { method: 'cash', amount: 30_000 } });
  clock.now = at('11:00');
  const locker = await charge(an, 'other', 'Tủ khóa', 5, 20_000);
  const wrong = await c.ok<InvoiceDto>('POST', '/invoices', { clientKey: key(), accountType: 'member', accountId: an, chargeIds: [locker.id] });
  await c.ok('POST', `/invoices/${wrong.id}/void`, { reason: 'Lập nhầm' });
  return paid;
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có hóa đơn, chi tiết, thu chi; chạy lại không xuất trùng', async () => {
    expect((await c.ok('GET', '/backups/orders-excel')).enabled).toBe(true);
    const out = await oneDay();
    expect(await runDailyOrdersExcel(ctx)).toEqual([]); // ngày đang bán chưa xuất
    clock.now = at('09:00', '2026-12-17');
    expect(await runDailyOrdersExcel(ctx)).toEqual([`DonHang_${D}.xlsx`]);
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(ctx), `DonHang_${D}.xlsx`));
    const table = (name: string) => {
      const ws = wb.getWorksheet(name)!;
      const head = (ws.getRow(1).values as unknown[]).slice(1) as string[];
      return { ws, rows: ws.getSheetValues().slice(2).map((r) => Object.fromEntries(head.map((h, i) => [h, (r as unknown[])[i + 1]]))) };
    };
    const inv = table('Hóa đơn');
    expect(inv.rows.map((r) => [r['Khách / công ty'], r['Loại'], r['Trạng thái'], r['Phải thu'], r['Ghi chú / lý do'] ?? null])).toEqual([
      ['Bình', 'Bán lẻ / dịch vụ', 'Đã thu đủ', 30_000, null],
      ['An', 'Bán lẻ / dịch vụ', 'Đã hủy', 100_000, 'Hủy: Lập nhầm'],
    ]);
    expect(inv.rows[0]!['Số hóa đơn']).toBe(out.code);
    expect(inv.rows[0]!['Đã thu']).toBe(30_000);
    expect(inv.rows[1]!['Còn lại']).toBe(0);
    expect(inv.ws.getRow(2).getCell(13).numFmt).toBe('#,##0');
    // Giờ treo tường của cơ sở (10:00), không phụ thuộc múi giờ của máy chạy test
    expect(inv.ws.getRow(2).getCell(2).numFmt).toBe('hh:mm dd/mm/yyyy');
    expect((inv.rows[0]!['Thời điểm'] as Date).toISOString()).toBe('2026-12-16T10:00:00.000Z');
    const det = table('Chi tiết');
    expect(det.rows.map((r) => [r['Khoản'], r['Số lượng'], r['Thành tiền'], r['Trạng thái'] ?? null])).toEqual([
      ['Trà', 1, 30_000, null],
      ['Tủ khóa', 5, 100_000, 'Đã hủy'],
    ]);
    const pays = table('Thu chi');
    expect(pays.rows.map((r) => [r['Loại'], r['Khách / công ty'], r['Hình thức'], r['Số tiền']])).toEqual([['Thu tiền', 'Bình', 'Tiền mặt', 30_000]]);
  });

  it('API liệt kê và tải về; quản lý không có quyền; tên file lạ bị chặn', async () => {
    await oneDay();
    clock.now = at('09:00', '2026-12-17');
    await runDailyOrdersExcel(ctx);
    await c.login('owner', 'owner12345');
    const list = await c.ok('GET', '/backups/orders-excel');
    expect(list.keep).toBe(5);
    expect(list.items.map((f: { name: string }) => f.name)).toEqual([`DonHang_${D}.xlsx`]);
    const dl = await c.req('GET', `/backups/orders-excel/DonHang_${D}.xlsx/download`);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await c.req('GET', '/backups/orders-excel/..%2Fcoworking.db/download')).statusCode).toBe(422);
    expect((await c.req('GET', '/backups/orders-excel/DonHang_2020-01-01.xlsx/download')).statusCode).toBe(404);
    await c.ok('POST', '/users', { username: 'quanly', fullName: 'Quản lý', role: 'manager', password: 'matkhau-test-1' });
    const m = new Client(app);
    await m.login('quanly', 'matkhau-test-1');
    expect((await m.req('GET', '/backups/orders-excel')).statusCode).toBe(403);
    expect((await m.req('PUT', '/backups/orders-excel', { enabled: false })).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, không xóa file khác', async () => {
    await oneDay();
    const xdir = ordersExcelDir(ctx);
    for (let d = 1; d <= 6; d++) fs.writeFileSync(path.join(xdir, `DonHang_2026-12-0${d}.xlsx`), 'x');
    fs.writeFileSync(path.join(xdir, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(ctx, D)).toBe(`DonHang_${D}.xlsx`);
    expect(fs.readdirSync(xdir).filter((f) => f.startsWith('DonHang_')).sort()).toEqual([
      'DonHang_2026-12-03.xlsx',
      'DonHang_2026-12-04.xlsx',
      'DonHang_2026-12-05.xlsx',
      'DonHang_2026-12-06.xlsx',
      `DonHang_${D}.xlsx`,
    ]);
    expect(fs.existsSync(path.join(xdir, 'ghi-chu.txt'))).toBe(true);
  });

  it('máy tắt nhiều ngày: xuất bù, ngày không có đơn không tạo file; tắt tùy chọn thì không xuất', async () => {
    expect(await exportOrdersExcel(ctx, D)).toBeNull();
    await oneDay();
    clock.now = at('09:00', '2026-12-20');
    expect(await runDailyOrdersExcel(ctx)).toEqual([`DonHang_${D}.xlsx`]);
    expect(ctx.getMeta('orders_excel_last_day')).toBe('2026-12-19');

    await c.login('owner', 'owner12345');
    expect((await c.ok('PUT', '/backups/orders-excel', { enabled: false })).enabled).toBe(false);
    expect((await c.ok('GET', '/backups/orders-excel')).enabled).toBe(false);
    fs.rmSync(path.join(ordersExcelDir(ctx), `DonHang_${D}.xlsx`));
    ctx.setMeta('orders_excel_last_day', '');
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(ctx))).toEqual([]);
  });
});
