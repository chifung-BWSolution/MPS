/**
 * 社媒自動化營運 · Markdown ⇄ 所見即所得（Tiptap JSON）無損轉換
 *
 * 目的：讓一線運營不必看到 `##`、`**`、`![alt](mps-asset:…)` 這些語法，
 * 但存回的 Markdown 必須與原本 100% 等價——尤其 `mps-asset:<slotId>:<assetId>`
 * 圖片標記，一旦遺失就等於把文章的配圖弄丟（後端 evaluateSeoQa、Beauty100
 * 發布器、內容包都靠它）。
 *
 * 本檔是**純函式**，不碰 DOM、不碰瀏覽器 API，因此：
 *   - 前端編輯器與 `scripts/run-content-richtext-test.ts` 共用同一套轉換；
 *   - 測試用 Node 直接跑，不需要 jsdom。
 *
 * 支援的節點：doc / paragraph / heading(1–6) / text / hardBreak /
 * bulletList / orderedList / listItem / blockquote / codeBlock /
 * horizontalRule / image（含 mps-asset 標記）。
 * 支援的 mark：bold / italic / strike / code / link。
 */

// ============================================================
// 型別（刻意寫成結構型，不 import @tiptap 以免測試要拉整包編輯器）
// ============================================================

export interface RichTextMark {
  type: 'bold' | 'italic' | 'strike' | 'code' | 'link';
  attrs?: { href?: string };
}

export interface RichTextNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichTextNode[];
  marks?: RichTextMark[];
  text?: string;
}

export interface RichTextDoc {
  type: 'doc';
  content: RichTextNode[];
}

type AssetUrlMap = Record<string, string | null | undefined>;

/** 圖片節點型別名：用自訂名稱，避免與 Tiptap 內建 image extension 撞名 */
export const MPS_IMAGE_NODE = 'mpsImage';

const MPS_ASSET_PREFIX = 'mps-asset:';

export function isAssetSrc(src: string | null | undefined): boolean {
  return (src || '').trim().toLowerCase().startsWith(MPS_ASSET_PREFIX);
}

/** `mps-asset:inline-1:uuid` → { slotId, assetId }；不是這個格式就回 null */
export function parseAssetSrc(src: string | null | undefined): { slotId: string; assetId: string } | null {
  const match = /^mps-asset:([^:\s]+):([0-9a-f-]{36})$/i.exec((src || '').trim());
  if (!match) return null;
  return { slotId: match[1], assetId: match[2] };
}

/**
 * 圖片標記 → 可直接顯示的簽名網址。
 * `assetUrls` 以 assetId 或 slotId 為 key（兩種來源在專案裡都出現過）。
 */
export function resolveImageSrc(src: string, assetUrls?: AssetUrlMap): string | null {
  const marker = parseAssetSrc(src);
  if (marker) {
    const byAsset = assetUrls?.[marker.assetId];
    if (byAsset) return byAsset;
    const bySlot = assetUrls?.[marker.slotId];
    if (bySlot) return bySlot;
    return null;
  }
  return /^https?:\/\//i.test(src.trim()) ? src.trim() : null;
}

// ============================================================
// Markdown → RichText doc
// ============================================================

