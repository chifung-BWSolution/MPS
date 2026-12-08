import { moodLabel, narrativeLabel } from './storyboardPrompt.ts';

export const FILM_PROMPT_HISTORY_NOTICE = '生成後自動存入歷史；字數超標只提示，不會自動裁剪。';

export function promptHistoryTitle(primary: string, fallback: string): string {
  const line = primary
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0) || '';
  const chars = Array.from(line);
  if (chars.length === 0) return fallback;
  if (chars.length <= 40) return chars.join('');
  return `${chars.slice(0, 40).join('')}…`;
}

export function videoHistoryTitle(title: string, script: string): string {
  const named = title.trim();
  return promptHistoryTitle(named || script, '未命名分鏡');
}

export function videoHistoryDetail(input: {
  durationSeconds: number;
  aspectRatio: string;
  visualStyle: string;
}): string {
  const style = input.visualStyle.trim();
  return `${input.durationSeconds} 秒 · ${input.aspectRatio}${style ? ` · ${style}` : ''}`;
}

export function storyboardHistoryTitle(title: string, brief: string): string {
  const named = title.trim();
  return promptHistoryTitle(named || brief, '未命名腳本分鏡');
}

export function storyboardHistoryDetail(input: {
  durationSeconds: number;
  aspectRatio: string;
  narrativeType: string;
  moodPreset: string;
}): string {
  return `${input.durationSeconds} 秒 · ${input.aspectRatio} · ${narrativeLabel(input.narrativeType)} · ${moodLabel(input.moodPreset)}`;
}

export function voHistoryTitle(source: string): string {
  return promptHistoryTitle(source, '未命名旁白');
}

export function voHistoryDetail(style: string, label?: string | null): string {
  if (label) return label;
  const text = style.trim();
  if (!text) return '風格不指定';
  const chars = Array.from(text);
  return chars.length <= 24 ? chars.join('') : `${chars.slice(0, 24).join('')}…`;
}
