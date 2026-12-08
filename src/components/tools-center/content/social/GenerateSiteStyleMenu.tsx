/**
 * 產稿按鈕本身不能直接生成。滑過才展開主站風格，點哪一個站就用那個站的風格寫稿。
 *
 * 選單包含 Beauty100、學生暗瘡，以及任何已設定主站固定標籤、尚未封存的站。
 */

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { SingleLineValue } from '@/components/ui/single-line-value';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useContentSites } from '@/hooks/useContentSites';
import {
  isGeneratablePrimarySite,
  isPrimaryContentSite,
  primarySiteIdentity,
  primarySiteLabel,
} from '@/lib/contentPrimarySites';
import { cn } from '@/lib/utils';

export interface GenerationSiteChoice {
  id: string;
  label: string;
  /** 主站固定標籤（V2 選單顯示用；舊呼叫端可不理） */
  primaryTag?: string;
}

export function usePrimaryGenerationSites(): GenerationSiteChoice[] {
  const { sites } = useContentSites();
  return useMemo(() => {
    const choices: GenerationSiteChoice[] = [];
    const seen = new Set<string>();
    for (const site of sites) {
      const id = site.website_profile_id;
      if (!id || seen.has(id)) continue;
      if ((site.status ?? 'active') === 'archived') continue;
      const identity = primarySiteIdentity(site);
      const peer = isPrimaryContentSite(identity);
      if (!peer && !isGeneratablePrimarySite(site)) continue;
      seen.add(id);
      const known = primarySiteLabel(identity);
      const label = peer
        ? known
        : (site.profile?.website_name ?? '').trim() || known;
      choices.push({
        id,
        label,
        primaryTag: (site.primary_tag ?? '').trim() || undefined,
      });
    }
    return choices;
  }, [sites]);
}

interface GenerateSiteStyleMenuProps {
  label: string;
  sites: GenerationSiteChoice[];
  onSelect: (siteId: string) => void;
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
  size?: ButtonProps['size'];
  variant?: ButtonProps['variant'];
  className?: string;
}

export function GenerateSiteStyleMenu({
  label,
  sites,
  onSelect,
  disabled,
  busy,
  icon,
  size = 'sm',
  variant = 'default',
  className,
}: GenerateSiteStyleMenuProps) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const locked = Boolean(disabled || busy);

  const clearClose = () => {
    if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };

  const show = () => {
    if (locked) return;
    clearClose();
    setOpen(true);
  };

  const hide = () => {
    clearClose();
    closeTimer.current = window.setTimeout(() => setOpen(false), 160);
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size={size}
          variant={variant}
          disabled={locked}
          aria-haspopup="menu"
          aria-expanded={open}
          title="滑過後選擇要生成的主站風格"
          className={cn('gap-1.5', className)}
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onMouseEnter={show}
          onMouseLeave={hide}
        >
          {busy ? <Loader2 className="animate-spin" /> : icon}
          {label}
          <ChevronDown className="opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="z-[120] min-w-[188px] pointer-events-auto"
        onMouseEnter={show}
        onMouseLeave={hide}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {sites.length === 0 ? (
          <p className="px-2 py-1.5 text-[12px] text-muted-foreground">
            尚未有可生成的主站（需在官網站點設定主站固定標籤）
          </p>
        ) : (
          sites.map((site) => (
            <DropdownMenuItem
              key={site.id}
              className="gap-1.5 text-[12.5px] font-semibold"
              onSelect={() => onSelect(site.id)}
            >
              <SingleLineValue title={site.label}>{site.label}</SingleLineValue>
              {site.primaryTag ? (
                <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-teal-700">
                  🔒 {site.primaryTag}
                </span>
              ) : null}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
