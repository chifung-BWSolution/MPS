import { CloudUpload, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface AltPublishFooterProps {
  confirmedCount: number;
  publishing: boolean;
  publishDisabledReason?: string;
  onPublish: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onCopyAll: () => void;
  onMarkExported: () => void;
  exportDisabled: boolean;
  canMarkExported: boolean;
}

/**
 * 第 3 步：固定於畫面底部的單一發佈入口。
 * 匯出、複製等次要功能收進「更多」選單，避免主畫面再長出一排技術按鈕。
 */
export function AltPublishFooter({
  confirmedCount,
  publishing,
  publishDisabledReason,
  onPublish,
  onExportCsv,
  onExportJson,
  onCopyAll,
  onMarkExported,
  exportDisabled,
  canMarkExported,
}: AltPublishFooterProps) {
  return (
    <div className="sticky bottom-0 z-30 -mx-6 border-t border-[rgba(13,26,45,0.08)] bg-white/95 px-6 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[#0d1a2d]">
          已確認 <span className="font-semibold">{confirmedCount}</span> 張圖片
          {confirmedCount === 0 ? (
            <span className="ml-1 text-muted-foreground">
              （確認採用後就可以更新至網站）
            </span>
          ) : null}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 bg-white px-2.5 text-[12px]"
              >
                <MoreHorizontal size={13} />
                更多
                <span aria-hidden>⋯</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[200px]">
              <DropdownMenuItem onSelect={onExportCsv} disabled={exportDisabled}>
                下載備份清單（圖片說明）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onExportJson} disabled={exportDisabled}>
                下載備份清單（完整資料）
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCopyAll} disabled={exportDisabled}>
                複製全部
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onMarkExported} disabled={!canMarkExported || exportDisabled}>
                標記已匯出
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            size="sm"
            className="h-9 min-w-[150px] gap-1.5 bg-[#0D9488] px-4 text-[13px] text-white hover:bg-[#0b8076]"
            onClick={onPublish}
            disabled={confirmedCount === 0 || publishing}
            title={publishDisabledReason || '自動更新已確認的圖片說明至網站'}
          >
            <CloudUpload size={14} />
            {publishing ? '更新中…' : `更新至網站（${confirmedCount}）`}
          </Button>
        </div>
      </div>
    </div>
  );
}
