import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Download,
  FileQuestion,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';

import {
  STORYBOARD_CAMERA_MOVES,
  STORYBOARD_INSTRUCTION_MAX_CODE_POINTS,
  STORYBOARD_SHOT_SIZES,
  aspectLabel,
  containsStoryboardJargon,
  moodLabel,
  narrativeLabel,
  validateStoryboardForHandoff,
  type StoryboardResult,
  type StoryboardShot,
} from '@/lib/storyboardPrompt';
import { VIDEO_SHOT_COUNT_MAX, countCodePoints } from '@/lib/videoPrompt';
import { isNonRetryableAiError } from '@/lib/videoPromptApi';
import { CopyButton } from '../shared/CopyButton';
import { downloadUtf8Text } from '../shared/downloadText';
import { ToolHeaderActions } from '../ToolHeaderActions';
import { RESULT_PRIMARY_BUTTON, RESULT_SECONDARY_BUTTON, ResultStateCard } from '../shared/ResultPageChrome';

const FIELD = 'h-8 rounded-md border border-input bg-white px-2 text-[12px]';
const TINY = 'inline-flex h-7 items-center gap-1 rounded-md border border-border bg-white px-2 text-[12px] font-medium text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40';

export function StoryboardResultPage({
  result,
  hydrating,
  generating,
  cancelled,
  error,
  saveError,
  rewritingShot,
  humanText,
  onRetry,
  onCancel,
  onTitle,
  onPatchShot,
  onMove,
  onInsert,
  onRemove,
  onRewrite,
  onCancelRewrite,
  onConfirm,
  onSaveRevision,
}: {
  result: StoryboardResult | null;
  hydrating: boolean;
  generating: boolean;
  cancelled: boolean;
  error: { code: string; message: string } | null;
  saveError: string | null;
  rewritingShot: number | null;
  humanText: string;
  onRetry: () => void;
  onCancel: () => void;
  onTitle: (title: string) => void;
  onPatchShot: (shotNumber: number, patch: Partial<Pick<StoryboardShot, 'durationSeconds' | 'sceneName' | 'shotSize' | 'cameraMove' | 'visualDescription'>>) => void;
  onMove: (shotNumber: number, direction: -1 | 1) => void;
  onInsert: (shotNumber: number) => void;
  onRemove: (shotNumber: number) => void;
  onRewrite: (shotNumber: number, instruction: string) => void;
  onCancelRewrite: () => void;
  onConfirm: () => void;
  onSaveRevision: () => void;
}) {
  const handoff = result ? validateStoryboardForHandoff(result) : null;
  const atCap = (result?.shots.length ?? 0) >= VIDEO_SHOT_COUNT_MAX;
  const canRetry = !error || !isNonRetryableAiError(error.code);

  return (
    <div className="space-y-4">
      <ToolHeaderActions>
        {result && handoff ? (
          <>
            <CopyButton text={humanText} label="複製分鏡表" disabled={!humanText} />
            <button
              type="button"
              onClick={() => downloadUtf8Text('腳本分鏡.txt', humanText)}
              className={RESULT_SECONDARY_BUTTON}
            >
              <Download size={12} />
              下載 .txt
            </button>
            <button type="button" onClick={onSaveRevision} className={RESULT_SECONDARY_BUTTON}>
              另存修改版
            </button>
            <button type="button" onClick={onRetry} disabled={generating} className={RESULT_SECONDARY_BUTTON}>
              <RefreshCw size={12} />
              整份重新生成
            </button>
            <button type="button" onClick={onConfirm} disabled={!handoff.ok || generating} className={RESULT_PRIMARY_BUTTON}>
              確認分鏡：複製並前往提示詞生成 →
            </button>
          </>
        ) : null}
      </ToolHeaderActions>

      {!result && generating ? (
        <ResultStateCard
          tone="loading"
          icon={<Loader2 size={22} className="animate-spin" />}
          title="正在編排分鏡"
          description="GrokBot 會先定角色與場景，再按目標片長拆成可拍攝的鏡頭。可以取消；取消不會寫入歷史。"
        >
          <button type="button" onClick={onCancel} className={RESULT_SECONDARY_BUTTON}>取消生成</button>
        </ResultStateCard>
      ) : null}

      {!result && !generating && error ? (
        <ResultStateCard tone="error" icon={<AlertTriangle size={22} />} title="這次沒有生成完成" description={error.message}>
          {canRetry ? (
            <button type="button" onClick={onRetry} className={RESULT_PRIMARY_BUTTON}>
              <RefreshCw size={13} />
              再試一次
            </button>
          ) : (
            <p className="text-[12px] leading-relaxed text-rose-800">
              這是帳務或 API key 問題，重試不會成功；請聯絡管理員更新 key 或充值後再試。
            </p>
          )}
        </ResultStateCard>
      ) : null}

      {!result && !generating && !error && cancelled ? (
        <ResultStateCard icon={<Ban size={22} />} title="已取消生成" description="這次沒有寫入歷史。你可以返回修改靈感，或直接再生成一次。">
          <button type="button" onClick={onRetry} className={RESULT_PRIMARY_BUTTON}>
            <RefreshCw size={13} />
            再生成
          </button>
        </ResultStateCard>
      ) : null}

      {!result && !generating && !error && !cancelled && hydrating ? (
        <ResultStateCard tone="loading" icon={<Loader2 size={22} className="animate-spin" />} title="正在載入分鏡" description="正在從這個分頁的暫存取回上一份分鏡。" />
      ) : null}

      {!result && !generating && !error && !cancelled && !hydrating ? (
        <ResultStateCard icon={<FileQuestion size={22} />} title="找不到這份分鏡" description="分鏡只保留在產生它的瀏覽器分頁。重新整理不會消失，但換了分頁或已超過保留數量就要重新生成，或從歷史紀錄開啟。" />
      ) : null}

      {result && handoff ? (
        <>
          {saveError ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
              未能存入歷史。當前分鏡仍可編輯、複製與前往下一步。
            </p>
          ) : null}

          <BudgetBar result={result} issue={handoff.ok ? null : handoff.issues[0]?.message ?? null} onTitle={onTitle} />

          <div className="space-y-3">
            {result.shots.map((shot, index) => (
              <ShotCard
                key={shot.clientId ?? `shot-${shot.shotNumber}`}
                shot={shot}
                index={index}
                total={result.shots.length}
                atCap={atCap}
                rewriting={rewritingShot === shot.shotNumber}
                locked={rewritingShot !== null}
                onPatch={(patch) => onPatchShot(shot.shotNumber, patch)}
                onMove={(direction) => onMove(shot.shotNumber, direction)}
                onInsert={() => onInsert(shot.shotNumber)}
                onRemove={() => onRemove(shot.shotNumber)}
                onRewrite={(instruction) => onRewrite(shot.shotNumber, instruction)}
                onCancelRewrite={onCancelRewrite}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button type="button" onClick={() => onInsert(result.shots[result.shots.length - 1]?.shotNumber ?? 1)} disabled={atCap || rewritingShot !== null} className={TINY}>
              <Plus size={13} />
              新增一個鏡頭
            </button>
            <div className="min-w-0 text-right">
              {!handoff.ok ? <p className="mb-2 text-[12px] text-rose-600">{handoff.issues[0]?.message}</p> : null}
              {atCap ? <p className="mb-2 text-[12px] text-muted-foreground">下一步最多接受 12 鏡。</p> : null}
              <button type="button" onClick={onConfirm} disabled={!handoff.ok || generating || rewritingShot !== null} className={RESULT_PRIMARY_BUTTON}>
                確認分鏡：複製並前往提示詞生成 →
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function BudgetBar({
  result,
  issue,
  onTitle,
}: {
  result: StoryboardResult;
  issue: string | null;
  onTitle: (title: string) => void;
}) {
  const sum = result.shots.reduce((total, shot) => total + shot.durationSeconds, 0);
  const target = result.input.durationSeconds;
  const aligned = sum === target;
  return (
    <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium text-muted-foreground">全片設定與時長</p>
          <label className="mt-2 block text-[12px] font-medium text-[#0d1a2d]">
            影片標題
            <input
              value={result.title}
              onChange={(event) => onTitle(event.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-input bg-[#fbfdff] px-3 text-[13px] font-medium"
            />
          </label>
        </div>
        <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800">
          {result.model || '尚未使用'}
        </span>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-[#0d1a2d]/80">
        <span className="mr-3">人物：{result.characters.length === 0 ? '無人物' : result.characters.map((item) => `${item.name}（${item.appearanceAndCostume}）`).join('、')}</span>
        <span>場景：{result.scenes.map((item) => item.name).join('、')}</span>
      </p>
      {result.logline ? <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{result.logline}</p> : null}
      <p className={`mt-2 text-[12px] leading-relaxed ${issue ? 'text-rose-600' : 'text-[#0d1a2d]/80'}`}>
        {issue ? (
          issue
        ) : (
          <>
            共 {result.shots.length} / 12 鏡
            {' ｜ '}
            {aligned ? `總片長 ${sum} 秒（與目標 ${target} 秒一致）` : `目前合計 ${sum} 秒（原目標 ${target} 秒），跳轉時將自動以 ${sum} 秒帶入下一步`}
            {' ｜ '}
            {aspectLabel(result.input.aspectRatio)}
            {' ｜ '}
            {narrativeLabel(result.input.narrativeType)}
            {' ｜ '}
            {moodLabel(result.input.moodPreset)}
          </>
        )}
      </p>
    </section>
  );
}

function ShotCard({
  shot,
  index,
  total,
  atCap,
  rewriting,
  locked,
  onPatch,
  onMove,
  onInsert,
  onRemove,
  onRewrite,
  onCancelRewrite,
}: {
  shot: StoryboardShot;
  index: number;
  total: number;
  atCap: boolean;
  rewriting: boolean;
  locked: boolean;
  onPatch: (patch: Partial<Pick<StoryboardShot, 'durationSeconds' | 'sceneName' | 'shotSize' | 'cameraMove' | 'visualDescription'>>) => void;
  onMove: (direction: -1 | 1) => void;
  onInsert: () => void;
  onRemove: () => void;
  onRewrite: (instruction: string) => void;
  onCancelRewrite: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const instructionCount = countCodePoints(instruction);
  const instructionOver = instructionCount > STORYBOARD_INSTRUCTION_MAX_CODE_POINTS;
  const jargon = containsStoryboardJargon(instruction);

  return (
    <article className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <header className="flex flex-wrap items-center gap-2 border-b border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0d1a2d] text-[12px] font-bold tabular-nums text-white">
          {String(index + 1).padStart(2, '0')}
        </span>
        <label className="text-[12px] font-medium text-[#0d1a2d]">
          景別
          <select value={shot.shotSize} onChange={(event) => onPatch({ shotSize: event.target.value as StoryboardShot['shotSize'] })} className={`${FIELD} ml-1`} disabled={rewriting}>
            {STORYBOARD_SHOT_SIZES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-medium text-[#0d1a2d]">
          運鏡
          <select value={shot.cameraMove} onChange={(event) => onPatch({ cameraMove: event.target.value as StoryboardShot['cameraMove'] })} className={`${FIELD} ml-1`} disabled={rewriting}>
            {STORYBOARD_CAMERA_MOVES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-medium text-[#0d1a2d]">
          時長
          <input
            type="number"
            min={2}
            max={15}
            step={1}
            value={shot.durationSeconds}
            disabled={rewriting}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (!Number.isInteger(next)) return;
              onPatch({ durationSeconds: next });
            }}
            className={`${FIELD} ml-1 w-16 tabular-nums`}
          />
          <span className="ml-1 text-muted-foreground">秒</span>
        </label>
        <label className="min-w-[10rem] flex-1 text-[12px] font-medium text-[#0d1a2d]">
          場景
          <input
            value={shot.sceneName}
            disabled={rewriting}
            onChange={(event) => onPatch({ sceneName: event.target.value })}
            className={`${FIELD} ml-1 w-[min(100%,14rem)]`}
          />
        </label>
      </header>
      <div className="space-y-2 px-4 py-3">
        <label className="block text-[12px] font-medium text-[#0d1a2d]">
          畫面與動作描述
          <textarea
            value={shot.visualDescription}
            disabled={rewriting}
            onChange={(event) => onPatch({ visualDescription: event.target.value })}
            className="mt-1 min-h-[88px] w-full resize-y rounded-md border border-input bg-[#fbfdff] px-3 py-2 text-[13px] leading-relaxed"
          />
        </label>
        {rewriting ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-[12px] text-teal-900">
            <span className="inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" />正在重寫這一鏡，其他鏡頭仍可瀏覽。</span>
            <button type="button" onClick={onCancelRewrite} className={TINY}>取消</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => onMove(-1)} disabled={index === 0 || locked} className={TINY}><ArrowUp size={12} />上移</button>
              <button type="button" onClick={() => onMove(1)} disabled={index === total - 1 || locked} className={TINY}><ArrowDown size={12} />下移</button>
              <button type="button" onClick={onInsert} disabled={atCap || locked} className={TINY}><Plus size={12} />後方加一鏡</button>
              <button type="button" onClick={onRemove} disabled={total <= 1 || locked} className={TINY}><Trash2 size={12} />刪除</button>
            </div>
            <button type="button" onClick={() => setOpen((value) => !value)} disabled={locked} className={TINY}>
              <Sparkles size={12} />
              GrokBot 重寫此鏡
            </button>
          </div>
        )}
        {open && !rewriting ? (
          <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-[#fbfdff] p-3">
            <label className="block text-[12px] font-medium text-[#0d1a2d]">
              輸入微調方向（選填）
              <input
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="例如：改為特寫推門的手與門縫暖光"
                className="mt-1 h-9 w-full rounded-md border border-input bg-white px-3 text-[13px]"
              />
            </label>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className={`text-[11px] ${instructionOver || jargon ? 'text-rose-600' : 'text-muted-foreground'}`}>
                {instructionOver
                  ? `微調方向超過 120 字（${instructionCount} / 120），請縮短。系統不會截斷。`
                  : jargon
                    ? '請用中文描述，不要使用英文行話。'
                    : `${instructionCount} / 120。留空代表保持這一鏡的位置，換一種更有張力的拍法。`}
              </p>
              <button
                type="button"
                disabled={instructionOver || jargon || locked}
                onClick={() => onRewrite(instruction.trim())}
                className={RESULT_PRIMARY_BUTTON}
              >
                確定重寫
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}
