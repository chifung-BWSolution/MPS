import {
  fetchUsageDashboardFromWarehouse,
  HostingUsageError,
  syncHostingUsageIfStale,
  syncHostingUsageNow,
} from '@/lib/hostingUsageApi';
import type { UsageDashboardData, UsagePeriod } from '@/lib/usageDashboard';

export class UsageDashboardError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function fetchUsageDashboard(
  period: UsagePeriod,
  options?: { refreshIfStale?: boolean; forceSync?: boolean },
): Promise<UsageDashboardData> {
  try {
    if (options?.forceSync) await syncHostingUsageNow();
    else if (options?.refreshIfStale) {
      try {
        await syncHostingUsageIfStale();
      } catch {
        // Keep showing the warehouse if a stale refresh fails.
      }
    }
    return await fetchUsageDashboardFromWarehouse(period);
  } catch (cause) {
    if (cause instanceof HostingUsageError) {
      throw new UsageDashboardError(cause.code, cause.message);
    }
    throw new UsageDashboardError('load_failed', cause instanceof Error ? cause.message : '無法讀取用量');
  }
}
