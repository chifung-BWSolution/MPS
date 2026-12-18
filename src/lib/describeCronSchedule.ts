/**
 * 把 pg_cron 的五段排程譯成香港人口語。
 * Supabase pg_cron 以 UTC 儲存；這裡一律換成香港時間（UTC+8）再描述。
 */

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'] as const;
const HKT_OFFSET_MINUTES = 8 * 60;

interface FieldSpec {
  any: boolean;
  values: number[];
}

interface ClockTime {
  hour: number;
  minute: number;
  dayShift: number;
}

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

function normalizeDow(values: number[]): number[] {
  return [...new Set(values.map((day) => (day === 7 ? 0 : day)))].sort((a, b) => a - b);
}

function sameDays(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((day, index) => day === right[index]);
}

function isContiguous(days: number[]): boolean {
  return days.every((day, index) => index === 0 || day === days[index - 1] + 1);
}

function describeDow(days: number[] | null): string {
  if (!days || days.length === 0 || days.length === 7) return '每天';
  if (sameDays(days, [1, 2, 3, 4, 5])) return '每個工作天';
  if (sameDays(days, [0, 6])) return '每個週末';
  if (days.length === 1) return `每週${WEEKDAY[days[0]]}`;
  if (isContiguous(days)) return `週${WEEKDAY[days[0]]}至週${WEEKDAY[days[days.length - 1]]}`;
  return `每週${days.map((day) => WEEKDAY[day]).join('、週')}`;
}

function describeDom(values: number[]): string {
  if (values.length === 1) return `每月 ${values[0]} 日`;
  if (isContiguous(values)) return `每月 ${values[0]} 日至 ${values[values.length - 1]} 日`;
  if (values.length <= 6) return `每月 ${values.map((day) => `${day} 日`).join('、')}`;
  return '每月指定日子';
}

function describeMonth(values: number[]): string {
  if (values.length === 1) return `每年 ${values[0]} 月`;
  if (isContiguous(values)) return `每年 ${values[0]} 月至 ${values[values.length - 1]} 月`;
  if (values.length <= 6) return `每年 ${values.map((month) => `${month} 月`).join('、')}`;
  return '每年指定月份';
}

function dateLead(dow: number[] | null, dom: FieldSpec, month: FieldSpec): string {
  const day = describeDow(dow);
  if (month.any && dom.any) return day;
  if (!month.any && !dom.any && month.values.length === 1 && dom.values.length === 1) {
    const dated = `每年 ${month.values[0]} 月 ${dom.values[0]} 日`;
    return day === '每天' ? dated : `${dated}，或${day}`;
  }
  const parts = [
    month.any ? '' : describeMonth(month.values),
    dom.any ? '' : describeDom(dom.values),
  ].filter(Boolean);
  const dated = parts.join('，');
  return day === '每天' ? dated : `${dated}，或${day}`;
}

function withLead(lead: string, cadence: string): string {
  if (lead === '每天') return cadence;
  return `${lead}，${cadence}`;
}

function fullRangeStep(values: number[], min: number, max: number): number | null {
  if (values.length < 2 || values[0] !== min) return null;
  const step = values[1] - values[0];
  if (step <= 0) return null;
  const expected: number[] = [];
  for (let value = min; value <= max; value += step) expected.push(value);
  if (expected.length !== values.length) return null;
  return expected.every((value, index) => value === values[index]) ? step : null;
}

function periodOf(hour: number): string {
  if (hour < 5) return '凌晨';
  if (hour < 12) return '早上';
  if (hour < 13) return '中午';
  if (hour < 18) return '下午';
  return '晚上';
}

function clockText(hour: number, minute: number): { period: string; text: string } {
  const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return {
    period: periodOf(hour),
    text: `${displayHour}:${String(minute).padStart(2, '0')}`,
  };
}

function joinClocks(times: Array<Pick<ClockTime, 'hour' | 'minute'>>): string {
  const sorted = [...times].sort((a, b) => a.hour - b.hour || a.minute - b.minute);
  const unique: Array<Pick<ClockTime, 'hour' | 'minute'>> = [];
  for (const time of sorted) {
    const previous = unique[unique.length - 1];
    if (previous && previous.hour === time.hour && previous.minute === time.minute) continue;
    unique.push(time);
  }

  let lastPeriod = '';
  return unique
    .map((time) => {
      const clock = clockText(time.hour, time.minute);
      if (clock.period === lastPeriod) return clock.text;
      lastPeriod = clock.period;
      return `${clock.period} ${clock.text}`;
    })
    .join('、');
}

