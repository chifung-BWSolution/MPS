import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';
import { updateSocialGroup, type SocialGroupEditorPatch } from '@/lib/contentSocialApi.ts';
import type { SocialGroupRow } from '@/lib/contentSocialGroups.ts';

const LEVELS = [
  { id: 0, label: 'L0 關閉' },
  { id: 1, label: 'L1 推薦選題' },
  { id: 2, label: 'L2 自動生成待審' },
] as const;

interface PreviewRow {
  title: string;
  score: number;
  eligible: boolean;
  reason: string;
}

export function GroupProfileFields({
  group,
  canWrite,
}: {
  group: SocialGroupRow;
  canWrite: boolean;
}) {
  const [level, setLevel] = useState(group.autopilot_level ?? 2);
  const [includeText, setIncludeText] = useState((group.include_keywords ?? []).join('，'));
  const [excludeText, setExcludeText] = useState((group.exclude_keywords ?? []).join('，'));
  const [threshold, setThreshold] = useState(String(group.relevance_threshold ?? 60));
  const [examples, setExamples] = useState((group.example_urls ?? []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ selected: PreviewRow[]; rejected: PreviewRow[] } | null>(null);

  useEffect(() => {
    setLevel(group.autopilot_level ?? 2);
    setIncludeText((group.include_keywords ?? []).join('，'));
    setExcludeText((group.exclude_keywords ?? []).join('，'));
    setThreshold(String(group.relevance_threshold ?? 60));
    setExamples((group.example_urls ?? []).join('\n'));
    setPreview(null);
  }, [group.id, group.autopilot_level, group.include_keywords, group.exclude_keywords, group.relevance_threshold, group.example_urls]);

  const split = (value: string) => value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean);

  const save = async () => {
    setBusy(true);
    try {
      const patch: SocialGroupEditorPatch = {
        autopilotLevel: level,
        includeKeywords: split(includeText),
        excludeKeywords: split(excludeText),
        relevanceThreshold: Number(threshold),
        exampleUrls: split(examples),
      };
      await updateSocialGroup(group.id, patch);
      toast.success('主題畫像已儲存');
      window.dispatchEvent(new Event('focus'));
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const runPreview = async () => {
    setBusy(true);
    try {
      const result = await invokeContentFunction<{ selected: PreviewRow[]; rejected: PreviewRow[] }>(
        'content-social',
        {
          action: 'preview_group_profile',
          group_id: group.id,
          include_keywords: split(includeText),
          exclude_keywords: split(excludeText),
          relevance_threshold: Number(threshold),
          group_tags: group.group_tags ?? [],
        },
      );
      setPreview({ selected: result.selected ?? [], rejected: result.rejected ?? [] });
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-3">
      <p className="text-[12px] font-semibold text-[#0d1a2d]">自動化等級與主題畫像</p>
      <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
        主站必填，社媒賬號可選。不綁社媒賬號時，本組只負責官網主文選題，不會產生分流。
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        {LEVELS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={!canWrite}
            onClick={() => setLevel(item.id)}
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
              level === item.id ? 'border-[#0d1a2d] bg-[#0d1a2d] text-white' : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="mt-2 block text-[10.5px] font-semibold text-slate-500">
        必含詞（逗號分隔，命中加分）
        <Input value={includeText} disabled={!canWrite} onChange={(event) => setIncludeText(event.target.value)} className="mt-1 h-8 bg-white text-[12px]" />
      </label>
      <label className="mt-2 block text-[10.5px] font-semibold text-slate-500">
        排除詞（命中直接淘汰）
        <Input value={excludeText} disabled={!canWrite} onChange={(event) => setExcludeText(event.target.value)} className="mt-1 h-8 bg-white text-[12px]" />
      </label>
      <label className="mt-2 block text-[10.5px] font-semibold text-slate-500">
        相關度門檻（0–100，預設 60）
        <Input value={threshold} disabled={!canWrite} onChange={(event) => setThreshold(event.target.value)} className="mt-1 h-8 w-24 bg-white text-[12px]" />
      </label>
      <label className="mt-2 block text-[10.5px] font-semibold text-slate-500">
        範例好文網址（最多 3 行）
        <textarea
          value={examples}
          disabled={!canWrite}
          onChange={(event) => setExamples(event.target.value)}
          className="mt-1 min-h-[56px] w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[12px]"
        />
      </label>
      <div className="mt-2 flex gap-1.5">
        <Button type="button" size="sm" disabled={!canWrite || busy} onClick={() => void save()}>
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          儲存畫像
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void runPreview()}>
          近 3 日試算
        </Button>
      </div>
      {preview && (
        <div className="mt-2 space-y-1 text-[11px]">
          <p className="font-semibold text-teal-700">會入選</p>
          {preview.selected.length === 0 ? <p className="text-slate-500">沒有達標熱點</p> : preview.selected.map((row) => (
            <p key={row.title}>{Math.round(row.score)} 分 · {row.title}</p>
          ))}
          <p className="font-semibold text-slate-500">會淘汰</p>
          {preview.rejected.slice(0, 4).map((row) => (
            <p key={`${row.title}-${row.reason}`} className="text-slate-500">{row.title} · {row.reason}</p>
          ))}
        </div>
      )}
    </section>
  );
}