const FENCE = /^ {0,3}(```|~~~)\s*([\w+-]*)\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const IMAGE_ONLY = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/;

interface ListLine {
  indent: number;
  ordered: boolean;
  start: number;
  text: string;
}

function normalizeMarkdown(markdown: string): string {
  return (markdown || '')
    .replace(/\r\n?/g, '\n')
    // 後端有時把 <br> 當換行寫進 Markdown
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\u00a0/g, ' ');
}

/**
 * Markdown → Tiptap 可接受的 JSON doc。
 * 任何看不懂的行都會退回成段落文字，不會靜默丟掉內容。
 */
export function markdownToRichDoc(markdown: string | null | undefined, assetUrls?: AssetUrlMap): RichTextDoc {
  const source = normalizeMarkdown(markdown ?? '');
  const lines = source.split('\n');
  const blocks = parseBlocks(lines, assetUrls);
  return { type: 'doc', content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }] };
}

function parseBlocks(lines: string[], assetUrls?: AssetUrlMap): RichTextNode[] {
  const blocks: RichTextNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1];
      const language = fence[2] || '';
      const body: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== marker) {
        body.push(lines[index]);
        index += 1;
      }
      // 吃掉收尾的 fence（若檔案被截斷就維持到結尾）
      if (index < lines.length) index += 1;
      blocks.push({
        type: 'codeBlock',
        ...(language ? { attrs: { language } } : {}),
        content: body.length > 0 ? [{ type: 'text', text: body.join('\n') }] : [],
      });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const text = heading[2] ?? '';
      blocks.push({
        type: 'heading',
        attrs: { level: heading[1].length },
        content: parseInline(text, assetUrls),
      });
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push({ type: 'horizontalRule' });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        quoted.push(lines[index].replace(QUOTE, ''));
        index += 1;
      }
      const children = parseBlocks(quoted, assetUrls);
      blocks.push({
        type: 'blockquote',
        content: children.length > 0 ? children : [{ type: 'paragraph' }],
      });
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const consumed = parseList(lines, index, assetUrls);
      blocks.push(consumed.node);
      index = consumed.next;
      continue;
    }

    const imageOnly = IMAGE_ONLY.exec(trimmed);
    if (imageOnly) {
      blocks.push(buildImageNode(imageOnly[1], imageOnly[2], assetUrls));
      index += 1;
      continue;
    }

    // 一般段落：連續非空行（且不是其他區塊起頭）合成一段
    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index];
      const currentTrimmed = current.trim();
      if (!currentTrimmed) break;
      if (
        FENCE.test(current) ||
        HEADING.test(current) ||
        HR.test(current) ||
        QUOTE.test(current) ||
        LIST_ITEM.test(current) ||
        IMAGE_ONLY.test(currentTrimmed)
      ) {
        break;
      }
      paragraph.push(currentTrimmed);
      index += 1;
    }
    const paragraphText = paragraph.join(' ');
    const inline = parseInline(paragraphText, assetUrls);
    // 段落裡夾了圖片 → 依圖片切開，避免圖片被塞進段落文字
    if (inline.some((node) => node.type === MPS_IMAGE_NODE)) {
      pushInlineWithImages(blocks, inline);
    } else {
      blocks.push({ type: 'paragraph', content: inline });
    }
  }

  return blocks;
}

/** 段落內含圖片時，拆成「段落 → 圖片 → 段落」的區塊序列 */
function pushInlineWithImages(blocks: RichTextNode[], inline: RichTextNode[]): void {
  let buffer: RichTextNode[] = [];
  const flush = () => {
    if (buffer.length === 0) return;
    blocks.push({ type: 'paragraph', content: buffer });
    buffer = [];
  };
  for (const node of inline) {
    if (node.type === MPS_IMAGE_NODE) {
      flush();
      blocks.push(node);
    } else {
      buffer.push(node);
    }
  }
  flush();
}

function buildImageNode(alt: string, src: string, assetUrls?: AssetUrlMap): RichTextNode {
  return {
    type: MPS_IMAGE_NODE,
    attrs: {
      src,
      alt: alt ?? '',
      title: null,
      // resolved 只用來顯示；寫回 Markdown 時一律用 src 的原始標記
      resolved: resolveImageSrc(src, assetUrls),
    },
  };
}

function parseList(
  lines: string[],
  start: number,
  assetUrls?: AssetUrlMap,
): { node: RichTextNode; next: number } {
  const first = LIST_ITEM.exec(lines[start])!;
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const startNumber = ordered ? Number.parseInt(first[2], 10) || 1 : 1;

  const items: RichTextNode[] = [];
  let index = start;

  while (index < lines.length) {
    const match = LIST_ITEM.exec(lines[index]);
    if (!match) {
      // 空行後若仍是清單（同層或更深）就繼續，否則結束
      const nextLine = lines[index + 1];
      if (lines[index].trim() === '' && nextLine) {
        const probe = LIST_ITEM.exec(nextLine);
        if (probe && probe[1].length >= baseIndent) {
          index += 1;
          continue;
        }
      }
      break;
    }
    const indent = match[1].length;
    if (indent < baseIndent) break;
    if (indent > baseIndent) {
      // 巢狀清單：交給上一項的內容處理
      const nested = parseList(lines, index, assetUrls);
      items[items.length - 1]?.content?.push(nested.node);
      index = nested.next;
      continue;
    }
    if (/\d/.test(match[2]) !== ordered) {
      // 換了清單種類（有序 ↔ 無序）視為新的清單
      break;
    }

    const text = match[3] ?? '';
    const itemContent: RichTextNode[] = [];
    const inline = parseInline(text, assetUrls);
    if (inline.some((node) => node.type === MPS_IMAGE_NODE)) {
      pushInlineWithImages(itemContent, inline);
    } else {
      itemContent.push({ type: 'paragraph', content: inline });
    }
    items.push({ type: 'listItem', content: itemContent });
    index += 1;

    // 同一項的續行（懸掛縮排）併回該項第一段
    while (index < lines.length) {
      const continuation = lines[index];
      if (!continuation.trim()) break;
      if (LIST_ITEM.test(continuation)) break;
      if (FENCE.test(continuation) || HEADING.test(continuation) || QUOTE.test(continuation)) break;
      const target = items[items.length - 1]?.content?.[0];
      if (target && target.type === 'paragraph') {
        target.content = [
          ...(target.content ?? []),
          { type: 'text', text: ' ' },
          ...parseInline(continuation.trim(), assetUrls),
        ];
      }
      index += 1;
    }
  }

  return {
    node: {
      type: ordered ? 'orderedList' : 'bulletList',
      ...(ordered && startNumber !== 1 ? { attrs: { start: startNumber } } : {}),
      content: items,
    },
    next: index,
  };
}

const INLINE_PATTERNS: { type: string; regex: RegExp }[] = [
  { type: 'image', regex: /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/ },
  { type: 'link', regex: /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/ },
  { type: 'bold', regex: /\*\*([\s\S]+?)\*\*/ },
  // 底線強調（CommonMark）：`_` 不能在單字中間，否則 `report_final_2.md` 會被吃成斜體
  { type: 'bold', regex: /(?<![A-Za-z0-9])__([\s\S]+?)__(?![A-Za-z0-9])/ },
  { type: 'strike', regex: /~~([\s\S]+?)~~/ },
  { type: 'code', regex: /`([^`]+)`/ },
  { type: 'italic', regex: /\*([^*\n]+)\*/ },
  { type: 'italic', regex: /(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/ },
];

const ESCAPE_PATTERN = /\\([\\`*_{}[\]()#+\-.!~>|])/;

/** 行內語法 → Tiptap text/圖片節點（含 marks） */
export function parseInline(text: string, assetUrls?: AssetUrlMap): RichTextNode[] {
  const nodes: RichTextNode[] = [];
  let rest = text;

  const pushText = (value: string) => {
    if (!value) return;
    nodes.push({ type: 'text', text: value });
  };

  while (rest.length > 0) {
    interface Hit {
      index: number;
      length: number;
      node: RichTextNode;
    }
    let best: Hit | null = null;

    for (const pattern of INLINE_PATTERNS) {
      const match = pattern.regex.exec(rest);
      if (!match) continue;
      if (best && match.index >= best.index) continue;
      const matched = match[0];
      const index = match.index;
      let node: RichTextNode | null = null;
      if (pattern.type === 'image') {
        node = buildImageNode(match[1], match[2], assetUrls);
      } else if (pattern.type === 'link') {
        const label = match[1] ?? '';
        const href = match[2] ?? '';
        const inner = parseInline(label, assetUrls);
        const flat = inner.filter((item) => item.type === 'text');
        node = flat.length > 0
          ? {
              type: 'text',
              text: flat.map((item) => item.text ?? '').join(''),
              marks: [{ type: 'link', attrs: { href } }],
            }
          : { type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] };
      } else {
        const inner = match[1] ?? '';
        const innerNodes = parseInline(inner, assetUrls);
        node = innerNodes.length === 1
          ? {
              ...innerNodes[0],
              marks: [...(innerNodes[0].marks ?? []), { type: pattern.type as RichTextMark['type'] }],
            }
          : null;
        if (!node) {
          // 內容本身還有巢狀語法：退回整段文字，另附 mark（避免吃掉內容）
          node = {
            type: 'text',
            text: inner,
            marks: [{ type: pattern.type as RichTextMark['type'] }],
          };
        }
      }
      best = { index, length: matched.length, node };
    }

    const escape = ESCAPE_PATTERN.exec(rest);
    if (escape && (!best || escape.index < best.index)) {
      pushText(rest.slice(0, escape.index));
      pushText(escape[1]);
      rest = rest.slice(escape.index + escape[0].length);
      continue;
    }

    if (!best) {
      pushText(rest);
      break;
    }
    pushText(rest.slice(0, best.index));
    if (best.node.type === MPS_IMAGE_NODE) {
      // 圖片是 block 節點；這裡先放進 inline 序列，之後由呼叫端切開
      nodes.push(best.node);
    } else {
      nodes.push(best.node);
    }
    rest = rest.slice(best.index + best.length);
  }

  return nodes;
}

// ============================================================
// RichText doc → Markdown
// ============================================================

/** doc 內容轉回 Markdown（結尾統一代一個換行，與後端既有格式一致） */
export function richDocToMarkdown(doc: RichTextDoc | RichTextNode | null | undefined): string {
  const blocks = (doc as RichTextDoc | null)?.content ?? [];
  const lines: string[] = [];
  for (const block of blocks) {
    const blockLines = serializeBlock(block, '');
    if (blockLines.length === 0) continue;
    lines.push(blockLines.join('\n'));
  }
  const joined = lines.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  return joined ? `${joined}\n` : '';
}

function serializeBlock(node: RichTextNode, indent: string): string[] {
  switch (node.type) {
    case 'paragraph':
      return [`${indent}${protectBlockStart(serializeInline(node.content ?? []))}`.trimEnd()];
    case 'heading': {
      const level = Number(node.attrs?.level ?? 2);
      const clamped = Math.min(6, Math.max(1, Number.isFinite(level) ? level : 2));
      return [`${indent}${'#'.repeat(clamped)} ${serializeInline(node.content ?? [])}`.trimEnd()];
    }
    case 'blockquote': {
      const inner: string[] = [];
      for (const child of node.content ?? []) {
        inner.push(...serializeBlock(child, ''));
      }
      if (inner.length === 0) return [`${indent}>`];
      return inner.map((line) => (line ? `${indent}> ${line}` : `${indent}>`));
    }
    case 'bulletList':
    case 'orderedList': {
      const ordered = node.type === 'orderedList';
      const start = Number(node.attrs?.start ?? 1) || 1;
      const out: string[] = [];
      (node.content ?? []).forEach((item, index) => {
        out.push(...serializeListItem(item, indent, ordered, ordered ? start + index : 0));
      });
      return out;
    }
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const body = (node.content ?? []).map((child) => child.text ?? '').join('');
      return [`${indent}\`\`\`${language}`, ...body.split('\n').map((line) => `${indent}${line}`), `${indent}\`\`\``];
    }
    case 'horizontalRule':
      return [`${indent}---`];
    case 'hardBreak':
      return [`${indent}`];
    case MPS_IMAGE_NODE:
    case 'image':
      return [`${indent}${serializeImage(node)}`];
    default:
      if (node.content) {
        const nested: string[] = [];
        for (const child of node.content) nested.push(...serializeBlock(child, indent));
        return nested;
      }
      return [];
  }
}

