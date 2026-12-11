import { Building2, Compass, Link2, Loader2, ScanSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { hostOf } from '@/lib/altUrl.ts';
import type { WebsiteProfileFull } from '@/types/app';

export interface PageAnalyzeFormProps {
  sites: WebsiteProfileFull[];
  sitesLoading: boolean;
  siteId: string;
  onSiteIdChange: (siteId: string) => void;
  url: string;
  onUrlChange: (url: string) => void;
  onAnalyze: () => void;
  analyzing: boolean;
  disabled?: boolean;
  /** 不知道先改哪一頁時，從網址列旁打開「找全站缺漏頁面」抽屜。 */
  onOpenInventory?: () => void;
}

export function PageAnalyzeForm({
  sites,
  sitesLoading,
  siteId,
  onSiteIdChange,
  url,
  onUrlChange,
  onAnalyze,
  analyzing,
  disabled = false,
  onOpenInventory,
}: PageAnalyzeFormProps) {
  const selected = sites.find((site) => site.id === siteId);
  const siteLabel = selected
    ? `${selected.websiteName}${selected.domainUrl ? ` · ${hostOf(selected.domainUrl)}` : ''}`
    : '';

  return (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto_auto]">
      <div className="relative min-w-0">
        <Building2
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-muted-foreground"
        />
        <Select
          value={siteId || undefined}
          onValueChange={onSiteIdChange}
          disabled={disabled || sitesLoading || sites.length === 0 || analyzing}
        >
          <SelectTrigger className="h-9 bg-white pl-9" aria-label="選擇站點" title={siteLabel || undefined}>
            <SelectValue placeholder={sitesLoading ? '載入站點…' : '選擇站點'} />
          </SelectTrigger>
          <SelectContent className="z-[120] max-h-[320px]">
            {sites.map((site) => (
              <SelectItem key={site.id} value={site.id}>
                {site.websiteName}
                {site.domainUrl ? ` · ${hostOf(site.domainUrl)}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="relative">
        <Link2
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !analyzing && !disabled) onAnalyze();
          }}
          placeholder={disabled ? 'ALT 助手已停用' : '貼上要檢查的網頁網址，例如 www.example.com/page'}
          className="h-9 bg-white pl-9"
          aria-label="網頁網址"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
        />
      </div>

      {onOpenInventory ? (
        <Button
          type="button"
          variant="outline"
          onClick={onOpenInventory}
          disabled={disabled}
          className="h-9 gap-1.5 bg-white px-3 text-[12px]"
          title="載入整站 sitemap，找出缺最多 ALT 的頁面"
        >
          <Compass size={14} />
          從全站找缺漏頁面
        </Button>
      ) : null}

      <Button
        type="button"
        onClick={onAnalyze}
        disabled={disabled || analyzing || !url.trim()}
        className="h-9 gap-2 bg-[#0D9488] px-4 text-white hover:bg-[#0b8076]"
      >
        {analyzing ? <Loader2 size={15} className="animate-spin" /> : <ScanSearch size={15} />}
        {disabled ? '已停用' : analyzing ? '掃描中…' : '掃描圖片'}
      </Button>
    </div>
  );
}
