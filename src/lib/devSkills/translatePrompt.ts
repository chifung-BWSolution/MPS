/** Prompt and validation for translating one skill pack into Traditional Chinese. */

export const TRANSLATE_SYSTEM_PROMPT = [
  '你是翻譯員，把 Agent Skill 檔案譯成繁體中文（香港用詞）。',
  '只輸出譯文全文，不要 JSON，不要 markdown 圍欄，不要解釋。',
  '保留 YAML 鍵、name、指令、程式碼區塊、URL、檔名、MCP 工具名、套件名。',
  'description 要譯成繁體中文，但仍要讓 AI 知道何時使用這個 skill。',
  '不要翻譯程式碼、SQL、shell 指令。不要省略原文步驟。',
].join('');

export function buildTranslateUserPrompt(path: string, contents: string): string {
  return [
    `把檔案 ${path} 譯成繁體中文。只回傳譯文全文。`,
    '',
    contents,
  ].join('\n');
}

function stripFence(raw: string): string {
  return raw.trim().replace(/^```(?:json|markdown|md)?\s*/i, '').replace(/\s*```$/, '');
}

/** Chunk paths look like `report-schema.json#2`; keep the real file name. */
export function skillFilePath(path: string): string {
  return String(path || '').replace(/#\d+$/, '');
}

/** JSON schemas and ledgers stay machine-readable, so they are not sent through the translator. */
export function keepOriginalSkillFile(path: string): boolean {
  return /\.json$/i.test(skillFilePath(path));
}

export function parseTranslatedFiles(raw: string, expectedPaths: readonly string[]): Record<string, string> | null {
  const trimmed = stripFence(raw);
  try {
    const parsed = JSON.parse(trimmed) as { files?: Record<string, unknown> } | Record<string, unknown>;
    const bag = parsed && typeof parsed === 'object' && parsed.files && typeof parsed.files === 'object'
      ? parsed.files as Record<string, unknown>
      : parsed as Record<string, unknown>;
    const files: Record<string, string> = {};
    for (const path of expectedPaths) {
      const value = bag[path];
      if (typeof value !== 'string' || !value.trim()) return null;
      files[path] = value;
    }
    return files;
  } catch {
    return null;
  }
}

/** Accept a plain translated file, a JSON skill file, or the older JSON envelope. */
export function parseTranslatedFile(raw: string, path: string): string | null {
  const fromJson = parseTranslatedFiles(raw, [path]);
  if (fromJson?.[path]) return fromJson[path];
  const text = stripFence(raw);
  if (!text) return null;
  if (keepOriginalSkillFile(path)) {
    try {
      JSON.parse(text);
      return text;
    } catch {
      return null;
    }
  }
  if (text.startsWith('{')) return null;
  return text;
}

/** Long skill files are split on headings so one model call stays inside the output limit. */
export function splitSkillText(contents: string, maxChars = 6_000): string[] {
  const text = String(contents || '');
  if (text.length <= maxChars) return [text];

  const sections = text.split(/(?=^## )/m);
  const packed: string[] = [];
  let buffer = '';
  const pushBuffer = () => {
    if (buffer) packed.push(buffer);
    buffer = '';
  };

  for (const section of sections) {
    if (section.length > maxChars) {
      pushBuffer();
      const paragraphs = section.split(/(?<=\n\n)/);
      let piece = '';
      for (const paragraph of paragraphs) {
        if (piece && piece.length + paragraph.length > maxChars) {
          packed.push(piece);
          piece = paragraph;
        } else {
          piece += paragraph;
        }
      }
      if (piece) packed.push(piece);
      continue;
    }
    if (buffer && buffer.length + section.length > maxChars) pushBuffer();
    buffer += section;
  }
  pushBuffer();
  return packed.length > 0 ? packed : [text];
}

/** SKILL.md goes alone in the first request. Other files stay in small batches. */
export function batchSkillPaths(paths: readonly string[], batchSize = 4): string[][] {
  const rest = paths.filter((path) => path !== 'SKILL.md').sort((left, right) => left.localeCompare(right));
  const batches: string[][] = [];
  if (paths.includes('SKILL.md')) batches.push(['SKILL.md']);
  for (let index = 0; index < rest.length; index += batchSize) {
    batches.push(rest.slice(index, index + batchSize));
  }
  return batches;
}
