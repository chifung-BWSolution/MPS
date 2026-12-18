import { useEffect, useMemo, useState } from 'react';
import { fetchStaffNameMap } from '@/components/day-report/staffNameLookup';
import { topDeveloperByClientProject, type QuotationClientProjectLink } from '@/lib/clientProjectLabour';
import { isAbortError } from '@/lib/queryCache';
import { supabase } from '@/lib/supabase';

const PAGE_SIZE = 1000;
const IN_CHUNK = 200;

type HubLinkRow = {
  id: string;
  related_id: string | null;
};

type EntryHourRow = {
  staff_id: string | null;
  related_id: string | null;
  hours: number | string | null;
};

async function fetchAllRows<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function fetchInChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const rows: T[] = [];
  for (let index = 0; index < unique.length; index += IN_CHUNK) {
    rows.push(...await load(unique.slice(index, index + IN_CHUNK)));
  }
  return rows;
}

async function fetchTopDeveloperNames(clientProjectIds: string[]): Promise<Record<string, string>> {
  const projectIds = [...new Set(clientProjectIds.map((id) => id.trim()).filter(Boolean))];
  if (!projectIds.length) return {};

  const hubs = await fetchInChunks<HubLinkRow>(projectIds, async (chunk) => {
    const { data, error } = await supabase
      .from('projects')
      .select('id, related_id')
      .eq('related_type', 'quotation_client')
      .in('related_id', chunk);
    if (error) throw new Error(error.message);
    return (data ?? []) as HubLinkRow[];
  });

  const links: QuotationClientProjectLink[] = hubs.flatMap((hub) => {
    const projectId = hub.id?.trim() || '';
    const clientProjectId = hub.related_id?.trim() || '';
    if (!projectId || !clientProjectId) return [];
    return [{ projectId, clientProjectId }];
  });

  const relatedIds = [
    ...projectIds,
    ...links.map((link) => link.projectId),
  ];
  const entries = await fetchInChunks<EntryHourRow>(relatedIds, async (chunk) =>
    fetchAllRows<EntryHourRow>((from, to) =>
      supabase
        .from('day_report_entries')
        .select('staff_id, related_id, hours')
        .in('related_id', chunk)
        .order('id', { ascending: true })
        .range(from, to),
    ),
  );

  const winners = topDeveloperByClientProject(
    entries.map((row) => ({
      staffId: row.staff_id,
      relatedId: row.related_id,
      hours: row.hours,
    })),
    links,
    projectIds,
  );
  const nameMap = await fetchStaffNameMap([...winners.values()].map((winner) => winner.staffId));
  const names: Record<string, string> = {};
  for (const [clientProjectId, winner] of winners) {
    const name = nameMap[winner.staffId]?.trim();
    if (name) names[clientProjectId] = name;
  }
  return names;
}

/** Display name of the staff with the most day-report hours on each client project. */
export function useClientProjectTopDevelopers(clientProjectIds: readonly string[], enabled: boolean) {
  const idKey = useMemo(
    () => [...new Set(clientProjectIds.map((id) => id.trim()).filter(Boolean))].sort().join('\n'),
    [clientProjectIds],
  );
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(enabled && idKey.length > 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !idKey) {
      setNames({});
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchTopDeveloperNames(idKey.split('\n'))
      .then((next) => {
        if (cancelled) return;
        setNames(next);
        setError(null);
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        console.error('[ClientProjectTopDevelopers] Failed to load developers:', err);
        setError(err instanceof Error ? err.message : String(err));
        setNames({});
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, idKey]);

  return { names, loading, error };
}