function serializeListItem(
  item: RichTextNode,
  indent: string,
  ordered: boolean,
  number: number,
): string[] {
  const marker = ordered ? `${number}. ` : '- ';
  const children = item.content ?? [];
  const [first, ...rest] = children;
  const out: string[] = [];

  if (!first) {
    out.push(`${indent}${marker.trimEnd()}`);
  } else if (first.type === 'paragraph') {
    out.push(`${indent}${marker}${serializeInline(first.content ?? [])}`.trimEnd());
  } else {
    // 少見：清單項直接放圖片／巢狀清單
    const rendered = serializeBlock(first, '');
    if (rendered.length > 0) {
      out.push(`${indent}${marker}${rendered[0]}`.trimEnd());
      for (const extra of rendered.slice(1)) out.push(`${indent}  ${extra}`);
    } else {
      out.push(`${indent}${marker.trimEnd()}`);
    }
  }

  for (const child of rest) {
    const rendered = serializeBlock(child, `${indent}  `);
    out.push(...rendered);
  }

  return out;
}

function serializeImage(node: RichTextNode): string {
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
  const rawSrc = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
  // 保險：若 src 曾被換成簽名網址，但節點仍記得原始標記，優先用原始標記
  const marker = typeof node.attrs?.marker === 'string' ? node.attrs.marker : '';
  const src = marker || rawSrc;
  return `![${alt}](${src})`;
}

