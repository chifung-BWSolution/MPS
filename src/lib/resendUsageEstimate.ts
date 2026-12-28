import {
  addIsoDate,
  formatHongKongDate,
  roundUsd,
  type UsageServiceCost,
} from './usageDashboard.ts';
import type { HostingDailyCostRecord, HostingProjectRecord, HostingSyncRange } from './hostingUsageWarehouse.ts';

export const RESEND_TRANSACTIONAL_USD = 20;
export const RESEND_MARKETING_USD = 40;
export const RESEND_UNATTRIBUTED_ID = 'resend:unattributed';
export const RESEND_SYNC_DAYS = 30;
export const RESEND_DEFAULT_RESET_DAY = 7;

export interface ResendDomainSeed {
  id: string;
  name: string;
  region: string;
}

export interface ResendDomainDayUsage {
  domainId: string;
  domainName: string;
  date: string;
  transactionalSent: number;
  marketingSent: number;
  receivedCount: number;
}

export interface ResendUsageSnapshot {
  monthlyUsed: number;
  monthlyLimit: number | null;
  monthlySent: number;
  monthlyReceived: number;
  resetsAt: string | null;
  contactsUsed: number;
  contactsLimit: number | null;
}

export interface ResendWarehouseSnapshot {
  projects: HostingProjectRecord[];
  dailyCosts: HostingDailyCostRecord[];
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function addCalendarMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
  return `${cursor.getUTCFullYear()}-${pad(cursor.getUTCMonth() + 1)}-${pad(Math.min(day, lastDay))}`;
}

function daysBetween(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  return Math.max(1, Math.round((to - from) / 86_400_000));
}

