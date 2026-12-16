// SPDX-License-Identifier: GPL-3.0-or-later
// Giờ địa phương của cơ sở. Thời gian lưu mili-giây UTC; ngày nghiệp vụ yyyy-mm-dd theo múi giờ cơ sở
// (trống = múi giờ của máy chạy phần mềm).
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
// ---------- giờ địa phương theo múi giờ của cơ sở
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string | undefined): Intl.DateTimeFormat {
  const key = tz || '';
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz || undefined,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(key, f);
  }
  return f;
}
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface LocalClock {
  day: string;
  dow: number;
  /** Phút trong ngày 0..1439 */
  minute: number;
  /** ms đã trôi qua kể từ đầu phút hiện tại */
  msInMinute: number;
}

/** Giờ địa phương của một thời điểm (múi giờ trống = múi giờ máy chạy phần mềm). */
export function localClock(ms: number, tz?: string): LocalClock {
  const parts: Record<string, string> = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) parts[p.type] = p.value;
  const h = Number(parts.hour) % 24;
  const m = Number(parts.minute);
  const s = Number(parts.second);
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    dow: DOW[parts.weekday ?? 'Sun'] ?? 0,
    minute: h * 60 + m,
    msInMinute: s * 1000 + (((ms % 1000) + 1000) % 1000),
  };
}

/** "1:05:09" — hiển thị đồng hồ. */
export function fmtDuration(ms: number, withSeconds = true): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  return withSeconds ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${h}:${mm}`;
}

/** "HH:MM" từ phút trong ngày. */
export const minToHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Phút trong ngày từ "HH:MM" (24:00 = 1440). */
export function hhmmToMin(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return NaN;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v <= 1440 ? v : NaN;
}

/**
 * Đồng hồ theo giờ MÁY CHỦ: mỗi phản hồi API mang serverNow; giao diện tính độ lệch
 * offset = serverNow − giờ máy lúc nhận, rồi đếm bằng Date.now() + offset. Mất kết nối vẫn đếm tiếp
 * vì mốc bắt đầu đã lưu ở máy chủ; nối lại thì tải lại và tự khớp.
 */
export function clockOffset(serverNow: number, localAtReceive: number): number {
  return serverNow - localAtReceive;
}

const dayIndex = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
};

/** Mốc nửa đêm (ms UTC) của một ngày địa phương yyyy-mm-dd theo múi giờ của cơ sở. */
export function localDayStart(day: string, tz?: string): number {
  let t = dayIndex(day) * 86_400_000;
  for (let k = 0; k < 3; k++) {
    const lc = localClock(t, tz);
    const diff = (dayIndex(lc.day) - dayIndex(day)) * 1440 * MINUTE + lc.minute * MINUTE + lc.msInMinute;
    if (diff === 0) break;
    t -= diff;
  }
  return t;
}

/** Ngày địa phương kế tiếp. */
export function nextDay(day: string): string {
  return new Date((dayIndex(day) + 1) * 86_400_000).toISOString().slice(0, 10);
}
