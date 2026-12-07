import { useState } from 'react';
import { CheckCircle2, Copy, Loader2, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { altErrorMessage, createAltPluginPairing, type AltPluginPairing, type AltPluginPresence } from '@/lib/altApi.ts';
import { copyTextToClipboard } from '@/lib/altCsv.ts';
import type { AltSiteTargetRow } from '@/lib/altTypes.ts';

export interface AltFramerPluginDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteTarget: AltSiteTargetRow | null;
  presence: AltPluginPresence | null;
  onRefresh: () => void;
}

const PLUGIN_PATH = '/framer-plugin/';

export function AltFramerPluginDialog({
  open,
  onOpenChange,
  siteTarget,
  presence,
  onRefresh,
}: AltFramerPluginDialogProps) {
  const [pairing, setPairing] = useState<AltPluginPairing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pluginUrl = `${window.location.origin}${PLUGIN_PATH}`;

  const createCode = async () => {
    if (!siteTarget) {
      setError('尚未選擇 Framer 站點。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await createAltPluginPairing(siteTarget.id);
      setPairing(data);
      toast.success('已產生配對碼，5 分鐘內有效。');
    } catch (pairingError) {
      setError(altErrorMessage(pairingError));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, message: string) => {
    const copied = await copyTextToClipboard(text);
    if (copied) toast.success(message);
    else toast.warning('剪貼簿被拒絕，請手動複製。');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <PlugZap size={17} className="text-[#0D9488]" />
            Framer 插件
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            先在 Framer 開啟 ALT Pilot 插件；插件在線後，MPS 才可以把 ALT 送到面板讓你確認。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-3">
          <div className="flex items-center justify-between rounded-md border border-border bg-[#f8fafc] px-3 py-2 text-[11px]">
            <span className="flex items-center gap-1.5">
              {presence?.online ? (
                <>
                  <CheckCircle2 size={13} className="text-teal-600" />
                  插件在線
                </>
              ) : (
                <>
                  <XCircle size={13} className="text-rose-500" />
                  插件未連接
                </>
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-white px-2 text-[10px]"
              onClick={onRefresh}
            >
              <RefreshCw size={11} />
              重新檢測
            </Button>
          </div>

          <div className="rounded-md border border-border bg-white px-3 py-3">
            <p className="text-[12px] font-medium text-[#0d1a2d]">1. 在 Framer 加入插件 URL</p>
            <div className="mt-1 flex items-center gap-1.5">
              <code className="min-w-0 flex-1 truncate rounded bg-[#f1f5f9] px-2 py-1 text-[10px] text-[#334155]">
                {pluginUrl}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 bg-white px-2 text-[10px]"
                onClick={() => void copy(pluginUrl, '已複製插件 URL')}
              >
                <Copy size={11} />
                複製
              </Button>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
              Framer → Plugins → Open Plugin from URL → 貼上；Workspace 管理員可加入 Team Plugins。
            </p>
          </div>

          <div className="rounded-md border border-border bg-white px-3 py-3">
            <p className="text-[12px] font-medium text-[#0d1a2d]">2. 在插件輸入配對碼</p>
            <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
              配對碼只綁定這個 Framer 專案，5 分鐘內有效。
            </p>
            {pairing ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-teal-200 bg-[#f0fdfa] px-4 py-2 font-mono text-[22px] tracking-[0.2em] text-teal-800">
                  {pairing.code}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 bg-white text-[11px]"
                  onClick={() => void copy(pairing.code, '已複製配對碼')}
                >
                  <Copy size={12} />
                  複製
                </Button>
                <span className="text-[10px] text-muted-foreground">
                  有效至 {new Date(pairing.expires_at).toLocaleTimeString()}
                </span>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                className="mt-2 h-8 gap-1 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
                disabled={busy || !siteTarget}
                onClick={() => void createCode()}
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : <PlugZap size={12} />}
                產生配對碼
              </Button>
            )}
          </div>

          {error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
              {error}
            </div>
          ) : null}

          {presence?.online ? (
            <p className="text-[11px] text-teal-700">
              已連接，關閉這個視窗後按「填入 Framer」就會送到插件面板。
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              插件連上後，這個視窗會顯示「插件在線」；按「重新檢測」可手動刷新。
            </p>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              className="h-8 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
              onClick={() => onOpenChange(false)}
            >
              關閉
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
