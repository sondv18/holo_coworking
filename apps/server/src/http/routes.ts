// SPDX-License-Identifier: GPL-3.0-or-later
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import {
  AdjustInput, AuditQuery, BlockInput, ChangePasswordInput, ChargeInput, ChargeQuery, CheckinInput, CloseShiftInput, CompanyInput, ContractEditInput, ContractInput,
  DepositInput, GenerateInput, GuestInput, InvoiceCreateInput, InvoiceQuery, LoginInput, MemberInput, OpenShiftInput, PaymentInput, PlanInput, PolicyInput, RefundInput,
  RenewInput, ReportQuery, RoomBookingInput, RoomCancelInput, RoomNoShowInput, RoomQuery, RoomQuoteQuery, RoomRescheduleInput, SellInput, ServiceInput, SetupInput, ShopInput,
  SpaceInput, SubCancelInput, SubQuery, TerminateInput, UserInput, VisitQuery, VisitVoidInput, VoidInput, permissionsOf, translate, type MeDto,
} from '@coworking/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { forbidden, unauthorized } from '../core/errors.ts';
import * as auth from '../app/auth.ts';
import { resetTopPassword, topAccounts } from '../app/recovery.ts';
import * as users from '../app/users.ts';
import * as shop from '../app/shop.ts';
import * as catalog from '../app/catalog.ts';
import * as members from '../app/members.ts';
import * as subs from '../app/subs.ts';
import * as visits from '../app/visits.ts';
import * as rooms from '../app/rooms.ts';
import * as contracts from '../app/contracts.ts';
import * as charges from '../app/charges.ts';
import * as billing from '../app/billing.ts';
import * as audit from '../app/audit.ts';
import * as demo from '../app/demo.ts';
import * as reports from '../app/reports.ts';
import { getPolicy } from '../app/common.ts';
import { requirePerm } from '../app/perm.ts';
import { reqLang, SESSION_COOKIE } from './app.ts';
import { backupOptions, createBackup, listBackups } from '../core/backup.ts';
import * as ordersExcel from '../app/ordersExcel.ts';
import { checkForUpdate } from '../app/updateCheck.ts';
import { EXIT_INSTALL_UPDATE, prepareInstall, startUpdate, updateState } from '../app/selfUpdate.ts';

const actorOf = (req: FastifyRequest): Actor => {
  if (!req.actor) throw unauthorized();
  return req.actor;
};
const Id = z.object({ id: z.string().min(1).max(64) });