function sentence(lead: string, times: Array<Pick<ClockTime, 'hour' | 'minute'>>): string {
  const clocks = joinClocks(times);
  if (times.length >= 3) return `${lead}，${clocks}`;
  return `${lead}${clocks}`;
}

function toHongKong(hour: number, minute: number): ClockTime {
  const total = hour * 60 + minute + HKT_OFFSET_MINUTES;
  const dayShift = Math.floor(total / 1440);
  const clock = ((total % 1440) + 1440) % 1440;
  return {
    hour: Math.floor(clock / 60),
    minute: clock % 60,
    dayShift,
  };
}

function shiftDays(days: number[] | null, shift: number): number[] | null {
  if (!days || shift === 0) return days;
  return [...new Set(days.map((day) => (day + shift) % 7))].sort((a, b) => a - b);
}

function describeClocks(times: ClockTime[], dow: number[] | null, leadFor: (days: number[] | null) => string): string {
  if (!dow) return sentence(leadFor(null), times);

  const groups = new Map<number, ClockTime[]>();
  for (const time of times) {
    const list = groups.get(time.dayShift) ?? [];
    list.push(time);
    groups.set(time.dayShift, list);
  }

  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([shift, group]) => sentence(leadFor(shiftDays(dow, shift)), group))
    .join('；');
}

function describeDenseHours(
  hours: number[],
  step: number,
  dow: number[] | null,
  leadFor: (days: number[] | null) => string,
): string {
  const sample = toHongKong(hours[0], 0);
  const windows = hours.map((hour) => {
    const start = toHongKong(hour, 0);
    return `${clockText(start.hour, 0).period} ${clockText(start.hour, 0).text}`;
  });
  const cadence = step === 1 ? '每分鐘' : `每 ${step} 分鐘`;
  const windowText = windows.length === 1
    ? `${windows[0]} 起的一小時內，${cadence}`
    : `${windows.join('、')} 這幾小時內，${cadence}`;
  return withLead(leadFor(shiftDays(dow, sample.dayShift)), windowText);
}

export function describeCronSchedule(expression: string): string {
  const fields = expression.trim().split(/\s+/);
  if (fields.length === 0 || fields[0] === '') return '未設定時間';
  if (fields.length !== 5) return '按固定時間重複執行';

  const minute = parseField(fields[0], 0, 59);
  const hour = parseField(fields[1], 0, 23);
  const dom = parseField(fields[2], 1, 31);
  const month = parseField(fields[3], 1, 12);
  const dowField = parseField(fields[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dowField) return '按固定時間重複執行';

  const dow = dowField.any ? null : normalizeDow(dowField.values);
  const leadFor = (days: number[] | null) => dateLead(days, dom, month);

  if (hour.any && dom.any && month.any) {
    if (minute.any) return withLead(leadFor(dow), '每分鐘');
    const step = fullRangeStep(minute.values, 0, 59);
    if (step) return withLead(leadFor(dow), step === 1 ? '每分鐘' : `每 ${step} 分鐘`);
    if (minute.values.length === 1) {
      const value = minute.values[0];
      return withLead(leadFor(dow), value === 0 ? '每小時整點' : `每小時 ${value} 分`);
    }
    if (minute.values.length <= 6) {
      const marks = minute.values.map((value) => (value === 0 ? '整點' : `${value} 分`)).join('、');
      return withLead(leadFor(dow), `每小時 ${marks}`);
    }
  }

  if (!hour.any && minute.any) {
    const clocks = hour.values.map((value) => toHongKong(value, 0));
    const named = joinClocks(clocks);
    return withLead(leadFor(shiftDays(dow, clocks[0]?.dayShift ?? 0)), `${named} 這一小時，每分鐘`);
  }

  if (!hour.any && !minute.any) {
    const minuteStep = fullRangeStep(minute.values, 0, 59);
    if (minuteStep && minute.values.length > 4) {
      return describeDenseHours(hour.values, minuteStep, dow, leadFor);
    }
    if (minute.values.length * hour.values.length <= 48) {
      const clocks = hour.values.flatMap((utcHour) =>
        minute.values.map((utcMinute) => toHongKong(utcHour, utcMinute)),
      );
      return describeClocks(clocks, dow, leadFor);
    }
  }

  return withLead(leadFor(dow), '多個時間');
}
