import type { CopyPlatform, CopyVariant } from '@/lib/crosspost';

export interface CrosspostGenerationState {
  /** 本次生成／載入的本地識別碼，同時是結果頁網址的 runId */
  token: string;
  variants: CopyVariant[];
  provider: 'grok' | 'gemini' | null;
  model: string | null;
  latencyMs: number | null;
  missingPlatforms: CopyPlatform[];
  savedId: string | null;
  savedAt: string | null;
  saveError: string | null;
  /** 生成完成的時間；歷史紀錄用 savedAt 顯示 */
  generatedAt: string;
}
