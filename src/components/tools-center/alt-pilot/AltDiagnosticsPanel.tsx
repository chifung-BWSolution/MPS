import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Globe2,
  Loader2,
  Save,
  ScanSearch,
  ServerCog,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  altErrorMessage,
  diagnoseAltSite,
  isAltSyncSchemaMissing,
  saveAltSiteTarget,
} from '@/lib/altApi.ts';
import {
  ALT_FAILURE_CLASS_LABELS,
  ALT_FETCH_ERROR_LABELS,
} from '@/lib/altDiagnostics.ts';
import { ALT_PLATFORM_LABELS } from '@/lib/altTypes.ts';
import type {
  AltDiagnoseResult,
  AltPlatform,
  AltSiteTargetRow,
} from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';

const PLATFORM_OPTIONS: AltPlatform[] = [
  'framer',
  'shopify',
  'wordpress',
  'webflow',
  'readdy',
  'beauty100',
  'next_custom',
  'manual',
  'unknown',
];

export interface AltDiagnosticsPanelProps {
  siteId: string;
  siteDomain: string;
  pageUrl: string;
  siteTarget: AltSiteTargetRow | null;
  schemaReady: boolean;
  canManage: boolean;
  onSiteTargetSaved: (target: AltSiteTargetRow) => void;
}

interface DraftTarget {
  canonical_url: string;
  allowed_hosts: string;
  platform: AltPlatform;
  framer_project_id: string;
  framer_project_url: string;
  shopify_shop_domain: string;
  sync_enabled: boolean;
  framer_publish_enabled: boolean;
}

function draftFromTarget(target: AltSiteTargetRow | null, siteDomain: string): DraftTarget {
  return {
    canonical_url: target?.canonical_url || siteDomain,
    allowed_hosts: (target?.allowed_hosts || []).join(', '),
    platform: target?.platform || 'unknown',
    framer_project_id: target?.framer_project_id || '',
    framer_project_url: target?.framer_project_url || '',
    shopify_shop_domain: target?.shopify_shop_domain || '',
    sync_enabled: target?.sync_enabled ?? false,
    framer_publish_enabled: target?.framer_publish_enabled ?? false,
  };
}

function StatusChip({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]',
        ok
          ? 'border-teal-200 bg-[#f0fdfa] text-teal-800'
          : 'border-rose-200 bg-rose-50 text-rose-700',
      )}
    >
      {ok ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
      {label}
    </span>
  );
}

