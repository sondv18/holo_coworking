// SPDX-License-Identifier: GPL-3.0-or-later
// Migration chỉ THÊM MỚI, không sửa migration đã phát hành (bản 0.1 chưa phát hành). Thời gian lưu
// mili-giây UTC; ngày nghiệp vụ yyyy-mm-dd theo múi giờ cơ sở; tiền số nguyên đồng.
// Mô hình: không gian (spaces), gói thuê (plans), dịch vụ (services) — hội viên (members), công ty
// (companies) — gói đã bán (subscriptions) + sổ sử dụng (sub_usage) — check-in (visits) — phòng họp
// (room_bookings, space_blocks) — hợp đồng văn phòng (contracts) — khoản phát sinh (charges) — hóa đơn
// (invoices, invoice_adjustments), sổ tiền (payments), ca (shifts). Xem docs/02-dac-ta.md.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: `
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','accountant','reception','staff')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  meta_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_log(created_at);
`,
  },
  {
    // Không gian, gói thuê, dịch vụ (BR-S).
    name: '0002_catalog',
    sql: `
CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hot_desk','fixed_desk','private_office','meeting_room')),
  floor TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 1,
  area_m2 REAL NOT NULL DEFAULT 0,
  amenities TEXT NOT NULL DEFAULT '',
  price_hour INTEGER NOT NULL DEFAULT 0,
  price_day INTEGER NOT NULL DEFAULT 0,
  price_month INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  seat TEXT NOT NULL CHECK (seat IN ('hot_desk','fixed_desk')),
  unit TEXT NOT NULL CHECK (unit IN ('day','week','month')),
  count INTEGER NOT NULL DEFAULT 1,
  usage TEXT NOT NULL CHECK (usage IN ('unlimited','entries','hours')),
  quota INTEGER NOT NULL DEFAULT 0,
  meeting_minutes INTEGER NOT NULL DEFAULT 0,
  print_pages INTEGER NOT NULL DEFAULT 0,
  guest_passes INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('print','drink','mail','other')),
  unit TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Bảo trì / khóa không gian theo khoảng thời gian (BR-B09).
CREATE TABLE space_blocks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  removed INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_blocks_space ON space_blocks(space_id, start_at);
`,
  },
  {
    // Hội viên, công ty.
    name: '0003_members',
    sql: `
CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tax_code TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  search_text TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  company_id TEXT REFERENCES companies(id),
  note TEXT NOT NULL DEFAULT '',
  search_text TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_members_phone ON members(phone);
CREATE INDEX idx_members_company ON members(company_id);
`,
  },
  {
    // Gói đã bán + sổ sử dụng (BR-P). Số dư = hạn mức (plan_json) − tổng sub_usage theo loại.
    name: '0004_subscriptions',
    sql: `
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  member_id TEXT NOT NULL REFERENCES members(id),
  plan_id TEXT REFERENCES plans(id),
  plan_json TEXT NOT NULL,
  seat_space_id TEXT REFERENCES spaces(id),
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  charge_id TEXT,
  renewed_from_id TEXT REFERENCES subscriptions(id),
  cancelled_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT '',
  refund INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_subs_member ON subscriptions(member_id, end_day);
CREATE INDEX idx_subs_seat ON subscriptions(seat_space_id, start_day);
CREATE UNIQUE INDEX uq_subs_renewed ON subscriptions(renewed_from_id) WHERE renewed_from_id IS NOT NULL AND cancelled_at IS NULL;

