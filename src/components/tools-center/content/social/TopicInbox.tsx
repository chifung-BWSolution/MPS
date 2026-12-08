import { useCallback, useEffect, useState } from 'react';
import { Loader2, PenLine, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';

interface TopicMatch {
  id: string;
  event_id: string;
  group_id: string;
  score: number;
  reason: string | null;
  status: string;
  article_id: string | null;
  title?: string | null;
}

/**
 * L1 選題待確認。人點「寫這篇」才觸發生成。
 */
export function TopicInbox({ navigate }: { navigate: ContentNavigate }) {
  const [rows, setRows] = useState<TopicMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invokeContentFunction<{ matches: TopicMatch[] }>('content-social', {
        action: 'list_event_matches',
        status: 'pending_confirm',
        limit: 50,
      });
      setRows(result.matches ?? []);
    } catch (error) {
      toast.error(contentErrorMessage(error));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const confirm = async (match: TopicMatch) => {
    setBusyId(match.id);
    try {
      const result = await invokeContentFunction<{ article_id?: string; status: string }>('content-social', {
        action: 'confirm_match',
        match_id: match.id,
      });
      toast.success(result.status === 'generated' ? '已開始寫這篇' : '已記下，但沒有產出主文');
      if (result.article_id) navigate('seo', 'studio', result.article_id);
      else void load();
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  const skip = async (match: TopicMatch) => {
    setBusyId(match.id);
    try {
      await invokeContentFunction('content-social', { action: 'skip_match', match_id: match.id });
      setRows((current) => current.filter((row) => row.id !== match.id));
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <div className="h-24 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white" />;
  }
  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
        目前沒有待確認的選題。L1 分組會在 09:00 / 15:00 把題目送進來。
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2.5 shadow-card">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[#0d1a2d]">{row.title || '未命名熱點'} · {Math.round(Number(row.score) || 0)} 分</p>
            <p className="text-[11.5px] text-slate-500">{row.reason || '等待確認是否撰寫'}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" variant="outline" disabled={busyId === row.id} onClick={() => void skip(row)}>
              <X size={12} /> 跳過
            </Button>
            <Button type="button" size="sm" disabled={busyId === row.id} onClick={() => void confirm(row)}>
              {busyId === row.id ? <Loader2 size={12} className="animate-spin" /> : <PenLine size={12} />}
              寫這篇
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
