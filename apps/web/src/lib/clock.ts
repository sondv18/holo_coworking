// SPDX-License-Identifier: GPL-3.0-or-later
// Đồng hồ theo giờ MÁY CHỦ: mỗi phản hồi có serverNow → lưu độ lệch so với giờ máy này; thời gian đang ngồi,
// vạch giờ hiện tại trên lịch phòng họp = Date.now() + độ lệch.
import { useEffect, useState } from 'react';
import { clockOffset } from '@coworking/shared';

let offset = 0;

export function syncServerClock(serverNow: number | undefined): void {
  if (typeof serverNow === 'number' && serverNow > 0) offset = clockOffset(serverNow, Date.now());
}

export const serverNow = () => Date.now() + offset;

/** Vẽ lại mỗi `ms` (mặc định 1 giây) để đồng hồ chạy. */
export function useTick(ms = 1000): number {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
  return serverNow();
}
