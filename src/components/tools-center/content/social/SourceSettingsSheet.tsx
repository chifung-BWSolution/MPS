import { useCallback, useEffect, useState } from 'react';
import { Loader2, Play, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';

interface ContentSource {
  id: string;
  name: string;
  kind: string;
  url: string;
  tier: number;
  enabled: boolean;
  last_fetched_at: string | null;
  consecutive_empty: number;
  last_error: string | null;
  scope_tags: string[] | null;
  scope_group_ids: string[] | null;
  items_7d?: number;
}

const KIND_LABEL: Record<string, string> = {
  rss: 'RSS／Atom',
  sitemap: 'Sitemap',
  hotlist: '熱榜',
  manual: '手動',
};

export function SourceSettingsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [sources, setSources] = useState<ContentSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<'rss' | 'sitemap'>('rss');
  const [scopeTags, setScopeTags] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invokeContentFunction<{ sources: ContentSource[] }>('content-sources', {
        action: 'list_sources',
      });
      setSources(result.sources ?? []);
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const create = async () => {
    setBusy(true);
    try {
      await invokeContentFunction('content-sources', {
        action: 'upsert_source',
        name,
        url,
        kind,
        scope_tags: scopeTags.split(/[,，]/).map((item) => item.trim()).filter(Boolean),
      });
      setName('');
      setUrl('');
      setScopeTags('');
      toast.success('已新增來源');
      await load();
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const test = async (id: string) => {
    setBusy(true);
    try {
      const result = await invokeContentFunction<{ inserted?: number; clustered?: number; error?: string }>(
        'content-sources',
        { action: 'test_source', id },
      );
      if (result.error) toast.error(result.error);
      else toast.success(`測試完成：新增 ${result.inserted ?? 0}、併入既有事件 ${result.clustered ?? 0}`);
      await load();
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await invokeContentFunction('content-sources', { action: 'delete_source', id });
      setSources((current) => current.filter((source) => source.id !== id));
    } catch (error) {
      toast.error(contentErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>來源設定</SheetTitle>
          <SheetDescription>
            管理 RSS 與競品／媒體 Sitemap。空的標籤範圍代表全域；填了標籤就只供給帶這些標籤的分組。
          </SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-3">
          <div className="space-y-2 rounded-md border border-[rgba(13,26,45,0.08)] p-3">
            <div className="flex gap-1.5">
              <Button type="button" size="sm" variant={kind === 'rss' ? 'default' : 'outline'} onClick={() => setKind('rss')}>RSS</Button>
              <Button type="button" size="sm" variant={kind === 'sitemap' ? 'default' : 'outline'} onClick={() => setKind('sitemap')}>Sitemap</Button>
            </div>
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="來源名稱" />
            <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/sitemap.xml" />
            <Input value={scopeTags} onChange={(event) => setScopeTags(event.target.value)} placeholder="範圍標籤，逗號分隔；留空＝全域" />
            <Button type="button" size="sm" disabled={busy || !name.trim() || !url.trim()} onClick={() => void create()}>
              新增來源
            </Button>
          </div>
          {loading ? <div className="h-16 animate-pulse rounded-md bg-slate-100" /> : null}
          <ul className="space-y-2">
            {sources.map((source) => (
              <li key={source.id} className="rounded-md border border-[rgba(13,26,45,0.08)] px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-[#0d1a2d]">{source.name}</p>
                    <p className="truncate text-[11px] text-slate-500">{KIND_LABEL[source.kind] ?? source.kind} · {source.url}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      近 7 日 {source.items_7d ?? 0} 則
                      {source.consecutive_empty > 0 ? ` · 連續空抓 ${source.consecutive_empty}` : ''}
                      {source.last_error ? ` · ${source.last_error}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void test(source.id)} title="立即測試抓取">
                      {busy ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void remove(source.id)} title="刪除來源">
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}