CREATE TABLE sub_usage (
  id TEXT PRIMARY KEY,
  sub_id TEXT NOT NULL REFERENCES subscriptions(id),
  kind TEXT NOT NULL CHECK (kind IN ('entry','desk_minutes','meeting_minutes','print','guest')),
  qty INTEGER NOT NULL,
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_usage_sub ON sub_usage(sub_id, kind);
CREATE INDEX idx_usage_ref ON sub_usage(ref_type, ref_id);
`,
  },
  {
    // Check-in chỗ ngồi (BR-V) và đặt phòng họp (BR-B).
    name: '0005_usage',
    sql: `
CREATE TABLE visits (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  member_id TEXT NOT NULL REFERENCES members(id),
  sub_id TEXT REFERENCES subscriptions(id),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  checkin_at INTEGER NOT NULL,
  checkout_at INTEGER,
  checkin_day TEXT NOT NULL,
  guests INTEGER NOT NULL DEFAULT 0,
  guest_names TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'in' CHECK (status IN ('in','out','void')),
  entry_used INTEGER NOT NULL DEFAULT 0,
  desk_minutes INTEGER NOT NULL DEFAULT 0,
  over_minutes INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  void_reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  closed_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_visits_space ON visits(space_id, status);
CREATE INDEX idx_visits_time ON visits(checkin_at);
CREATE UNIQUE INDEX uq_visits_member_in ON visits(member_id) WHERE status = 'in';

CREATE TABLE room_bookings (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  member_id TEXT REFERENCES members(id),
  company_id TEXT REFERENCES companies(id),
  customer_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  attendees INTEGER NOT NULL DEFAULT 1,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','checked_in','completed','cancelled','no_show')),
  sub_id TEXT REFERENCES subscriptions(id),
  included_minutes INTEGER NOT NULL DEFAULT 0,
  overage_minutes INTEGER NOT NULL DEFAULT 0,
  price_hour INTEGER NOT NULL DEFAULT 0,
  fee INTEGER NOT NULL DEFAULT 0,
  charge_id TEXT,
  policy_json TEXT NOT NULL DEFAULT '{}',
  cancel_rule TEXT,
  cancel_reason TEXT NOT NULL DEFAULT '',
  checked_in_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_rooms_space ON room_bookings(space_id, start_at);
CREATE INDEX idx_rooms_time ON room_bookings(start_at);
`,
  },
  {
    // Hợp đồng văn phòng riêng (BR-H).
    name: '0006_contracts',
    sql: `
CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  start_day TEXT NOT NULL,
  end_day TEXT NOT NULL,
  monthly_rent INTEGER NOT NULL,
  deposit INTEGER NOT NULL DEFAULT 0,
  seats INTEGER NOT NULL DEFAULT 1,
  access_cards TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  terminated_on TEXT,
  terminate_reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_contracts_space ON contracts(space_id, start_day);
CREATE INDEX idx_contracts_company ON contracts(company_id);
`,
  },
  {
    // Khoản phát sinh, hóa đơn, điều chỉnh, sổ tiền, ca (BR-D, BR-M, BR-C).
    name: '0007_money',
    sql: `
CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_cash INTEGER NOT NULL DEFAULT 0,
  counted_cash INTEGER,
  expected_cash INTEGER,
  note TEXT NOT NULL DEFAULT '',
  opened_at INTEGER NOT NULL,
  closed_at INTEGER,
  closed_by TEXT
);
CREATE UNIQUE INDEX uq_shift_open_user ON shifts(user_id) WHERE status = 'open';

-- Mọi khoản phải thu đi qua charges; hóa đơn gom các khoản (invoice_id). Chưa lập hóa đơn = invoice_id NULL.
CREATE TABLE charges (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  account_type TEXT NOT NULL CHECK (account_type IN ('member','company')),
  account_id TEXT NOT NULL,
  member_id TEXT REFERENCES members(id),
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1,
  plan_qty INTEGER NOT NULL DEFAULT 0,
  unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  space_id TEXT REFERENCES spaces(id),
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id TEXT,
  contract_id TEXT REFERENCES contracts(id),
  period TEXT,
  invoice_id TEXT,
  voided INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_charges_account ON charges(account_type, account_id, invoice_id);
CREATE INDEX idx_charges_invoice ON charges(invoice_id);
CREATE INDEX idx_charges_ref ON charges(ref_type, ref_id);
-- Mỗi hợp đồng mỗi kỳ một khoản tiền thuê còn hiệu lực (BR-H03).
CREATE UNIQUE INDEX uq_rent_period ON charges(contract_id, period) WHERE kind = 'rent' AND voided = 0;

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('sale','plan','monthly','settlement')),
  account_type TEXT NOT NULL CHECK (account_type IN ('member','company')),
  account_id TEXT NOT NULL,
  account_name TEXT NOT NULL DEFAULT '',
  contract_id TEXT REFERENCES contracts(id),
  period TEXT,
  issued_on TEXT NOT NULL,
  due_date TEXT NOT NULL,
  lines_json TEXT NOT NULL DEFAULT '[]',
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT NOT NULL DEFAULT '',
  voided INTEGER NOT NULL DEFAULT 0,
  void_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_invoices_account ON invoices(account_type, account_id);
CREATE INDEX idx_invoices_time ON invoices(created_at);
CREATE UNIQUE INDEX uq_invoice_period ON invoices(contract_id, period) WHERE kind = 'monthly' AND voided = 0;

-- Chứng từ điều chỉnh liên kết hóa đơn đã lập (BR-M04): + tăng, − giảm.
CREATE TABLE invoice_adjustments (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_adj_invoice ON invoice_adjustments(invoice_id);

-- Sổ tiền: thu, hoàn, nhận cọc, trả cọc. method 'deposit' = cấn trừ từ cọc (không qua quầy, không vào ca).
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund','deposit_in','deposit_out')),
  method TEXT NOT NULL CHECK (method IN ('cash','transfer','card','deposit')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  invoice_id TEXT REFERENCES invoices(id),
  contract_id TEXT REFERENCES contracts(id),
  account_type TEXT,
  account_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  shift_id TEXT REFERENCES shifts(id),
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);
CREATE INDEX idx_payments_contract ON payments(contract_id);
CREATE INDEX idx_payments_shift ON payments(shift_id);
CREATE INDEX idx_payments_time ON payments(created_at);
`,
  },
];
