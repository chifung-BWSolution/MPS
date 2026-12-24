/**
 * 把 pg_cron 五段排程分成呼叫頻率區間。
 * 以相鄰兩次執行的最長間隔判斷：不足 1 天、1 至 7 天、超過 7 天。
 */

export type CronFrequencyBand = 'under_1d' | '1_to_7d' | 'over_7d' | 'unknown';

export const CRON_FREQUENCY_LABELS: Record<CronFrequencyBand, string> = {
  under_1d: '<1天',
  '1_to_7d': '1-7天',
  over_7d: '>7天',
  unknown: '未分類',
};

interface FieldSpec {
  any: boolean;
  values: number[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LOOKAHEAD_DAYS = 62;

function parseField(raw: string, min: number, max: number): FieldSpec | null {
  if (raw === '*' || raw === '?') return { any: true, values: [] };

  const values: number[] = [];
  for (const part of raw.split(',')) {
    if (!part) return null;
    const [base, stepRaw] = part.split('/');
    if (part.split('/').length > 2) return null;
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (base !== '*') {
      if (base.includes('-')) {
        const [fromRaw, toRaw] = base.split('-');
        if (toRaw === undefined || base.split('-').length > 2) return null;
        start = Number(fromRaw);
        end = Number(toRaw);
      } else {
        start = Number(base);
        end = stepRaw === undefined ? start : max;
      }
    }
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    if (start < min || end > max || start > end) return null;
    for (let value = start; value <= end; value += step) values.push(value);
  }

  const unique = [...new Set(values)].sort((a, b) => a - b);
  if (unique.length === 0) return null;
  return { any: false, values: unique };
}

function matches(field: FieldSpec, value: number): boolean {
  return field.any || field.values.includes(value);
}

function matchesDow(field: FieldSpec, dow: number): boolean {
  if (field.any) return true;
  return field.values.includes(dow) || (dow === 0 && field.values.includes(7));
}

function dayMatches(dom: FieldSpec, dow: FieldSpec, date: Date): boolean {
  const domOk = matches(dom, date.getUTCDate());
  const dowOk = matchesDow(dow, date.getUTCDay());
  if (!dom.any && !dow.any) return domOk || dowOk;
  return domOk && dowOk;
}

function collectFireTimes(expression: string, fromMs: number): number[] | null {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) return null;

  const minute = parseField(fields[0], 0, 59);
  const hour = parseField(fields[1], 0, 23);
  const dom = parseField(fields[2], 1, 31);
  const month = parseField(fields[3], 1, 12);
  const dow = parseField(fields[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dow) return null;

  const minutes = minute.any ? Array.from({ length: 60 }, (_, index) => index) : minute.values;
  const hours = hour.any ? Array.from({ length: 24 }, (_, index) => index) : hour.values;
  const start = new Date(fromMs);
  start.setUTCSeconds(0, 0);

  const fires: number[] = [];
  for (let dayOffset = 0; dayOffset <= LOOKAHEAD_DAYS; dayOffset += 1) {
    const day = new Date(Date.UTC(
      start.getUTCFullYear(),
      start.getUTCMonth(),
      start.getUTCDate() + dayOffset,
    ));
    if (!matches(month, day.getUTCMonth() + 1) || !dayMatches(dom, dow, day)) continue;

    for (const utcHour of hours) {
      for (const utcMinute of minutes) {
        const fire = Date.UTC(
          day.getUTCFullYear(),
          day.getUTCMonth(),
          day.getUTCDate(),
          utcHour,
          utcMinute,
        );
        if (fire >= fromMs) fires.push(fire);
      }
    }
  }
  return fires;
}

export function classifyCronFrequency(
  expression: string,
  from: Date = new Date(),
): CronFrequencyBand {
  const fires = collectFireTimes(expression, from.getTime());
  if (!fires) return 'unknown';
  if (fires.length < 2) return 'over_7d';

  const firesByDay = new Map<string, number>();
  let maxGap = 0;
  for (let index = 0; index < fires.length; index += 1) {
    const dayKey = new Date(fires[index]).toISOString().slice(0, 10);
    firesByDay.set(dayKey, (firesByDay.get(dayKey) ?? 0) + 1);
    if (index > 0) maxGap = Math.max(maxGap, fires[index] - fires[index - 1]);
  }

  // 同一天內跑多過一次，例如每幾分鐘或每日兩個鐘，都算不足 1 天。
  if ([...firesByDay.values()].some((count) => count > 1)) return 'under_1d';
  if (maxGap <= 7 * DAY_MS) return '1_to_7d';
  return 'over_7d';
}