/**
 * 段落若以 Markdown 的區塊起始字元開頭（`- `、`#`、`>`、`1.` …），
 * 回寫後會被重新解析成清單／標題。補一個反斜線讓它維持是普通文字。
 */
function protectBlockStart(text: string): string {
  if (!text) return text;
  if (/^([#>+\-]|\d+[.)])(\s|$)/.test(text) || /^([-*_])(\s*\1){2,}$/.test(text)) {
    return `\\${text}`;
  }
  return text;
}

export function serializeInline(nodes: RichTextNode[]): string {
  return nodes.map(serializeTextNode).join('');
}

function serializeTextNode(node: RichTextNode): string {
  if (node.type === MPS_IMAGE_NODE || node.type === 'image') return serializeImage(node);
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') return node.text ?? '';

  const marks = node.marks ?? [];
  let text = escapeInlineText(node.text ?? '');

  const has = (type: RichTextMark['type']) => marks.some((mark) => mark.type === type);

  if (has('code')) text = `\`${text.replace(/`/g, '')}\``;
  if (has('strike')) text = `~~${text}~~`;
  if (has('italic')) text = `*${text}*`;
  if (has('bold')) text = `**${text}**`;
  const link = marks.find((mark) => mark.type === 'link');
  if (link) {
    const href = link.attrs?.href ?? '';
    if (href) text = `[${text.replace(/\[/g, '\\[').replace(/\]/g, '\\]')}](${href})`;
  }
  return text;
}

