import { ClipboardCheck, Link2, ScanSearch, Sparkles } from 'lucide-react';

const STEPS = [
  {
    icon: Link2,
    title: '選擇網站，貼上網頁網址',
    body: '可以用完整網址，也可以只貼頁面路徑；例如 /blog/office-design。',
  },
  {
    icon: Sparkles,
    title: '掃描圖片，生成 ALT',
    body: '系統會看圖片內容與本頁文字，逐張寫出建議 ALT；每次最多處理 6 張，可以分批做。',
  },
  {
    icon: ClipboardCheck,
    title: '逐張確認，一次更新至網站',
    body: '確認採用的圖片，最後按畫面底部的「更新至網站」，完成後會顯示結果。',
  },
];

export function AltEmptyState() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
      <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-6 shadow-card">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#f0fdfa] text-[#0D9488]">
            <ScanSearch size={18} />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-[#0d1a2d]">三個步驟完成 ALT</h2>
            <p className="text-[12px] text-muted-foreground">
              選一個網站、貼上網頁網址，先看掃描結果再決定要處理哪幾張圖片。
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-[#f0fdfa] text-[11px] font-semibold text-[#0D9488]">
                  {index + 1}
                </span>
                <div>
                  <p className="flex items-center gap-1.5 text-[13px] font-medium text-[#0d1a2d]">
                    <Icon size={13} className="text-[#0D9488]" />
                    {step.title}
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{step.body}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-6 shadow-card">
        <h3 className="text-[13px] font-semibold text-[#0d1a2d]">好的 ALT 會做到</h3>
        <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-muted-foreground">
          <li>· 描述畫面看得到的東西：物件、動作、顏色、位置</li>
          <li>· 自然帶出本頁主題字詞，而不是硬塞關鍵字</li>
          <li>· 不與同頁其他圖片的 ALT 重複</li>
          <li>· 長度落在 20 至 60 字之間（上限 125 字）</li>
          <li>· 純排版裝飾圖留空，不硬寫 ALT</li>
        </ul>
      </div>
    </div>
  );
}
