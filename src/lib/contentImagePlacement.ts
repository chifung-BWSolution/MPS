/**
 * 依文章結構決定配圖位置與提示詞。
 * 封面留在頁首，不寫進正文；兩張內文圖插在不同、內容較完整的小節後面。
 * 圖片位址用 mps-asset:<slot>:<assetId>，預覽再換成簽名網址，發佈時換成站點網址。
 */

export interface PlannedSlotImage {
  slotId: 'cover' | 'inline-1' | 'inline-2';
  alt: string;
  prompt: string;
  /** null = 導言，插在第一段之後 */
  anchorHeading: string | null;
  /** 該節裡第幾段之後插入，從 0 起 */
  paragraphIndex: number;
}

interface SectionChunk {
  heading: string | null;
  text: string;
}

const PROMPT_RULE = 'Photorealistic editorial photo, no text, no watermark, no logo.';

export function assetMarker(slotId: string, assetId: string): string {
  return `mps-asset:${slotId}:${assetId}`;
}

export function parseAssetMarker(src: string | null | undefined): { slotId: string; assetId: string } | null {
  const match = /^mps-asset:([^:]+):([0-9a-f-]{36})$/i.exec((src || '').trim());
  if (!match) return null;
  return { slotId: match[1], assetId: match[2] };
}

export function planArticleImages(title: string, markdown: string | null | undefined): PlannedSlotImage[] {
  const sections = splitSections(markdown || '');
  const intro = sections.find((section) => !section.heading) ?? { heading: null, text: '' };
  const headed = sections.filter((section) => section.heading);
  const chosen = headed
    .slice()
    .sort((left, right) => plain(right.text).length - plain(left.text).length)
    .slice(0, 2)
    .sort((left, right) => headed.indexOf(left) - headed.indexOf(right));
  const early = chosen[0] ?? null;
  const later = chosen[1] ?? null;
  const sameSection = !later || later.heading === early?.heading;

  const coverParagraph = proseAt(intro.text, 0) || firstProse(markdown || '');
  const earlyParagraph = proseAt(early?.text || intro.text, 0);
  const laterParagraph = sameSection
    ? proseAt(early?.text || intro.text, 1)
    : proseAt(later?.text || '', 0);

  return [
    {
      slotId: 'cover',
      alt: clip(title || '封面', 80),
      prompt: buildImagePromptFromParagraph(title, coverParagraph),
      anchorHeading: null,
      paragraphIndex: 0,
    },
    {
      slotId: 'inline-1',
      alt: clip(early?.heading || '文內配圖 1', 80),
      prompt: buildImagePromptFromParagraph(title, earlyParagraph),
      anchorHeading: early?.heading ?? null,
      paragraphIndex: 0,
    },
    {
      slotId: 'inline-2',
      alt: clip((sameSection ? null : later?.heading) || '文內配圖 2', 80),
      prompt: buildImagePromptFromParagraph(title, laterParagraph),
      anchorHeading: sameSection ? early?.heading ?? null : later?.heading ?? null,
      paragraphIndex: sameSection ? 1 : 0,
    },
  ];
}

/** 圖片標記正前方最近的一段正文。沒有標記時，用計劃插入點前面的那一段。 */
export function paragraphBeforeImage(
  markdown: string | null | undefined,
  slotId: string,
  title = '',
): string {
  const source = (markdown || '').replace(/\r\n/g, '\n');
  const beforeMarker = proseBeforeMarker(source, slotId);
  if (beforeMarker) return beforeMarker;
  if (slotId === 'cover') return firstProse(source);
  const plan = planArticleImages(title, source).find((item) => item.slotId === slotId);
  if (!plan) return firstProse(source);
  const section = sectionText(source, plan.anchorHeading);
  return clip(proseAt(section, plan.paragraphIndex), 400) || firstProse(source);
}

/** 只用一段正文組提示詞，不帶文章其餘部分。 */
export function buildImagePromptFromParagraph(title: string, paragraph: string, direction = ''): string {
  const scene = clip(plain(paragraph), 360);
  const subject = clip(title || '文章', 80);
  const steer = direction.trim() ? ` Direction: ${clip(direction.trim(), 160)}.` : '';
  return `${PROMPT_RULE} Article: ${subject}.${steer} Depict only this passage: ${scene}`.replace(/\s+/g, ' ').trim();
}

export function upsertSlotImage(
  markdown: string | null | undefined,
  plan: PlannedSlotImage,
  assetId: string,
): string {
  if (plan.slotId === 'cover') return markdown || '';
  const source = (markdown || '').replace(/\r\n/g, '\n');
  const line = `![${sanitizeAlt(plan.alt)}](${assetMarker(plan.slotId, assetId)})`;
  const existing = new RegExp(`!\\[[^\\]]*\\]\\(mps-asset:${escapeRegExp(plan.slotId)}:[^)]+\\)\\n?`);
  if (existing.test(source)) return source.replace(existing, `${line}\n`);
  return insertAtAnchor(source, plan.anchorHeading, plan.paragraphIndex, line);
}

