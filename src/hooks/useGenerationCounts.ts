import { useEffect, useState } from 'react';
import type { GenerationCounts } from '@/lib/generationCounts';

export interface GenerationCountState {
  status: 'loading' | 'ready' | 'error';
  counts: GenerationCounts | null;
}

export function useGenerationCounts(
  load: () => Promise<GenerationCounts>,
  refreshKey: string,
): GenerationCountState {
  const [state, setState] = useState<GenerationCountState>({ status: 'loading', counts: null });

  useEffect(() => {
    let cancelled = false;
    load()
      .then((counts) => {
        if (!cancelled) setState({ status: 'ready', counts });
      })
      .catch(() => {
        if (!cancelled) setState((previous) => (
          previous.counts ? { status: 'ready', counts: previous.counts } : { status: 'error', counts: null }
        ));
      });
    return () => {
      cancelled = true;
    };
  }, [load, refreshKey]);

  return state;
}
