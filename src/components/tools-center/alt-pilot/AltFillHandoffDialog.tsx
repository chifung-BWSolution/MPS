import { CheckCircle2, Copy, ExternalLink, KeyRound, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { copyTextToClipboard } from '@/lib/altCsv.ts';
import { buildAltHandoffTsv, type AltFillHandoffItem } from '@/lib/altFillTargets.ts';
import { ALT_PLATFORM_LABELS } from '@/lib/altTypes.ts';

export interface AltFillHandoffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: AltFillHandoffItem[];
  canFillFramer?: boolean;
  onFillFramer?: (suggestionIds: string[]) => void;
  oauthProvider?: 'framer' | 'shopify' | null;
  oauthMessage?: string;
  shopifyOAuthConfigured?: boolean;
  onCopyOAuthLink?: (provider: 'framer' | 'shopify') => void;
  onQueueForBridge?: (suggestionIds: string[]) => void;
}

function platformLabel(item: AltFillHandoffItem): string {
  return ALT_PLATFORM_LABELS[item.target.platform] || item.target.platform;
}

async function copyText(text: string, successMessage: string): Promise<void> {
  const copied = await copyTextToClipboard(text);
  if (copied) toast.success(successMessage);
  else toast.warning('剪貼簿被瀏覽器拒絕，請手動選取 ALT 複製。');
}

export function AltFillHandoffDialog({
  open,
  onOpenChange,
  items,
  canFillFramer = false,
  onFillFramer,
  oauthProvider = null,
  oauthMessage = '',
  shopifyOAuthConfigured = false,
  onCopyOAuthLink,
  onQueueForBridge,
}: AltFillHandoffDialogProps) {
  const openable = items.filter((item) => Boolean(item.target.url));
  const oauthLabel = oauthProvider === 'framer' ? 'Framer' : oauthProvider === 'shopify' ? 'Shopify' : '';
  const showOAuthButton = oauthProvider === 'framer' || (oauthProvider === 'shopify' && shopifyOAuthConfigured);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <CheckCircle2 size={17} className="text-[#0D9488]" />
            已批准，前往平台填寫
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            {oauthMessage ||
              '批准已完成；可先完成 OAuth 一次授權（複製連結貼到本機 Chrome "Login" 點確認）讓 GrokBot 自動秒填，或直接複製手動貼上。'}
          </DialogDescription>
        </DialogHeader>

        {oauthProvider === 'shopify' && !shopifyOAuthConfigured ? (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-900">
            Shopify 未綁定 API 憑證。可走本機 Chrome Bridge 填入，或到站點設定填入 Token。
          </div>
        ) : null}

        {showOAuthButton && oauthProvider && onCopyOAuthLink ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-[#f0fdfa] px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-teal-900">
                一鍵啟用 {oauthLabel} 自動秒填（推薦）
              </p>
              <p className="mt-0.5 text-[11px] text-teal-800">
                點擊右側按鈕複製 OAuth 連結，貼到本機已登入「Login」帳號的 Chrome 完成一次授權，之後批准即由 GrokBot 秒級寫入。
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              className="h-8 shrink-0 gap-1.5 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
              onClick={() => onCopyOAuthLink(oauthProvider)}
            >
              <KeyRound size={12} />
              複製 {oauthLabel} OAuth 連結
            </Button>
          </div>
        ) : null}

        <div className="mt-3 max-h-[52vh] space-y-2 overflow-y-auto pr-1">
          {items.map((item) => {
            const isDecorative = !item.alt;
            return (
              <div
                key={item.id}
                className="rounded-lg border border-border bg-[#f8fafc] px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#0d1a2d]" title={item.filename}>
                    {item.filename || '未命名圖片'}
                  </span>
                  <span className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground">
                    {platformLabel(item)}
                  </span>
                  <span
                    className={
                      item.target.exact
                        ? 'rounded-full border border-teal-200 bg-[#f0fdfa] px-2 py-0.5 text-[10px] text-teal-800'
                        : 'rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] text-amber-800'
                    }
                  >
                    {item.target.exact ? '已定位具體資源' : '未定位具體資源'}
                  </span>
                </div>

                <p className="mt-1 break-words text-[12px] leading-relaxed text-[#0d1a2d]">
                  {isDecorative ? '（裝飾圖，ALT 留空 alt=""）' : item.alt}
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                  {item.target.label}：{item.target.reason}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {item.target.url ? (
                    <Button
                      asChild
                      size="sm"
                      className="h-7 gap-1 bg-[#0D9488] px-2.5 text-[11px] text-white hover:bg-[#0b8076]"
                    >
                      <a href={item.target.url} target="_blank" rel="noreferrer">
                        <ExternalLink size={11} />
                        開啟 {item.target.label}
                      </a>
                    </Button>
                  ) : (
                    <span className="text-[10px] text-rose-600">沒有可開啟的頁面</span>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 bg-white px-2.5 text-[11px]"
                    onClick={() => void copyText(item.alt, '已複製 ALT')}
                  >
                    <Copy size={11} />
                    複製
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-[10px] text-muted-foreground">
            共 {items.length} 張；可開啟 {openable.length} 張。
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {onQueueForBridge ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-teal-200 bg-[#f0fdfa] text-[11px] text-teal-800 hover:bg-teal-50"
                onClick={() => onQueueForBridge(items.map((item) => item.id))}
                disabled={items.length === 0}
                title="排入 GrokBot 任務佇列，待本機 Chrome Login Bridge 啟動後自動批次填入"
              >
                <ShieldCheck size={12} />
                排入 GrokBot 佇列
              </Button>
            ) : canFillFramer && onFillFramer ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-teal-200 bg-[#f0fdfa] text-[11px] text-teal-800 hover:bg-teal-50"
                onClick={() => onFillFramer(items.map((item) => item.id))}
                disabled={items.length === 0}
                title="寫入 Framer 專案；完成後請在 Framer 檢查"
              >
                <ShieldCheck size={12} />
                填入 Framer
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 bg-white text-[11px]"
              onClick={() => void copyText(buildAltHandoffTsv(items), '已複製全部（檔名 + ALT）')}
            >
              <Copy size={12} />
              複製全部（TSV）
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
              onClick={() => onOpenChange(false)}
            >
              完成
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