/** 只轉義會改變 Markdown 結構的字元；一般中英數與標點原樣保留 */
function escapeInlineText(value: string): string {
  return value
    .replace(/([\\`*_[\]~])/g, '\\$1');
}

/** 段落自動斷詞用：把 doc 轉純文字（給字數統計／預覽） */
export function richDocToPlainText(doc: RichTextDoc | RichTextNode | null | undefined): string {
  const parts: string[] = [];
  const walk = (node: RichTextNode | undefined) => {
    if (!node) return;
    if (node.type === 'text') parts.push(node.text ?? '');
    else if (node.type === MPS_IMAGE_NODE || node.type === 'image') {
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
      if (alt) parts.push(alt);
    } else if (node.type === 'hardBreak') parts.push('\n');
    else if (node.type === 'paragraph' || node.type === 'heading') {
      for (const child of node.content ?? []) walk(child);
      parts.push('\n');
    } else {
      for (const child of node.content ?? []) walk(child);
    }
  };
  for (const block of (doc as RichTextDoc | null)?.content ?? []) walk(block);
  return parts.join('').replace(/\n{2,}/g, '\n').trim();
}

// ============================================================
// HTML 產生（給需要 HTML 的場合；不依賴 DOM）
// ============================================================

/**
 * Markdown → HTML（給 `setContent` 或唯讀渲染用）。
 * 圖片優先輸出簽名網址，並把原始標記放在 `data-mps-src`，方便除錯。
 */
export function markdownToRichHtml(markdown: string | null | undefined, assetUrls?: AssetUrlMap): string {
  return richDocToHtml(markdownToRichDoc(markdown, assetUrls), assetUrls);
}

export function richDocToHtml(doc: RichTextDoc | null | undefined, assetUrls?: AssetUrlMap): string {
  const blocks = (doc as RichTextDoc | null)?.content ?? [];
  return blocks.map((block) => blockToHtml(block, assetUrls)).join('\n');
}

function blockToHtml(node: RichTextNode, assetUrls?: AssetUrlMap): string {
  switch (node.type) {
    case 'paragraph':
      return `<p>${inlineToHtml(node.content ?? [], assetUrls)}</p>`;
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 2) || 2));
      return `<h${level}>${inlineToHtml(node.content ?? [], assetUrls)}</h${level}>`;
    }
    case 'blockquote':
      return `<blockquote>${(node.content ?? []).map((child) => blockToHtml(child, assetUrls)).join('')}</blockquote>`;
    case 'bulletList':
      return `<ul>${(node.content ?? []).map((item) => listItemToHtml(item, assetUrls)).join('')}</ul>`;
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1) || 1;
      return `<ol${start !== 1 ? ` start="${start}"` : ''}>${(node.content ?? [])
        .map((item) => listItemToHtml(item, assetUrls))
        .join('')}</ol>`;
    }
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const body = escapeHtml((node.content ?? []).map((child) => child.text ?? '').join(''));
      return `<pre><code${language ? ` class="language-${escapeHtml(language)}"` : ''}>${body}</code></pre>`;
    }
    case 'horizontalRule':
      return '<hr />';
    case MPS_IMAGE_NODE:
    case 'image':
      return imageToHtml(node, assetUrls);
    default:
      return (node.content ?? []).map((child) => blockToHtml(child, assetUrls)).join('');
  }
}

function listItemToHtml(node: RichTextNode, assetUrls?: AssetUrlMap): string {
  return `<li>${(node.content ?? []).map((child) => blockToHtml(child, assetUrls)).join('')}</li>`;
}

function imageToHtml(node: RichTextNode, assetUrls?: AssetUrlMap): string {
  const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
  const marker = typeof node.attrs?.marker === 'string' ? node.attrs.marker : '';
  const raw = marker || src;
  const resolved = resolveImageSrc(raw, assetUrls) ?? '';
  const dataAttr = isAssetSrc(raw) ? ` data-mps-src="${escapeHtml(raw)}"` : '';
  return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(alt)}"${dataAttr} />`;
}

function inlineToHtml(nodes: RichTextNode[], assetUrls?: AssetUrlMap): string {
  return nodes
    .map((node) => {
      if (node.type === MPS_IMAGE_NODE || node.type === 'image') return imageToHtml(node, assetUrls);
      if (node.type === 'hardBreak') return '<br />';
      if (node.type !== 'text') return escapeHtml(node.text ?? '');
      let html = escapeHtml(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') html = `<strong>${html}</strong>`;
        else if (mark.type === 'italic') html = `<em>${html}</em>`;
        else if (mark.type === 'strike') html = `<s>${html}</s>`;
        else if (mark.type === 'code') html = `<code>${html}</code>`;
        else if (mark.type === 'link') html = `<a href="${escapeHtml(mark.attrs?.href ?? '')}">${html}</a>`;
      }
      return html;
    })
    .join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================================
// 給 UI 的輔助
// ============================================================

/** 目前 doc 用到哪些 mps-asset 標記（換圖／重畫時要對得上 slot） */
export function listDocAssetMarkers(doc: RichTextDoc | null | undefined): { slotId: string; assetId: string }[] {
  const found: { slotId: string; assetId: string }[] = [];
  const seen = new Set<string>();
  const walk = (node: RichTextNode | undefined) => {
    if (!node) return;
    if (node.type === MPS_IMAGE_NODE || node.type === 'image') {
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      const marker = parseAssetSrc(typeof node.attrs?.marker === 'string' ? node.attrs.marker : src);
      if (marker && !seen.has(marker.assetId)) {
        seen.add(marker.assetId);
        found.push(marker);
      }
    }
    for (const child of node.content ?? []) walk(child);
  };
  for (const block of (doc as RichTextDoc | null)?.content ?? []) walk(block);
  return found;
}

/** 換掉某個 slot 的圖片 assetId，其餘節點不動（換圖後回寫用） */
export function replaceDocSlotAsset(
  doc: RichTextDoc,
  slotId: string,
  assetId: string,
  options?: { alt?: string; resolved?: string | null },
): RichTextDoc {
  const walk = (node: RichTextNode): RichTextNode => {
    if (node.type === MPS_IMAGE_NODE || node.type === 'image') {
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      const marker = parseAssetSrc(src);
      if (marker && marker.slotId === slotId) {
        const nextSrc = `${MPS_ASSET_PREFIX}${slotId}:${assetId}`;
        return {
          ...node,
          attrs: {
            ...node.attrs,
            src: nextSrc,
            ...(options?.alt != null ? { alt: options.alt } : {}),
            resolved: options?.resolved ?? null,
          },
        };
      }
      return node;
    }
    if (!node.content) return node;
    return { ...node, content: node.content.map(walk) };
  };
  return { type: 'doc', content: (doc.content ?? []).map(walk) };
}

/** 重新解析 doc 內圖片的簽名網址（輪詢到新圖後即時換上，不必重設整份內容） */
export function refreshDocImageSources(doc: RichTextDoc, assetUrls?: AssetUrlMap): RichTextDoc {
  const walk = (node: RichTextNode): RichTextNode => {
    if (node.type === MPS_IMAGE_NODE || node.type === 'image') {
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      const resolved = resolveImageSrc(src, assetUrls);
      if (node.attrs?.resolved === resolved) return node;
      return { ...node, attrs: { ...node.attrs, resolved } };
    }
    if (!node.content) return node;
    return { ...node, content: node.content.map(walk) };
  };
  return { type: 'doc', content: (doc.content ?? []).map(walk) };
}
