/**
 * 腳本分鏡 → 分鏡提示詞 的單次交接。
 * 只活在目前分頁的 sessionStorage，讀取後即清除。
 */

import type { VideoPromptDraft } from "./videoPrompt.ts";
import {
  StoryboardError,
  validateStoryboardForHandoff,
  type StoryboardResult,
} from "./storyboardPrompt.ts";

export const STORYBOARD_HANDOFF_STORAGE_KEY = "mps.filmPrompt.videoHandoff.v1";

export interface StoryboardToVideoHandoff {
  version: 1;
  handoffId: string;
  createdAt: string;
  sourceTitle: string;
  shotCount: number;
  /** 確認當下剪貼簿是否成功。失敗時下一步不再顯示「已複製」。 */
  copied: boolean;
  draft: VideoPromptDraft;
}

/** 給嚴格模式重掛載時補讀一次；正式離開頁面後會清掉。 */
let retainedHandoff: StoryboardToVideoHandoff | null = null;

export function buildStoryboardHandoffPayload(
  result: StoryboardResult,
  now: () => string = () => new Date().toISOString(),
): StoryboardToVideoHandoff {
  const checked = validateStoryboardForHandoff(result);
  if (!checked.ok || !checked.draft) {
    throw new StoryboardError("invalid_input", checked.issues[0]?.message || "分鏡尚未能交給下一步。");
  }
  return {
    version: 1,
    handoffId: createHandoffId(),
    createdAt: now(),
    sourceTitle: result.title.trim() || "未命名腳本分鏡",
    shotCount: result.shots.length,
    copied: false,
    draft: checked.draft,
  };
}

export function writeStoryboardHandoff(payload: StoryboardToVideoHandoff, storage?: Storage): void {
  const target = resolveStorage(storage);
  if (!target) return;
  target.setItem(STORYBOARD_HANDOFF_STORAGE_KEY, JSON.stringify(payload));
}

export function peekStoryboardHandoff(storage?: Storage): StoryboardToVideoHandoff | null {
  const target = resolveStorage(storage);
  if (!target) return null;
  const raw = target.getItem(STORYBOARD_HANDOFF_STORAGE_KEY);
  const payload = parseHandoff(raw);
  if (!payload && raw) target.removeItem(STORYBOARD_HANDOFF_STORAGE_KEY);
  return payload;
}

export function consumeStoryboardHandoff(storage?: Storage): StoryboardToVideoHandoff | null {
  const target = resolveStorage(storage);
  if (!target) return null;
  const raw = target.getItem(STORYBOARD_HANDOFF_STORAGE_KEY);
  target.removeItem(STORYBOARD_HANDOFF_STORAGE_KEY);
  const payload = parseHandoff(raw);
  if (payload && storage === undefined) retainedHandoff = payload;
  return payload;
}

export function peekRetainedStoryboardHandoff(): StoryboardToVideoHandoff | null {
  return retainedHandoff;
}

export function releaseRetainedStoryboardHandoff(): void {
  retainedHandoff = null;
}

function parseHandoff(raw: string | null): StoryboardToVideoHandoff | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const draft = record.draft;
    if (record.version !== 1) return null;
    if (typeof record.handoffId !== "string" || !record.handoffId.trim()) return null;
    if (typeof record.createdAt !== "string") return null;
    if (typeof record.sourceTitle !== "string") return null;
    if (typeof record.shotCount !== "number" || !Number.isInteger(record.shotCount)) return null;
    if (!draft || typeof draft !== "object" || Array.isArray(draft)) return null;
    const draftRecord = draft as Record<string, unknown>;
    if (typeof draftRecord.script !== "string" || typeof draftRecord.visualStyle !== "string") return null;
    if (typeof draftRecord.durationSeconds !== "number" || typeof draftRecord.aspectRatio !== "string") return null;
    return {
      version: 1,
      handoffId: record.handoffId,
      createdAt: record.createdAt,
      sourceTitle: record.sourceTitle,
      shotCount: record.shotCount,
      copied: record.copied !== false,
      draft: {
        script: draftRecord.script,
        title: typeof draftRecord.title === "string" ? draftRecord.title : "",
        durationSeconds: draftRecord.durationSeconds,
        shotCount: typeof draftRecord.shotCount === "number" ? draftRecord.shotCount : record.shotCount,
        aspectRatio: draftRecord.aspectRatio,
        visualStyle: draftRecord.visualStyle,
        lockedRequirements: typeof draftRecord.lockedRequirements === "string" ? draftRecord.lockedRequirements : "",
      },
    };
  } catch {
    return null;
  }
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    if (typeof sessionStorage !== "undefined") return sessionStorage;
  } catch {
    return null;
  }
  return null;
}

function createHandoffId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}
