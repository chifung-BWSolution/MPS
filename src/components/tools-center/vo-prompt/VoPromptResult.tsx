import { AlertTriangle, Download } from 'lucide-react';

import { VO_PLATFORM_DISCLAIMER, type VoPromptResult as VoPromptResultData } from '@/lib/voPrompt';
import { CopyButton } from '../shared/CopyButton';
import { downloadUtf8Text } from '../shared/downloadText';

export function VoPromptResult({
  result,
  stale,
}: {
  result: VoPromptResultData;
  stale: boolean;
}) {
  return (
    <div className="space-y-4">
      {stale && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
          結果對應上一版輸入。複製與下載仍使用那一版，不會混入目前未生成的內容。
        </div>
      )}

      <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-bold">原文保留檢查</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-teal-800">{result.verbatim.message}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={result.exportText} label="全部複製" />
            <button
              type="button"
              onClick={() => downloadUtf8Text('聲演提示詞生成.txt', result.exportText)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-white px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
            >
              <Download size={12} />
              下載
            </button>
          </div>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{VO_PLATFORM_DISCLAIMER}</p>
        {result.model && <p className="mt-1 text-[12px] text-muted-foreground">模型：{result.model}</p>}
      </section>

      {result.warnings.length > 0 && (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-[14px] font-bold text-amber-950">警告</h2>
          <ul className="mt-2 space-y-1.5">
            {result.warnings.map((warning) => (
              <li key={`${warning.code}-${warning.message}`} className="flex items-start gap-2 text-[12px] leading-relaxed text-amber-900">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>{warning.message}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-bold">完整標註稿</h2>
          <CopyButton text={result.annotatedText} label="複製標註稿" />
        </div>
        <pre className="mt-3 whitespace-pre-wrap break-words rounded-md bg-[#f7fafc] p-3 text-[13px] leading-relaxed">{result.annotatedText}</pre>
      </section>

      <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
        <h2 className="text-[16px] font-bold">處理說明</h2>
        <p className="mt-2 text-[13px] leading-relaxed">{result.notesZh || '模型沒有提供繁體中文處理說明。'}</p>
      </section>

      {result.segments.map((segment) => (
        <section key={segment.id} className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[14px] font-bold">
              {segment.id}
              {segment.missing ? ' · 未標註' : ''}
            </h3>
            <CopyButton text={segment.annotatedText} label="複製此段" />
          </div>
          <pre className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed">{segment.annotatedText}</pre>
          <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{segment.noteZh || '沒有這段的說明。'}</p>
        </section>
      ))}
    </div>
  );
}
