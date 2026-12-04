import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  buildToolResultHash,
  parseToolResultRoute,
  type ToolResultRoute,
  type ToolResultRouteConfig,
} from '@/lib/toolResultRoute';

function currentHash(): string {
  return typeof window === 'undefined' ? '' : window.location.hash;
}

/**
 * 把「輸入表單／結果頁」綁到網址的 query 上。
 *
 * - 上一頁／下一頁、重新整理或直接貼上結果網址，都以 hash 為準
 * - navigate(null) 回到輸入表單；navigate(runId) 打開結果頁
 */
export function useToolResultRoute(path: string, baseHash: string) {
  const config = useMemo<ToolResultRouteConfig>(() => ({ path, baseHash }), [path, baseHash]);
  const [route, setRoute] = useState<ToolResultRoute>(() => parseToolResultRoute(currentHash(), config));

  useEffect(() => {
    const sync = () => setRoute(parseToolResultRoute(currentHash(), config));
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [config]);

  const navigate = useCallback(
    (runId: string | null = null) => {
      const next = buildToolResultHash(config, runId);
      setRoute(parseToolResultRoute(next, config));
      if (typeof window !== 'undefined' && window.location.hash !== next) {
        window.location.hash = next;
      }
      // 結果頁和輸入頁是兩個版面，切換時回到頁首，避免留在上一頁的滾動位置。
      try {
        window.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        /* ignore */
      }
    },
    [config],
  );

  return [route, navigate] as const;
}
