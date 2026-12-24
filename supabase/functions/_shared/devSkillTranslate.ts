/** Translate skill files into Traditional Chinese. Shared by import and weekly sync. */

import { callGeminiText, callGrokText, ContentLlmError } from "./contentLlm.ts";
import { LATEST_GEMINI_MODEL, LATEST_GROK_MODEL } from "../../../src/lib/llmProviderOrder.ts";
import {
  buildTranslateUserPrompt,
  keepOriginalSkillFile,
  parseTranslatedFile,
  splitSkillText,
  TRANSLATE_SYSTEM_PROMPT,
} from "../../../src/lib/devSkills/translatePrompt.ts";

const GROK_TRANSLATE_TIMEOUT_MS = 55_000;
const GEMINI_TRANSLATE_TIMEOUT_MS = 70_000;
export const TRANSLATE_CONCURRENCY = 4;
/** Grok 4.7 譯 skill 檔會逾時，先走 Gemini，失敗再試 Grok。 */
export const TRANSLATE_LLM_ORDER = ["gemini", "grok"] as const;

async function translateChunk(
  path: string,
  contents: string,
  usageFeature: string,
): Promise<string> {
  const prompt = buildTranslateUserPrompt(path, contents);
  const maxOutputTokens = Math.min(32_768, Math.max(4_096, contents.length * 2));
  const errors: string[] = [];
  for (const provider of TRANSLATE_LLM_ORDER) {
    try {
      const result = provider === "grok"
        ? await callGrokText({
          prompt,
          systemPrompt: TRANSLATE_SYSTEM_PROMPT,
          model: LATEST_GROK_MODEL,
          timeoutMs: GROK_TRANSLATE_TIMEOUT_MS,
          temperature: 0.1,
          maxOutputTokens,
          usageFeature,
          usageOperation: "translate",
          rejectTruncation: true,
        })
        : await callGeminiText({
          prompt,
          systemPrompt: TRANSLATE_SYSTEM_PROMPT,
          model: LATEST_GEMINI_MODEL,
          timeoutMs: GEMINI_TRANSLATE_TIMEOUT_MS,
          temperature: 0.1,
          maxOutputTokens,
          usageFeature,
          usageOperation: "translate",
          rejectTruncation: true,
          json: false,
          thinkingBudget: 0,
        });
      const parsed = parseTranslatedFile(result.rawText, path);
      if (parsed) return parsed;
      errors.push(`${provider} 譯文格式不正確`);
    } catch (error) {
      const message = error instanceof ContentLlmError ? error.message : error instanceof Error ? error.message : String(error);
      errors.push(`${provider}: ${message}`);
    }
  }
  throw new Error(`${path}：${errors.join("；")}`.slice(0, 400));
}

async function translateOne(
  path: string,
  contents: string,
  usageFeature: string,
): Promise<string> {
  if (keepOriginalSkillFile(path)) return contents;
  const parts = splitSkillText(contents);
  if (parts.length === 1) return translateChunk(path, parts[0], usageFeature);
  const translated: string[] = new Array(parts.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < parts.length) {
      const index = cursor;
      cursor += 1;
      translated[index] = await translateChunk(`${path}#${index + 1}`, parts[index], usageFeature);
    }
  }
  await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, parts.length) }, () => worker()));
  return translated.join("");
}

export async function translateSkillFiles(
  files: Record<string, string>,
  usageFeature: string,
): Promise<Record<string, string>> {
  const entries = Object.entries(files);
  const translated: Record<string, string> = {};
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < entries.length) {
      const index = cursor;
      cursor += 1;
      const [path, contents] = entries[index];
      translated[path] = await translateOne(path, contents, usageFeature);
    }
  }
  await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, entries.length) }, () => worker()));
  return translated;
}