export function AltDiagnosticsPanel({
  siteId,
  siteDomain,
  pageUrl,
  siteTarget,
  schemaReady,
  canManage,
  onSiteTargetSaved,
}: AltDiagnosticsPanelProps) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(pageUrl || siteDomain);
  const [diagnosing, setDiagnosing] = useState(false);
  const [result, setResult] = useState<AltDiagnoseResult | null>(null);
  const [draft, setDraft] = useState<DraftTarget>(() => draftFromTarget(siteTarget, siteDomain));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(draftFromTarget(siteTarget, siteDomain));
  }, [siteTarget, siteDomain]);

  useEffect(() => {
    if (!url.trim()) setUrl(pageUrl || siteDomain);
  }, [pageUrl, siteDomain, url]);

  const runDiagnose = useCallback(async () => {
    setDiagnosing(true);
    setResult(null);
    try {
      const data = await diagnoseAltSite({
        url: url.trim() || siteDomain,
        site_id: siteId || undefined,
        site_target_id: siteTarget?.id,
      });
      setResult(data);
      if (data.ok) toast.success('站點可抓取');
      else toast.warning(`${ALT_FETCH_ERROR_LABELS[data.error_code] || '診斷失敗'}`);
    } catch (error) {
      toast.error(altErrorMessage(error));
    } finally {
      setDiagnosing(false);
    }
  }, [url, siteDomain, siteId, siteTarget?.id]);

  const saveTarget = useCallback(async () => {
    setSaving(true);
    try {
      const target = await saveAltSiteTarget({
        id: siteTarget?.id,
        site_id: siteId || null,
        canonical_url: draft.canonical_url.trim(),
        allowed_hosts: draft.allowed_hosts
          .split(/[\s,;]+/)
          .map((host) => host.trim())
          .filter(Boolean),
        platform: draft.platform,
        framer_project_id: draft.framer_project_id.trim(),
        framer_project_url: draft.framer_project_url.trim(),
        shopify_shop_domain: draft.shopify_shop_domain.trim(),
        sync_enabled: draft.sync_enabled,
        framer_publish_enabled: draft.framer_publish_enabled,
      });
      onSiteTargetSaved(target);
      toast.success('已儲存站點設定');
    } catch (error) {
      if (isAltSyncSchemaMissing(error)) {
        toast.error('同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。');
      } else {
        toast.error(altErrorMessage(error));
      }
    } finally {
      setSaving(false);
    }
  }, [draft, siteId, siteTarget?.id, onSiteTargetSaved]);

  const hops = result?.hops || [];
  const summary = useMemo(() => {
    if (!result) return null;
    return {
      ok: result.ok,
      label: result.ok
        ? `正常（HTTP ${result.http_status ?? '—'}，${result.bytes} bytes）`
        : ALT_FETCH_ERROR_LABELS[result.error_code] || '抓取失敗',
    };
  }, [result]);

  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#f0fdfa] text-[#0D9488]">
            <ServerCog size={15} />
          </span>
          <span>
            <span className="block text-[13px] font-semibold text-[#0d1a2d]">站點連線與診斷</span>
            <span className="block text-[11px] text-muted-foreground">
              逐跳檢查 redirect、HTTP、DNS／TLS、大小、渲染需求，並設定 allowed hosts 與同步平台。
            </span>
          </span>
        </span>
        <span className="flex items-center gap-2">
          {summary ? <StatusChip ok={summary.ok} label={summary.label} /> : null}
          <ChevronDown
            size={16}
            className={cn('shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          />
        </span>
      </button>

      {open ? (
        <div className="space-y-5 border-t border-border px-4 py-4">
          <section className="space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1">
                <Label className="text-[11px] text-muted-foreground">要診斷的頁面 URL</Label>
                <Input
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://example.com/page"
                  className="mt-1 h-9 text-[12px]"
                />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-9 gap-1.5 bg-[#0D9488] px-3 text-[12px] text-white hover:bg-[#0b8076]"
                onClick={() => void runDiagnose()}
                disabled={diagnosing}
              >
                {diagnosing ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />}
                診斷
              </Button>
            </div>
            {!schemaReady ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                同步資料表尚未建立（alt_site_targets）；仍可診斷，但 allowed hosts 暫時只來自 v1 站點主檔與
                ALT_ALLOWED_HOSTS。請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。
              </p>
            ) : null}
          </section>

          {result ? (
            <section className="space-y-2 rounded-md border border-border bg-[#f8fafc] p-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <StatusChip ok={result.ok} label={summary?.label || '—'} />
                <span className="text-muted-foreground">
                  失敗分類：{ALT_FAILURE_CLASS_LABELS[result.failure_class] || result.failure_class}
                </span>
                <span className="text-muted-foreground">elapsed {result.elapsed_ms}ms</span>
                <span className="text-muted-foreground">
                  平台：{ALT_PLATFORM_LABELS[result.platform] || result.platform}
                </span>
                {result.renderer_required ? (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800">
                    需要 JS 渲染
                  </span>
                ) : null}
              </div>

              <p className="break-all text-[11px] text-muted-foreground">
                最終 URL：{result.final_url || '—'}
              </p>
              {result.allowed_hosts.length > 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  allowed hosts：{result.allowed_hosts.join('、')}
                </p>
              ) : (
                <p className="text-[11px] text-rose-600">沒有可用 allowed hosts，任何抓取都會被拒絕。</p>
              )}

              {hops.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-[11px]">
                    <thead>
                      <tr className="text-muted-foreground">
                        <th className="py-1 pr-2 font-medium">#</th>
                        <th className="py-1 pr-2 font-medium">URL</th>
                        <th className="py-1 pr-2 font-medium">HTTP</th>
                        <th className="py-1 pr-2 font-medium">allowed</th>
                        <th className="py-1 pr-2 font-medium">代碼</th>
                        <th className="py-1 font-medium">耗時</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hops.map((hop, index) => (
                        <tr key={`${hop.url}-${index}`} className="border-t border-border/60">
                          <td className="py-1 pr-2">{index + 1}</td>
                          <td className="max-w-[280px] truncate py-1 pr-2" title={hop.url}>
                            {hop.url}
                          </td>
                          <td className="py-1 pr-2">{hop.status ?? '—'}</td>
                          <td className={cn('py-1 pr-2', hop.allowed ? 'text-teal-700' : 'text-rose-600')}>
                            {hop.allowed ? '是' : '否'}
                          </td>
                          <td className="py-1 pr-2">{hop.error_code || '—'}</td>
                          <td className="py-1">{hop.elapsed_ms}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {result.error_message ? (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  {result.error_message}
                </p>
              ) : null}

              {result.suggestions.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-[11px] text-muted-foreground">
                  {result.suggestions.map((suggestion) => (
                    <li key={suggestion}>{suggestion}</li>
                  ))}
                </ul>
              ) : null}

              {result.notes.length > 0 ? (
                <ul className="space-y-1 text-[11px] text-muted-foreground">
                  {result.notes.map((note) => (
                    <li key={note}>· {note}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <section className="space-y-3 rounded-md border border-border p-3">
            <div className="flex items-center gap-2">
              <Globe2 size={14} className="text-[#0D9488]" />
              <h4 className="text-[12px] font-semibold text-[#0d1a2d]">站點 target（allowed hosts／平台／同步）</h4>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] text-muted-foreground">Canonical URL</Label>
                <Input
                  value={draft.canonical_url}
                  onChange={(event) => setDraft({ ...draft, canonical_url: event.target.value })}
                  className="mt-1 h-9 text-[12px]"
                  disabled={!canManage}
                />
              </div>
              <div>
                <Label className="text-[11px] text-muted-foreground">真實平台</Label>
                <Select
                  value={draft.platform}
                  onValueChange={(value) => setDraft({ ...draft, platform: value as AltPlatform })}
                  disabled={!canManage}
                >
                  <SelectTrigger className="mt-1 h-9 bg-white text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLATFORM_OPTIONS.map((platform) => (
                      <SelectItem key={platform} value={platform} className="text-[12px]">
                        {ALT_PLATFORM_LABELS[platform]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label className="text-[11px] text-muted-foreground">
                  Allowed hosts（逗號分隔；含已審核的網域別名，禁止萬用字元）
                </Label>
                <Input
                  value={draft.allowed_hosts}
                  onChange={(event) => setDraft({ ...draft, allowed_hosts: event.target.value })}
                  placeholder="example.com, www.example.com"
                  className="mt-1 h-9 text-[12px]"
                  disabled={!canManage}
                />
              </div>
              {draft.platform === 'framer' ? (
                <>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Framer project ID</Label>
                    <Input
                      value={draft.framer_project_id}
                      onChange={(event) => setDraft({ ...draft, framer_project_id: event.target.value })}
                      className="mt-1 h-9 text-[12px]"
                      disabled={!canManage}
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Framer project URL</Label>
                    <Input
                      value={draft.framer_project_url}
                      onChange={(event) => setDraft({ ...draft, framer_project_url: event.target.value })}
                      placeholder="https://framer.com/projects/..."
                      className="mt-1 h-9 text-[12px]"
                      disabled={!canManage}
                    />
                  </div>
                </>
              ) : null}
              {draft.platform === 'shopify' ? (
                <div className="sm:col-span-2">
                  <Label className="text-[11px] text-muted-foreground">Shopify shop domain</Label>
                  <Input
                    value={draft.shopify_shop_domain}
                    onChange={(event) => setDraft({ ...draft, shopify_shop_domain: event.target.value })}
                    placeholder="your-shop.myshopify.com"
                    className="mt-1 h-9 text-[12px]"
                    disabled={!canManage}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Switch
                  checked={draft.sync_enabled}
                  onCheckedChange={(checked) => setDraft({ ...draft, sync_enabled: checked })}
                  disabled={!canManage}
                />
                允許自動同步
              </label>
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <Switch
                  checked={draft.framer_publish_enabled}
                  onCheckedChange={(checked) => setDraft({ ...draft, framer_publish_enabled: checked })}
                  disabled={!canManage}
                />
                Framer 寫入後每頁 Publish 一次
              </label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ml-auto h-8 gap-1.5 bg-white text-[12px]"
                onClick={() => void saveTarget()}
                disabled={!canManage || saving || !schemaReady}
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                儲存設定
              </Button>
            </div>
            {!canManage ? (
              <p className="text-[10px] text-muted-foreground">
                只有管理人員可以修改站點連線與同步設定。
              </p>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