export function resendResetDate(resetsAt: string | null | undefined, fallbackDate: string): string {
  if (resetsAt) {
    const parsed = new Date(resetsAt);
    if (Number.isFinite(parsed.getTime())) return formatHongKongDate(parsed);
  }
  const [year, month] = fallbackDate.split('-').map(Number);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${pad(nextMonth)}-${pad(RESEND_DEFAULT_RESET_DAY)}`;
}

export function resendCycleForDate(date: string, resetsAt: string | null | undefined): {
  start: string;
  end: string;
  days: number;
} {
  let end = resendResetDate(resetsAt, date);
  let start = addCalendarMonths(end, -1);
  while (date >= end) {
    start = end;
    end = addCalendarMonths(end, 1);
  }
  while (date < start) {
    end = start;
    start = addCalendarMonths(start, -1);
  }
  return { start, end, days: daysBetween(start, end) };
}

export function allocateResendDayCost(input: {
  date: string;
  resetsAt?: string | null;
  domains: Array<{
    domainId: string;
    transactionalSent: number;
    marketingSent: number;
  }>;
}): {
  dailyTransactionalUsd: number;
  dailyMarketingUsd: number;
  accountTransactionalSent: number;
  accountMarketingSent: number;
  rows: Array<{
    domainId: string;
    costUsd: number;
    transactionalUsd: number;
    marketingUsd: number;
    transactionalSent: number;
    marketingSent: number;
  }>;
  unattributedUsd: number;
} {
  const cycle = resendCycleForDate(input.date, input.resetsAt);
  const dailyTransactionalUsd = RESEND_TRANSACTIONAL_USD / cycle.days;
  const dailyMarketingUsd = RESEND_MARKETING_USD / cycle.days;
  const accountTransactionalSent = input.domains.reduce((sum, row) => sum + Math.max(0, row.transactionalSent), 0);
  const accountMarketingSent = input.domains.reduce((sum, row) => sum + Math.max(0, row.marketingSent), 0);
  const rows = input.domains.map((row) => {
    const transactionalSent = Math.max(0, row.transactionalSent);
    const marketingSent = Math.max(0, row.marketingSent);
    const transactionalUsd = accountTransactionalSent > 0
      ? dailyTransactionalUsd * (transactionalSent / accountTransactionalSent)
      : 0;
    const marketingUsd = accountMarketingSent > 0
      ? dailyMarketingUsd * (marketingSent / accountMarketingSent)
      : 0;
    return {
      domainId: row.domainId,
      costUsd: roundUsd(transactionalUsd + marketingUsd),
      transactionalUsd: roundUsd(transactionalUsd),
      marketingUsd: roundUsd(marketingUsd),
      transactionalSent,
      marketingSent,
    };
  });
  const allocatedTx = accountTransactionalSent > 0 ? dailyTransactionalUsd : 0;
  const allocatedMkt = accountMarketingSent > 0 ? dailyMarketingUsd : 0;
  return {
    dailyTransactionalUsd,
    dailyMarketingUsd,
    accountTransactionalSent,
    accountMarketingSent,
    rows,
    unattributedUsd: roundUsd((dailyTransactionalUsd - allocatedTx) + (dailyMarketingUsd - allocatedMkt)),
  };
}

function usageKey(domainId: string, date: string): string {
  return `${domainId}|${date}`;
}

function servicesFor(transactionalUsd: number, marketingUsd: number): UsageServiceCost[] {
  return [
    { name: 'Transactional', costUsd: roundUsd(transactionalUsd) },
    { name: 'Marketing', costUsd: roundUsd(marketingUsd) },
  ].filter((row) => row.costUsd > 0);
}

export function buildResendWarehouseSnapshot(input: {
  range: HostingSyncRange;
  domains: ResendDomainSeed[];
  usage: ResendDomainDayUsage[];
  account?: ResendUsageSnapshot | null;
}): ResendWarehouseSnapshot {
  const dates = input.range.dates.slice(-RESEND_SYNC_DAYS);
  const dateSet = new Set(dates);
  const domains = new Map<string, ResendDomainSeed>();
  for (const domain of input.domains) {
    if (!domain.id) continue;
    domains.set(domain.id, domain);
  }
  for (const row of input.usage) {
    if (!row.domainId || domains.has(row.domainId)) continue;
    domains.set(row.domainId, {
      id: row.domainId,
      name: row.domainName || row.domainId,
      region: '',
    });
  }

  const usageByKey = new Map<string, ResendDomainDayUsage>();
  for (const row of input.usage) {
    if (!row.domainId || !dateSet.has(row.date)) continue;
    const key = usageKey(row.domainId, row.date);
    const existing = usageByKey.get(key);
    if (existing) {
      existing.transactionalSent += row.transactionalSent;
      existing.marketingSent += row.marketingSent;
      existing.receivedCount += row.receivedCount;
    } else {
      usageByKey.set(key, { ...row });
    }
  }

  const last7 = new Set(dates.slice(-7));
  const sent7d = new Map<string, number>();
  const cycleSent = new Map<string, { transactional: number; marketing: number }>();
  const dailyCosts: HostingDailyCostRecord[] = [];
  let unattributedHasCost = false;
  const resetsAt = input.account?.resetsAt || null;

  for (const date of dates) {
    const dayUsage = [...domains.keys()].map((domainId) => {
      const row = usageByKey.get(usageKey(domainId, date));
      return {
        domainId,
        transactionalSent: row?.transactionalSent || 0,
        marketingSent: row?.marketingSent || 0,
        receivedCount: row?.receivedCount || 0,
      };
    });
    const allocated = allocateResendDayCost({
      date,
      resetsAt,
      domains: dayUsage,
    });
    for (const row of allocated.rows) {
      const usage = dayUsage.find((item) => item.domainId === row.domainId);
      dailyCosts.push({
        hostingProjectId: `resend:${row.domainId}`,
        costDate: date,
        costUsd: row.costUsd,
        costKind: 'estimated',
        services: servicesFor(row.transactionalUsd, row.marketingUsd),
        transactionalSent: row.transactionalSent,
        marketingSent: row.marketingSent,
        receivedCount: usage?.receivedCount || 0,
      });
      if (last7.has(date)) {
        sent7d.set(row.domainId, (sent7d.get(row.domainId) || 0) + row.transactionalSent + row.marketingSent);
      }
      const cycle = cycleSent.get(row.domainId) || { transactional: 0, marketing: 0 };
      cycle.transactional += row.transactionalSent;
      cycle.marketing += row.marketingSent;
      cycleSent.set(row.domainId, cycle);
    }
    if (allocated.unattributedUsd > 0) {
      unattributedHasCost = true;
      dailyCosts.push({
        hostingProjectId: RESEND_UNATTRIBUTED_ID,
        costDate: date,
        costUsd: allocated.unattributedUsd,
        costKind: 'estimated',
        services: [
          ...(allocated.accountTransactionalSent === 0
            ? [{ name: 'Transactional', costUsd: roundUsd(allocated.dailyTransactionalUsd) }]
            : []),
          ...(allocated.accountMarketingSent === 0
            ? [{ name: 'Marketing', costUsd: roundUsd(allocated.dailyMarketingUsd) }]
            : []),
        ],
        transactionalSent: 0,
        marketingSent: 0,
        receivedCount: 0,
      });
    }
  }

  const quota = input.account
    ? `本週期 ${Math.round(input.account.monthlyUsed).toLocaleString('en-US')} / ${input.account.monthlyLimit == null ? '—' : Math.round(input.account.monthlyLimit).toLocaleString('en-US')}`
    : '';
  const projects: HostingProjectRecord[] = [...domains.values()].map((domain) => {
    const cycle = cycleSent.get(domain.id) || { transactional: 0, marketing: 0 };
    const detailParts = [
      `Transactional ${Math.round(cycle.transactional).toLocaleString('en-US')} · Marketing ${Math.round(cycle.marketing).toLocaleString('en-US')}`,
      quota,
    ].filter(Boolean);
    return {
      id: `resend:${domain.id}`,
      provider: 'resend',
      externalId: domain.id,
      name: domain.name,
      region: domain.region,
      costKind: 'estimated',
      apiRequests7d: sent7d.get(domain.id) || 0,
      detail: detailParts.join(' · '),
      isActive: true,
    };
  });

  if (unattributedHasCost) {
    projects.push({
      id: RESEND_UNATTRIBUTED_ID,
      provider: 'resend',
      externalId: 'unattributed',
      name: '未分攤方案費用',
      region: '',
      costKind: 'estimated',
      apiRequests7d: 0,
      detail: '當日沒有對應發送量的方案費用',
      isActive: true,
    });
  }

  return { projects, dailyCosts };
}

export function resolveResendSyncRange(now = new Date(), days = RESEND_SYNC_DAYS): HostingSyncRange {
  const today = formatHongKongDate(now);
  const fromDate = addIsoDate(today, -(days - 1));
  const dates: string[] = [];
  for (let cursor = fromDate; cursor <= today; cursor = addIsoDate(cursor, 1)) dates.push(cursor);
  return {
    fromDate,
    toDate: today,
    from: new Date(`${fromDate}T00:00:00+08:00`).toISOString(),
    to: new Date(`${addIsoDate(today, 1)}T00:00:00+08:00`).toISOString(),
    dates,
  };
}
