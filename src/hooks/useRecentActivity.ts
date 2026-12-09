import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchStaffNameMap } from '@/components/day-report/staffNameLookup';

export type RecentActivityItem = {
  id: string;
  user: string;
  action: string;
  time: string;             // human-formatted (e.g. "10 分鐘前")
  occurredAt: string;       // ISO timestamp
  navModule?: string;
  navSubModule?: string;
};

const ACTIVITY_LIMIT = 8;

const formatRelative = (iso: string): string => {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return '剛剛';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHr = diffMin / 60;
  if (diffHr < 24) {
    const rounded = diffHr >= 2 ? Math.floor(diffHr) : Math.round(diffHr * 2) / 2;
    return `${rounded} 小時前`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(iso).toLocaleDateString('zh-Hant');
};

const safeName = (a: { name_zh?: string | null; name_en?: string | null }) =>
  a?.name_zh?.trim() || a?.name_en?.trim() || '藝人';

export function useRecentActivity() {
  const [items, setItems] = useState<RecentActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const load = async () => {
      setLoading(true);

      try {
      const [dayReportsRes, artistRes, eventsRes] = await Promise.all([
        supabase
          .from('day_reports')
          .select('id, staff_id, report_date, submitted_at, status')
          .order('submitted_at', { ascending: false })
          .limit(ACTIVITY_LIMIT)
          .abortSignal(signal),
        supabase
          .from('kol_apply')
          .select('id, name, name_en, applied_at, reviewed_at, audit_status')
          .eq('source', 'artist_form')
          .in('audit_status', ['added_to_db', 'rejected'])
          .order('applied_at', { ascending: false })
          .limit(ACTIVITY_LIMIT)
          .abortSignal(signal),
        supabase
          .from('upcoming_event')
          .select('id, title, type, brand, created_at')
          .order('created_at', { ascending: false })
          .limit(ACTIVITY_LIMIT)
          .abortSignal(signal),
      ]);

      // Resolve staff display names for any staff_id we encountered.
      const staffIds = Array.from(
        new Set((dayReportsRes.data ?? []).map(r => r.staff_id).filter(Boolean) as string[]),
      );
      const staffNameById = staffIds.length > 0
        ? await fetchStaffNameMap(staffIds)
        : {};

      const merged: RecentActivityItem[] = [];

      (dayReportsRes.data ?? []).forEach(r => {
        const ts = (r.submitted_at as string) || '';
        if (!ts) return;
        const user = staffNameById[r.staff_id as string] || (r.staff_id as string) || '同事';
        const action = r.status === 'approved' ? `提交的日報已核准（${r.report_date}）` : `提交了日報（${r.report_date}）`;
        merged.push({
          id: `dr-${r.id}`,
          user,
          action,
          time: formatRelative(ts),
          occurredAt: ts,
          navModule: 'day-report',
          navSubModule: 'team-view',
        });
      });

      (artistRes.data ?? []).forEach(a => {
        const accepted = a.audit_status === 'added_to_db';
        const ts = ((accepted ? a.reviewed_at : a.reviewed_at) as string) || (a.applied_at as string) || '';
        if (!ts) return;
        const person = { name_zh: a.name as string | null, name_en: a.name_en as string | null };
        merged.push({
          id: `${accepted ? 'ca' : 'ra'}-${a.id}`,
          user: '藝人組',
          action: accepted ? `取錄了藝人 ${safeName(person)}` : `不錄用藝人 ${safeName(person)}`,
          time: formatRelative(ts),
          occurredAt: ts,
          navModule: 'talent',
          navSubModule: accepted ? 'list' : 'interviews',
        });
      });

      (eventsRes.data ?? []).forEach(e => {
        const ts = (e.created_at as string) || '';
        if (!ts) return;
        merged.push({
          id: `ev-${e.id}`,
          user: (e.brand as string) || '行銷組',
          action: `新增了活動「${e.title}」`,
          time: formatRelative(ts),
          occurredAt: ts,
          navModule: 'marketing',
          navSubModule: 'google-ads',
        });
      });

      merged.sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1));

      if (!signal.aborted) {
        setItems(merged.slice(0, ACTIVITY_LIMIT));
        setLoading(false);
      }
      } catch (err) {
        if (signal.aborted) return;
        setLoading(false);
      }
    };

    void load();
    return () => {
      controller.abort();
    };
  }, []);

  return { items, loading };
}
