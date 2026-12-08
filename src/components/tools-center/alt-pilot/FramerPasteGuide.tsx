import { ChevronDown, ExternalLink, Info } from 'lucide-react';

/**
 * Framer 手動貼上指引。
 *
 * v2 起 Framer 已有官方寫入路徑（Plugin API backgroundImage.cloneWithAttributes
 * + 每頁一次 Publish），所以這份指引只在「映射不明、不支援、或使用者選擇手動」
 * 時作為後備，不再宣稱 Framer 沒有可用寫入方式。
 */
export function FramerPasteGuide() {
  return (
    <details className="group rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#f8fafc] text-muted-foreground">
            <Info size={15} />
          </span>
          <div>
            <p className="text-[13px] font-semibold text-[#0d1a2d]">手動貼上指引（後備）</p>
            <p className="text-[11px] text-muted-foreground">
              Framer 會透過 Plugin API 自動寫入；只有映射不明、平台不支援或你想手動處理時，才用這份對照表。
            </p>
          </div>
        </div>
        <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>

      <ol className="mt-4 space-y-2 border-t border-border pt-4 text-[12px] leading-relaxed text-muted-foreground">
        <li>
          <span className="font-medium text-[#0d1a2d]">1. 先看同步面板的映射狀態</span>
          ：只有「可同步」的項目會自動寫入；「映射不明／不支援」的項目會列原因，不會亂猜節點。
        </li>
        <li>
          <span className="font-medium text-[#0d1a2d]">2. 需要手動時，匯出 CSV 或按「複製全部」</span>
          ，檔案包含檔名、位置、圖片實例、現有 ALT 與建議 ALT。
        </li>
        <li>
          <span className="font-medium text-[#0d1a2d]">3. 在 Framer 開啟對應頁面</span>
          ，用檔名、圖片 URL 或 DOM 路徑找到圖層；位置欄（頁首／主文／頁尾）可協助定位。
        </li>
        <li>
          <span className="font-medium text-[#0d1a2d]">4. 貼上 ALT 並 Publish</span>
          ；若是裝飾圖，將 ALT 留空（alt=""）。
        </li>
        <li>
          <span className="font-medium text-[#0d1a2d]">5. 回 ALT Pilot 按「重新分析」</span>
          ，再按「驗證填寫生效」比對線上 alt 是否已更新。
        </li>
        <li>
          <span className="font-medium text-[#0d1a2d]">6. 若驗證仍是舊值</span>
          ，檢查是否貼到 asset 而非頁面圖層，或該圖是否由 CMS 覆寫。
        </li>
      </ol>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <a
          href="https://www.framer.com/help/articles/accessibility/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[#0D9488] hover:underline"
        >
          Framer 無障礙說明
          <ExternalLink size={11} />
        </a>
      </div>
    </details>
  );
}