export async function registerRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  /** Đóng máy chủ sau khi trả lời xong; launcher đọc mã thoát để biết việc tiếp theo. */
  const exitSoon = (code: number) => {
    if (ctx.opts.exit) return ctx.opts.exit(code);
    setTimeout(() => {
      app.close().finally(() => {
        ctx.db.close();
        process.exit(code);
      });
    }, 100);
  };
  /** Máy khác trong mạng LAN không được đóng phần mềm và mở bộ cài trên máy này. */
  const onThisPc = (req: FastifyRequest) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);
  const ownerHere = (req: FastifyRequest) => {
    if (actorOf(req).role !== 'owner') throw forbidden();
    if (!onThisPc(req)) throw forbidden('Chỉ cập nhật được trên chính máy cài phần mềm');
  };
  const P = '/api/v1';
  const xlsx = (reply: FastifyReply, name: string, buf: Buffer) =>
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
      .send(buf);

  // ---------- hệ thống / xác thực
  app.get(`${P}/health`, async () => ({ ok: true, version: ctx.opts.version }));

  // ---------- launcher bản Windows (xác thực bằng token trong file cục bộ, xem app.ts)
  app.post(`${P}/launcher/backup`, async () => {
    if (!auth.isSetupDone(ctx)) return { ok: false };
    return { ok: true, file: path.basename(createBackup(ctx.db, backupOptions(ctx.opts.dataDir), 'thu-cong')) };
  });
  // Đặt lại mật khẩu khi chủ quên (biểu tượng cạnh đồng hồ). Danh sách dạng văn bản: mỗi dòng tên đăng nhập<TAB>họ tên.
  app.get(`${P}/launcher/accounts`, async (_req, reply) => {
    const list = auth.isSetupDone(ctx) ? topAccounts(ctx) : [];
    return reply.type('text/plain; charset=utf-8').send(list.map((a) => `${a.username}\t${a.fullName.replace(/\s+/g, ' ')}\n`).join(''));
  });
  app.post(`${P}/launcher/reset-password`, async (req) => {
    const b = (req.body ?? {}) as { username?: unknown; password?: unknown };
    resetTopPassword(ctx, String(b.username ?? ''), String(b.password ?? ''), 'launcher');
    return { ok: true };
  });
  app.post(`${P}/launcher/shutdown`, async (_req, reply) => {
    if (auth.isSetupDone(ctx)) {
      try {
        createBackup(ctx.db, backupOptions(ctx.opts.dataDir), 'thoat');
      } catch (e) {
        app.log.error(e);
      }
    }
    reply.send({ ok: true });
    exitSoon(0);
    return reply;
  });
  // Có bản phát hành mới hơn không (chỉ báo, không tự tải).
  // Cập nhật ngay (bản cài Windows): tải, sao lưu, rồi thoát để launcher mở bộ cài
  app.post(`${P}/system/update/start`, async (req) => {
    ownerHere(req);
    return startUpdate(ctx);
  });
  app.get(`${P}/system/update/status`, async (req) => {
    ownerHere(req);
    return updateState(ctx);
  });
  app.post(`${P}/system/update/install`, async (req, reply) => {
    ownerHere(req);
    const r = await prepareInstall(ctx, actorOf(req));
    reply.send({ ok: true, ...r });
    exitSoon(EXIT_INSTALL_UPDATE);
    return reply;
  });
  app.get(`${P}/system/update-check`, async (req) => {
    actorOf(req);
    const u = await checkForUpdate(ctx);
    return onThisPc(req) ? u : { ...u, canInstall: false };
  });
  // Mở trang hiện tại trong trình duyệt mặc định (chỉ bản chạy trên máy, chỉ từ chính máy đó).
  app.post(`${P}/system/open-browser`, async (req) => {
    if (ctx.isServer) throw forbidden('Chức năng này chỉ dùng khi chạy trên một máy');
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)) throw forbidden('Chỉ mở được trình duyệt trên chính máy chạy HOLO Coworking');
    const b = z.object({ path: z.string().max(500).regex(/^\/[\w\-/?=&.%]*$/) }).parse(req.body);
    const url = `http://${req.headers.host ?? '127.0.0.1'}${b.path}`;
    if (process.env.CK_NO_OPEN !== '1') {
      if (process.platform === 'win32') spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true, url };
  });

  app.get(`${P}/setup/status`, async () => ({
    setup: auth.isSetupDone(ctx),
    mode: ctx.isServer ? 'server' : 'desktop',
    needsToken: !!ctx.opts.server?.setupToken,
    version: ctx.opts.version,
  }));
  app.post(`${P}/setup`, async (req) => {
    auth.setup(ctx, SetupInput.parse(req.body));
    return { ok: true };
  });
  app.post(`${P}/auth/login`, async (req, reply) => {
    const r = auth.login(ctx, LoginInput.parse(req.body), req.ip, String(req.headers['user-agent'] ?? ''));
    reply.setCookie(SESSION_COOKIE, r.token, { path: '/', httpOnly: true, sameSite: 'lax', secure: !!ctx.opts.server?.secureCookie, maxAge: 30 * 24 * 3600 });
    return r.me;
  });
  app.post(`${P}/auth/logout`, async (req, reply) => {
    auth.logout(ctx, actorOf(req));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get(`${P}/auth/me`, async (req) => {
    const a = actorOf(req);
    const me: MeDto = { id: a.userId, username: a.username, fullName: a.fullName, role: a.role, permissions: permissionsOf(a.role), csrfToken: req.csrf ?? '' };
    return me;
  });
  app.post(`${P}/auth/password`, async (req) => {
    auth.changePassword(ctx, actorOf(req), ChangePasswordInput.parse(req.body));
    return { ok: true };
  });

  // ---------- thông tin cơ sở, chính sách
  app.get(`${P}/shop`, async (req) => {
    actorOf(req);
    return shop.getShop(ctx);
  });
  app.put(`${P}/shop`, async (req) => shop.saveShop(ctx, actorOf(req), ShopInput.parse(req.body)));
  app.get(`${P}/policy`, async (req) => {
    actorOf(req);
    return getPolicy(ctx);
  });
  app.put(`${P}/policy`, async (req) => shop.savePolicy(ctx, actorOf(req), PolicyInput.parse(req.body)));
  app.get(`${P}/time`, async () => ({ serverNow: ctx.now() }));

  // ---------- tài khoản
  app.get(`${P}/users`, async (req) => users.listUsers(ctx, actorOf(req)));
  app.post(`${P}/users`, async (req) => users.saveUser(ctx, actorOf(req), null, UserInput.parse(req.body)));
  app.put(`${P}/users/:id`, async (req) => users.saveUser(ctx, actorOf(req), Id.parse(req.params).id, UserInput.parse(req.body)));

  // ---------- danh mục: không gian, gói thuê, dịch vụ
  app.get(`${P}/spaces`, async (req) => {
    actorOf(req);
    return catalog.listSpaces(ctx);
  });
  app.post(`${P}/spaces`, async (req) => catalog.saveSpace(ctx, actorOf(req), null, SpaceInput.parse(req.body)));
  app.put(`${P}/spaces/:id`, async (req) => catalog.saveSpace(ctx, actorOf(req), Id.parse(req.params).id, SpaceInput.parse(req.body)));
  app.get(`${P}/plans`, async (req) => {
    actorOf(req);
    return catalog.listPlans(ctx);
  });
  app.post(`${P}/plans`, async (req) => catalog.savePlan(ctx, actorOf(req), null, PlanInput.parse(req.body)));
  app.put(`${P}/plans/:id`, async (req) => catalog.savePlan(ctx, actorOf(req), Id.parse(req.params).id, PlanInput.parse(req.body)));
  app.get(`${P}/services`, async (req) => {
    actorOf(req);
    return catalog.listServices(ctx);
  });
  app.post(`${P}/services`, async (req) => catalog.saveService(ctx, actorOf(req), null, ServiceInput.parse(req.body)));
  app.put(`${P}/services/:id`, async (req) => catalog.saveService(ctx, actorOf(req), Id.parse(req.params).id, ServiceInput.parse(req.body)));
  app.get(`${P}/blocks`, async (req) => rooms.listBlocks(ctx, actorOf(req)));
  app.post(`${P}/blocks`, async (req) => rooms.createBlock(ctx, actorOf(req), BlockInput.parse(req.body)));
  app.delete(`${P}/blocks/:id`, async (req) => rooms.removeBlock(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/demo/seed`, async (req) => demo.seedDemo(ctx, actorOf(req)));

  // ---------- hội viên, công ty
  app.get(`${P}/members`, async (req) => {
    const q = z.object({ q: z.string().max(60).default(''), companyId: z.string().max(64).default('') }).parse(req.query);
    return members.listMembers(ctx, actorOf(req), q.q, q.companyId);
  });
  app.get(`${P}/members/:id`, async (req) => members.getMember(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/members`, async (req) => members.saveMember(ctx, actorOf(req), null, MemberInput.parse(req.body)));
  app.put(`${P}/members/:id`, async (req) => members.saveMember(ctx, actorOf(req), Id.parse(req.params).id, MemberInput.parse(req.body)));
  app.get(`${P}/companies`, async (req) => members.listCompanies(ctx, actorOf(req), z.object({ q: z.string().max(60).default('') }).parse(req.query).q));
  app.post(`${P}/companies`, async (req) => members.saveCompany(ctx, actorOf(req), null, CompanyInput.parse(req.body)));
  app.put(`${P}/companies/:id`, async (req) => members.saveCompany(ctx, actorOf(req), Id.parse(req.params).id, CompanyInput.parse(req.body)));

  // ---------- gói đã bán
  app.get(`${P}/subs`, async (req) => subs.listSubs(ctx, actorOf(req), SubQuery.parse(req.query)));
  app.get(`${P}/subs/:id`, async (req) => subs.getSub(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/subs`, async (req) => subs.sellSub(ctx, actorOf(req), SellInput.parse(req.body)));
  app.post(`${P}/subs/:id/renew`, async (req) => subs.renewSub(ctx, actorOf(req), Id.parse(req.params).id, RenewInput.parse(req.body)));
  app.post(`${P}/subs/:id/cancel`, async (req) => subs.cancelSub(ctx, actorOf(req), Id.parse(req.params).id, SubCancelInput.parse(req.body)));
  app.get(`${P}/usage`, async (req) => {
    const q = z.object({ subId: z.string().max(64).optional(), from: z.string().max(10).optional(), to: z.string().max(10).optional() }).parse(req.query);
    return subs.listUsage(ctx, actorOf(req), q);
  });

  // ---------- chỗ ngồi
  app.get(`${P}/desk`, async (req) => visits.frontDesk(ctx, actorOf(req)));
  app.get(`${P}/visits`, async (req) => visits.listVisits(ctx, actorOf(req), VisitQuery.parse(req.query)));
  app.post(`${P}/visits`, async (req) => visits.checkIn(ctx, actorOf(req), CheckinInput.parse(req.body)));
  app.post(`${P}/visits/:id/guests`, async (req) => visits.addGuests(ctx, actorOf(req), Id.parse(req.params).id, GuestInput.parse(req.body)));
  app.post(`${P}/visits/:id/checkout`, async (req) => visits.checkOut(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/visits/:id/void`, async (req) => visits.voidVisit(ctx, actorOf(req), Id.parse(req.params).id, VisitVoidInput.parse(req.body).reason));

  // ---------- phòng họp
  app.get(`${P}/calendar`, async (req) => rooms.calendar(ctx, actorOf(req), z.object({ day: z.string().max(10).default('') }).parse(req.query).day));
  app.get(`${P}/rooms/quote`, async (req) => rooms.quote(ctx, actorOf(req), RoomQuoteQuery.parse(req.query)));
  app.get(`${P}/rooms`, async (req) => rooms.listRoomBookings(ctx, actorOf(req), RoomQuery.parse(req.query)));
  app.get(`${P}/rooms/export`, async (req, reply) => {
    const q = RoomQuery.parse(req.query);
    const lang = reqLang(req);
    return xlsx(reply, `phong-hop_${q.from || 'all'}_${q.to || 'all'}.xlsx`, await rooms.roomsXlsx(ctx, actorOf(req), q, (s) => translate(lang, s)));
  });
  app.post(`${P}/rooms`, async (req) => rooms.createRoomBooking(ctx, actorOf(req), RoomBookingInput.parse(req.body)));
  app.get(`${P}/rooms/:id`, async (req) => rooms.getRoomBooking(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/rooms/:id/reschedule`, async (req) => rooms.reschedule(ctx, actorOf(req), Id.parse(req.params).id, RoomRescheduleInput.parse(req.body)));
  app.post(`${P}/rooms/:id/checkin`, async (req) => rooms.checkInRoom(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/rooms/:id/complete`, async (req) => rooms.completeRoom(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/rooms/:id/cancel`, async (req) => rooms.cancelRoom(ctx, actorOf(req), Id.parse(req.params).id, RoomCancelInput.parse(req.body)));
  app.post(`${P}/rooms/:id/no-show`, async (req) => rooms.noShowRoom(ctx, actorOf(req), Id.parse(req.params).id, RoomNoShowInput.parse(req.body).reason));

  // ---------- hợp đồng văn phòng
  app.get(`${P}/contracts`, async (req) => contracts.listContracts(ctx, actorOf(req)));
  app.get(`${P}/contracts/:id`, async (req) => contracts.getContract(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/contracts`, async (req) => contracts.createContract(ctx, actorOf(req), ContractInput.parse(req.body)));
  app.put(`${P}/contracts/:id`, async (req) => contracts.editContract(ctx, actorOf(req), Id.parse(req.params).id, ContractEditInput.parse(req.body)));
  app.post(`${P}/contracts/:id/deposit`, async (req) => contracts.collectDeposit(ctx, actorOf(req), Id.parse(req.params).id, DepositInput.parse(req.body)));
  app.post(`${P}/contracts/:id/terminate`, async (req) => contracts.terminate(ctx, actorOf(req), Id.parse(req.params).id, TerminateInput.parse(req.body)));
  app.post(`${P}/contracts/generate`, async (req) => contracts.generateMonthly(ctx, actorOf(req), GenerateInput.parse(req.body).period));

  // ---------- khoản phát sinh, hóa đơn, công nợ
  app.get(`${P}/charges`, async (req) => charges.listCharges(ctx, actorOf(req), ChargeQuery.parse(req.query)));
  app.post(`${P}/charges`, async (req) => charges.addServiceCharge(ctx, actorOf(req), ChargeInput.parse(req.body)));
  app.post(`${P}/charges/:id/void`, async (req) => charges.voidCharge(ctx, actorOf(req), Id.parse(req.params).id, VoidInput.parse(req.body).reason));
  app.get(`${P}/invoices`, async (req) => billing.listInvoices(ctx, actorOf(req), InvoiceQuery.parse(req.query)));
  app.post(`${P}/invoices`, async (req) => billing.createInvoice(ctx, actorOf(req), InvoiceCreateInput.parse(req.body)));
  app.get(`${P}/invoices/:id`, async (req) => billing.getInvoice(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/invoices/:id/pay`, async (req) => billing.pay(ctx, actorOf(req), Id.parse(req.params).id, PaymentInput.parse(req.body)));
  app.post(`${P}/invoices/:id/refund`, async (req) => billing.refund(ctx, actorOf(req), Id.parse(req.params).id, RefundInput.parse(req.body)));
  app.post(`${P}/invoices/:id/adjust`, async (req) => billing.adjust(ctx, actorOf(req), Id.parse(req.params).id, AdjustInput.parse(req.body)));
  app.post(`${P}/invoices/:id/void`, async (req) => billing.voidInvoice(ctx, actorOf(req), Id.parse(req.params).id, VoidInput.parse(req.body).reason));
  app.get(`${P}/debts`, async (req) => billing.listDebts(ctx, actorOf(req), z.object({ q: z.string().max(60).default('') }).parse(req.query).q));

  // ---------- ca thu ngân
  app.get(`${P}/shifts/current`, async (req) => ({ shift: billing.myShift(ctx, actorOf(req)) }));
  app.get(`${P}/shifts`, async (req) => {
    const r = ReportQuery.parse(req.query);
    return billing.listShifts(ctx, actorOf(req), r.from, r.to);
  });
  app.post(`${P}/shifts`, async (req) => billing.openShift(ctx, actorOf(req), OpenShiftInput.parse(req.body)));
  app.post(`${P}/shifts/:id/close`, async (req) => billing.closeShift(ctx, actorOf(req), Id.parse(req.params).id, CloseShiftInput.parse(req.body)));

  // ---------- báo cáo, xuất Excel, nhật ký, sao lưu
  app.get(`${P}/dashboard`, async (req) => reports.dashboard(ctx, actorOf(req)));
  app.get(`${P}/reports`, async (req) => {
    const r = ReportQuery.parse(req.query);
    return reports.report(ctx, actorOf(req), r.from, r.to);
  });
  app.get(`${P}/reports/export`, async (req, reply) => {
    const r = ReportQuery.parse(req.query);
    return xlsx(reply, `bao-cao-coworking_${r.from}_${r.to}.xlsx`, await reports.reportXlsx(ctx, actorOf(req), r.from, r.to, reqLang(req)));
  });
  app.get(`${P}/audit`, async (req) => audit.listAudit(ctx, actorOf(req), AuditQuery.parse(req.query)));
  app.get(`${P}/backups`, async (req) => {
    requirePerm(actorOf(req), 'backup.manage');
    return listBackups(backupOptions(ctx.opts.dataDir));
  });
  app.post(`${P}/backups`, async (req) => {
    const a = actorOf(req);
    requirePerm(a, 'backup.manage');
    const file = path.basename(createBackup(ctx.db, backupOptions(ctx.opts.dataDir), 'thu-cong'));
    ctx.audit(a, 'backup.create', null, null, { file });
    return { file };
  });
  // Excel đơn hàng hằng ngày (tùy chọn trong Sao lưu, mặc định bật, giữ 5 bản)
  app.get(`${P}/backups/orders-excel`, async (req) => {
    requirePerm(actorOf(req), 'backup.manage');
    return { enabled: ordersExcel.ordersExcelEnabled(ctx), keep: ordersExcel.ORDERS_EXCEL_KEEP, items: ordersExcel.listOrdersExcel(ctx) };
  });
  app.put(`${P}/backups/orders-excel`, async (req) => {
    const a = actorOf(req);
    requirePerm(a, 'settings.manage');
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    ordersExcel.setOrdersExcelEnabled(ctx, enabled);
    ctx.audit(a, 'settings.orders_excel', 'settings', 'backupOrdersExcel', { enabled });
    return { enabled };
  });
  app.get(`${P}/backups/orders-excel/:name/download`, async (req, reply) => {
    requirePerm(actorOf(req), 'backup.manage');
    const name = (req.params as { name: string }).name;
    return xlsx(reply, name, ordersExcel.readOrdersExcel(ctx, name));
  });

  // ---------- cập nhật tức thời cho các màn hình đang mở (lễ tân, lịch phòng họp, hóa đơn)
  const streams = new Set<() => void>();
  app.addHook('onClose', async () => {
    for (const end of [...streams]) end();
  });
  app.get(`${P}/events`, async (req, reply) => {
    actorOf(req);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('event: hello\ndata: {}\n\n');
    const onChange = (kind: string) => res.write(`event: change\ndata: ${JSON.stringify({ kind })}\n\n`);
    ctx.events.on('change', onChange);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    const stop = () => {
      clearInterval(ping);
      ctx.events.off('change', onChange);
      streams.delete(end);
    };
    const end = () => {
      stop();
      res.end();
    };
    streams.add(end);
    req.raw.on('close', stop);
  });
}
