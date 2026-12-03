/**
 * 審核工作室「內容重新生成」確認 Dialog（社媒／網站內容兩個工作室共用）
 *
 * 互動沿用圖片重生：
 *   點按鈕 → 這個 Dialog（可選方向）→ 確認後由父層呼叫 content-social:regenerate_content。
 * 父層負責 API、toast 與成功後關窗；失敗時父層保持開啟，這裡只負責把方向帶回去。
 */

import { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';

const DIRECTION_LIMIT = 200;

const PRESET_DIRECTIONS = [
  '換一個更實用的切入角度',
  '加入更具體的例子與數據',
  '開場更直接，適合社群閱讀',
];

export interface RegenerateContentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 生成中：鎖住關窗與確認，避免重複送出 */
  busy: boolean;
  /** 會一併重寫的平台（空陣列＝這批尚未綁定平台帳號） */
  platforms?: string[];
  /** 這次是否連站內文章一起重寫（文章工作室 true） */
  includesSiteArticle?: boolean;
  /** 由父層負責 API／toast／關窗；失敗時父層保持 Dialog 開啟 */
  onConfirm: (direction: string) => void | Promise<void>;
}

export function RegenerateContentDialog({
  open,
  onOpenChange,
  busy,
  platforms = [],
  includesSiteArticle = false,
  onConfirm,
}: RegenerateContentDialogProps) {
  const [direction, setDirection] = useState('');

  // 關閉時清掉方向，下一次開啟從空白開始（不沿用上一輪的指示）。
  useEffect(() => {
    if (!open) setDirection('');
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    // 生成中不允許關窗；避免使用者以為取消成功，但請求其實還在跑。
    if (busy && !next) return;
    onOpenChange(next);
  };

  const platformLabels = platforms.map((platform) => socialPlatformLabel(platform));
  const scope = includesSiteArticle ? '站內文章與對應的社媒長文' : '這篇社媒長文';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-[16px]">內容重新生成？</DialogTitle>
          <DialogDescription className="text-[12.5px] leading-relaxed">
            會用同一個熱點重寫{scope}，並一併重寫各平台導流文案。已發佈的帳號不會被改動；
            生成需時約 30–120 秒，完成前請保持此視窗開啟。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/70 px-2.5 py-2">
            <p className="text-[11.5px] font-semibold text-[#0d1a2d]">
              {platformLabels.length > 0
                ? '一併重寫的平台'
                : includesSiteArticle
                  ? '社媒與平台導流'
                  : '平台導流'}
            </p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">
              {platformLabels.length > 0
                ? `${platformLabels.join('、')}（同平台多帳號共用一份）`
                : includesSiteArticle
                  ? '會一併重寫這篇文章對應的社媒長文與各平台導流；已發佈的帳號不會被改動。'
                  : '這批尚未綁定平台帳號，只會重寫長文。'}
            </p>
            {includesSiteArticle && (
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                若對應社媒稿已發佈，只會重寫站內文章，平台文案保持不變；重生後仍要通過 SEO 硬檢查才能批准。
              </p>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="regenerate-content-direction"
                className="text-[11.5px] font-semibold text-slate-600"
              >
                重新生成方向（可選）
              </label>
              <span className="text-[10.5px] tabular-nums text-muted-foreground">
                {direction.length} / {DIRECTION_LIMIT}
              </span>
            </div>
            <Textarea
              id="regenerate-content-direction"
              value={direction}
              onChange={(event) => setDirection(event.target.value.slice(0, DIRECTION_LIMIT))}
              placeholder="例如：換一個更實用的角度、加入具體例子、開場更直接"
              className="min-h-[92px] text-[12.5px] leading-relaxed"
              disabled={busy}
              maxLength={DIRECTION_LIMIT}
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {PRESET_DIRECTIONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={busy}
                  onClick={() => setDirection(preset.slice(0, DIRECTION_LIMIT))}
                  className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-600 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={busy}>
            關閉
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm(direction.trim())}
            className="gap-1.5"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            {busy ? '生成中…' : '重新生成'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
