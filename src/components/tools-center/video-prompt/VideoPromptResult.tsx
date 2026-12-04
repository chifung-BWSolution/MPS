import { useState } from 'react';
import { AlertTriangle, Download } from 'lucide-react';

import {
  VIDEO_MANUAL_REVIEW_NOTE,
  VIDEO_OUTPUT_DISCLAIMER,
  characterAnchor,
  propAnchor,
  sceneAnchor,
  styleAnchor,
  type VideoPromptResult as VideoPromptResultData,
} from '@/lib/videoPrompt';
import { cn } from '@/lib/utils';
import { CopyButton } from '../shared/CopyButton';
import { downloadUtf8Text } from '../shared/downloadText';

export function VideoPromptResult({
  result,
  stale,
}: {
  result: VideoPromptResultData;
  stale: boolean;
}) {
  const [modes, setModes] = useState<Record<number, 'full' | 'concise'>>({});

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
            <h2 className="text-[16px] font-bold">全片摘要</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {result.input.durationSeconds} 秒 · {result.input.aspectRatio} · {result.shots.length} 鏡
              {result.model ? ` · ${result.model}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={result.exportText} label="全部複製" />
            <button
              type="button"
              onClick={() => downloadUtf8Text('分鏡提示詞生成.txt', result.exportText)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-white px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
            >
              <Download size={12} />
              下載
            </button>
          </div>
        </div>
        <p className="mt-3 text-[14px] leading-relaxed">{result.summaryZh}</p>
        <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{VIDEO_OUTPUT_DISCLAIMER}</p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{VIDEO_MANUAL_REVIEW_NOTE}</p>
      </section>

      <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
        <h2 className="text-[16px] font-bold">品質檢查</h2>
        <ul className="mt-3 space-y-2">
          {result.checks.map((check) => (
            <li
              key={`${check.code}-${check.message}`}
              className={cn(
                'flex items-start gap-2 text-[12px] leading-relaxed',
                check.level === 'warn' ? 'text-amber-800' : 'text-teal-800',
              )}
            >
              {check.level === 'warn' && <AlertTriangle size={13} className="mt-0.5 shrink-0" />}
              <span>{check.message}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
        <h2 className="text-[16px] font-bold">連貫設定</h2>
        <div className="mt-3 space-y-2 text-[12px] leading-relaxed text-[#0d1a2d]/80">
          <p>{styleAnchor(result.bible.style)}</p>
          {result.bible.characters.map((character) => (
            <p key={character.id}>{characterAnchor(character)}</p>
          ))}
          {result.bible.scenes.map((scene) => (
            <p key={scene.id}>{sceneAnchor(scene)}</p>
          ))}
          {result.bible.props.map((prop) => (
            <p key={prop.id}>{propAnchor(prop)}</p>
          ))}
        </div>
      </section>

      {result.shots.map((shot) => {
        const mode = modes[shot.shotNumber] ?? 'full';
        const prompt = mode === 'full' ? shot.fullPrompt : shot.concisePrompt;
        return (
          <section key={shot.shotNumber} className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold">鏡頭 {shot.shotNumber}</h3>
                <p className="mt-1 text-[13px] leading-relaxed">{shot.summaryZh}</p>
                <p className="mt-1 text-[12px] text-muted-foreground">{shot.durationSeconds} 秒</p>
              </div>
              <CopyButton text={prompt} label="複製此鏡" />
            </div>
            <p className="mt-3 text-[12px] font-medium text-muted-foreground">對應原文</p>
            <pre className="mt-1 whitespace-pre-wrap break-words rounded-md bg-[#f7fafc] p-3 text-[12px] leading-relaxed">{shot.sourceText}</pre>
            <div className="mt-3 flex gap-1">
              {(['full', 'concise'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={mode === item}
                  onClick={() => setModes((previous) => ({ ...previous, [shot.shotNumber]: item }))}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[12px] font-medium',
                    mode === item
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-border bg-white text-muted-foreground hover:border-teal-200 hover:text-teal-700',
                  )}
                >
                  {item === 'full' ? '完整英文' : '精簡英文'}
                </button>
              ))}
            </div>
            <pre className="mt-3 whitespace-pre-wrap break-words rounded-md border border-border bg-white p-3 text-[12px] leading-relaxed">{prompt}</pre>
            {shot.visualAssumptions.length > 0 && (
              <p className="mt-3 text-[12px] leading-relaxed text-amber-800">
                視覺假設：{shot.visualAssumptions.join('；')}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