export function listAssetMarkers(source: string | null | undefined): Array<{ slotId: string; assetId: string }> {
  const found: Array<{ slotId: string; assetId: string }> = [];
  const seen = new Set<string>();
  const re = /mps-asset:([^:\s"']+):([0-9a-f-]{36})/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source || ''))) {
    const assetId = match[2].toLowerCase();
    if (seen.has(assetId)) continue;
    seen.add(assetId);
    found.push({ slotId: match[1], assetId: match[2] });
  }
  return found;
}

export function substituteAssetMarkers(html: string, replacements: Array<{ assetId: string; url: string }>): string {
  let next = html;
  for (const item of replacements) {
    if (!item.assetId || !item.url) continue;
    next = next.replace(new RegExp(`mps-asset:[^:"'\\s]+:${escapeRegExp(item.assetId)}`, 'g'), item.url);
  }
  return next;
}

function proseBeforeMarker(markdown: string, slotId: string): string {
  const match = new RegExp(`!\\[[^\\]]*\\]\\(mps-asset:${escapeRegExp(slotId)}:[^)]+\\)`).exec(markdown);
  if (!match) return '';
  return nearestProse(markdown.slice(0, match.index));
}

function sectionText(markdown: string, heading: string | null): string {
  const sections = splitSections(markdown);
  if (!heading) return sections.find((section) => !section.heading)?.text || '';
  return sections.find((section) => section.heading === heading)?.text || '';
}

function nearestProse(before: string): string {
  const blocks = before.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const text = proseBlock(blocks[index]);
    if (text) return clip(text, 400);
  }
  return '';
}

function firstProse(source: string): string {
  const blocks = source.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  for (const block of blocks) {
    const text = proseBlock(block);
    if (text) return clip(text, 400);
  }
  return '';
}

function proseBlock(block: string): string {
  if (/^#{1,6}\s/.test(block)) return '';
  if (/^!\[[^\]]*\]\(/.test(block)) return '';
  const text = plain(block);
  return text.length >= 8 ? text : '';
}

function splitSections(markdown: string): SectionChunk[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const chunks: Array<{ heading: string | null; lines: string[] }> = [{ heading: null, lines: [] }];
  for (const line of lines) {
    const heading = /^(#{2,3})\s+(.+?)\s*$/.exec(line.trim());
    if (heading) chunks.push({ heading: heading[2].trim(), lines: [] });
    else chunks[chunks.length - 1].lines.push(line);
  }
  return chunks.map((chunk) => ({ heading: chunk.heading, text: chunk.lines.join('\n').trim() }));
}

function paragraphAt(text: string, index: number): string {
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  return paragraphs[index] || paragraphs[paragraphs.length - 1] || text;
}

function proseAt(text: string, index: number): string {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((block) => proseBlock(block))
    .filter(Boolean);
  return paragraphs[index] || paragraphs[paragraphs.length - 1] || '';
}

function insertAtAnchor(markdown: string, heading: string | null, paragraphIndex: number, line: string): string {
  const lines = markdown.split('\n');
  let start = 0;
  if (heading) {
    const found = lines.findIndex((item) => {
      const match = /^(#{2,3})\s+(.+?)\s*$/.exec(item.trim());
      return match?.[2].trim() === heading;
    });
    start = found >= 0 ? found + 1 : 0;
  }
  let end = lines.length;
  if (heading) {
    for (let index = start; index < lines.length; index += 1) {
      if (/^(#{1,3})\s+/.test(lines[index].trim())) {
        end = index;
        break;
      }
    }
  }
  const section = lines.slice(start, end);
  const insertAt = offsetAfterParagraph(section, paragraphIndex);
  const next = [...lines.slice(0, start), ...section.slice(0, insertAt), '', line, '', ...section.slice(insertAt), ...lines.slice(end)];
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function offsetAfterParagraph(lines: string[], paragraphIndex: number): number {
  let seen = -1;
  let inParagraph = false;
  for (let index = 0; index < lines.length; index += 1) {
    const blank = lines[index].trim() === '';
    if (!blank && !inParagraph) {
      seen += 1;
      inParagraph = true;
    }
    if (blank && inParagraph) {
      if (seen >= paragraphIndex) return index;
      inParagraph = false;
    }
  }
  return lines.length;
}

function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;
  return normalized.slice(0, max - 1).trim();
}

function sanitizeAlt(alt: string): string {
  return alt.replace(/[\[\]]/g, '').trim() || '配圖';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
