import { useCallback, useEffect, useState } from 'react';
import { QUERY_CACHE_KEYS, cachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';
import { fetchWebsiteListHostingCosts } from '@/lib/hostingUsageApi';

export type WebsiteHostingCostSummary = {
  costUsd: number;
  linkedCount: number;
  shared: boolean;
};

export function useHostingWebsiteListCost() {
  const cached = peekCachedQuery<Map<string, WebsiteHostingCostSummary>>(
    QUERY_CACHE_KEYS.hostingWebsiteListCost,
  );
  const [byWebsiteId, setByWebsiteId] = useState<Map<string, WebsiteHostingCostSummary>>(
    cached ?? new Map(),
  );
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await cachedQuery(
        QUERY_CACHE_KEYS.hostingWebsiteListCost,
        fetchWebsiteListHostingCosts,
        60_000,
      );
      setByWebsiteId(next);
      setError(null);
    } catch (err) {
      if (isAbortError(err)) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { byWebsiteId, loading, error, refresh };
}
