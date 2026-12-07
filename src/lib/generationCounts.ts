/**
 * 生成次數的香港日曆窗口。
 * 「今日」是香港當日 00:00 起；7／14／30 天含今日，往前數整日。
 * 香港全年 UTC+8，沒有夏令時間。
 */

export interface GenerationCounts {
  today: number;
  days7: number;
  days14: number;
  days30: number;
}

const HK_TIME_ZONE = 'Asia/Hong_Kong';

export function hkDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: HK_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function shiftDateKey(key: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return key;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  utc.setUTCDate(utc.getUTCDate() + days);
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 窗口起點：香港該日 00:00。days=1 是今日開始。 */
export function hkWindowStartIso(days: number, now = new Date()): string {
  const span = Number.isFinite(days) ? Math.max(1, Math.floor(days)) : 1;
  const start = shiftDateKey(hkDateKey(now), -(span - 1));
  return `${start}T00:00:00+08:00`;
}

export function isInHkWindow(timestamp: string, days: number, now = new Date()): boolean {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  const key = hkDateKey(parsed);
  const today = hkDateKey(now);
  if (key > today) return false;
  const span = Number.isFinite(days) ? Math.max(1, Math.floor(days)) : 1;
  return key >= shiftDateKey(today, -(span - 1));
}
