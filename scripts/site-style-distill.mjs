#!/usr/bin/env node
/**
 * 站點寫作風格蒸餾 · 量化量測（site-style-distill skill 的工具腳本）
 *
 * 分工：這支腳本只做「可重現的數字」——字數分位、段落長度、小節數、
 * 配圖數量與插圖位置；質化判斷（語氣、風格卡）由執行 skill 的 Agent
 * 閱讀 samples.md 後親自撰寫，腳本絕不代勞（避免幻覺數字）。
 *
 * 三種輸入（擇一）：
 *   --input <articles.json>     Agent 已抓好的文章（建議路徑；schema 見下）
 *   --beauty100 <supabase-url> --anon-key <key> [--limit 12]
 *                               直接讀 Beauty100 blog_articles REST（含 section 圖）
 *   --urls-file <urls.txt>      逐頁抓取＋內建 HTML 抽取（JS 渲染頁會抽不到，
 *                               腳本會如實警告，請改用 jina reader／trafilatura 餵 --input）
 *
 * 輸出（--out <dir>，預設 backups/style-distill/<時間戳>）：
 *   report.json             全部量化指標（Agent 寫風格卡時引用，不得自己估）
 *   samples.md              每篇的標題／開頭／小節／配圖位置（給 Agent 質化閱讀）
 *   suggested-profile.json  SiteStyleProfile 骨架：量化欄位已填，質化欄位留空
 *
 * articles.json schema（陣列）：
 *   {
 *     "title": "…", "url": "https://…", "published_at": "ISO?",
 *     "body_text": "純文字正文（與 body_html 擇一）",
 *     "body_html": "<p>…</p><h2>…</h2><img src=… alt=…>",
 *     "headings": ["小節標題…"],            // 選填，body_text 模式用
 *     "images": [{ "src": "…", "alt": "…", "after_heading": "…", "paragraph_index": 0 }]
 *   }
 *
 * 用法範例：
 *   node scripts/site-style-distill.mjs --input backups/style-distill/beauty100/articles.json --out backups/style-distill/beauty100
 *   node scripts/site-style-distill.mjs --beauty100 https://gkqctvtteafjprkudgsb.supabase.co --anon-key <anon> --limit 12
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

// ------------------------------------------------------------
// 參數
// ------------------------------------------------------------

const args = process.argv.slice(2);

function argValue(flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
}

const INPUT_FILE = argValue('--input');
const BEAUTY100_URL = argValue('--beauty100');
const ANON_KEY = argValue('--anon-key');
const URLS_FILE = argValue('--urls-file');
const LIMIT = Math.max(1, Math.min(30, Number(argValue('--limit')) || 12));
const OUT_DIR = path.resolve(
  ROOT,
  argValue('--out') || `backups/style-distill/${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`,
);

const modes = [INPUT_FILE, BEAUTY100_URL, URLS_FILE].filter(Boolean);
if (modes.length !== 1) {
  console.error('請擇一提供 --input / --beauty100 / --urls-file（用法見檔頭註解）');
  process.exit(1);
}

// ------------------------------------------------------------
// 計字（與 src/lib/contentFormat.ts countWords 同一套規則）
// ------------------------------------------------------------

const CJK_PATTERN = /[㐀-䶿一-鿿豈-﫿぀-ヿ가-힯]/g;
const LATIN_WORD_PATTERN = /[A-Za-z0-9][A-Za-z0-9'’_-]*/g;

function countWords(text) {
  const plain = String(text || '');
  if (!plain.trim()) return 0;
  const cjk = plain.match(CJK_PATTERN)?.length ?? 0;
  const latin = plain.replace(CJK_PATTERN, ' ').match(LATIN_WORD_PATTERN)?.length ?? 0;
  return cjk + latin;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

// ------------------------------------------------------------
// HTML → 結構化 blocks（h2/h3、p、img，按文件順序）
// ------------------------------------------------------------

/**
 * 簡易 block 掃描：只認 h1–h4／p／li／img，足夠量測文章結構。
 * 這不是完整 readability；JS 渲染頁抽不到內容時會在報告裡如實記 warning。
 */
function htmlToBlocks(html) {
  const source = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const blocks = [];
  const re = /<(h[1-4])\b[^>]*>([\s\S]*?)<\/\1>|<p\b[^>]*>([\s\S]*?)<\/p>|<li\b[^>]*>([\s\S]*?)<\/li>|<img\b([^>]*)\/?>/gi;
  let match;
  while ((match = re.exec(source))) {
    if (match[1]) {
      const text = stripHtml(match[2]);
      if (text) blocks.push({ type: 'heading', level: Number(match[1][1]), text });
    } else if (match[3] !== undefined) {
      const text = stripHtml(match[3]);
      const imgs = extractImgs(match[3]);
      if (imgs.length) for (const img of imgs) blocks.push(img);
      if (text) blocks.push({ type: 'paragraph', text });
    } else if (match[4] !== undefined) {
      const text = stripHtml(match[4]);
      if (text) blocks.push({ type: 'paragraph', text });
    } else if (match[5] !== undefined) {
      const img = imgFromAttrs(match[5]);
      if (img) blocks.push(img);
    }
  }
  return blocks;
}

function extractImgs(fragment) {
  const found = [];
  const re = /<img\b([^>]*)\/?>/gi;
  let match;
  while ((match = re.exec(fragment))) {
    const img = imgFromAttrs(match[1]);
    if (img) found.push(img);
  }
  return found;
}

function imgFromAttrs(attrs) {
  const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] || '';
  if (!src || /^data:/i.test(src)) return null;
  const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] || '';
  const width = Number(/\bwidth\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] || 0);
  const height = Number(/\bheight\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] || 0);
  // 明顯的 icon／tracking pixel 不算配圖
  if ((width && width < 120) || (height && height < 90)) return null;
  if (/logo|icon|avatar|pixel|spacer|badge/i.test(src) || /logo|icon/i.test(alt)) return null;
  return { type: 'image', src, alt };
}

/** blocks → 文章量測單元：段落、小節、每張圖的錨點與前文累計字數 */
function measureBlocks(blocks) {
  const paragraphs = [];
  const headings = [];
  const images = [];
  let currentHeading = null;
  let paragraphIndexInSection = 0;
  let charsBefore = 0;
  for (const block of blocks) {
    if (block.type === 'heading') {
      if (block.level >= 2 || headings.length > 0) {
        currentHeading = block.text;
        paragraphIndexInSection = 0;
      }
      headings.push({ level: block.level, text: block.text });
      continue;
    }
    if (block.type === 'paragraph') {
      const words = countWords(block.text);
      paragraphs.push(words);
      charsBefore += words;
      paragraphIndexInSection += 1;
      continue;
    }
    if (block.type === 'image') {
      images.push({
        src: block.src,
        alt: block.alt || '',
        after_heading: currentHeading,
        paragraph_index: Math.max(0, paragraphIndexInSection - 1),
        chars_before: charsBefore,
      });
    }
  }
  return { paragraphs, headings, images };
}

// ------------------------------------------------------------
// 輸入模式
// ------------------------------------------------------------

async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}：${url}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'MPS-style-distill/1.0' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}：${url}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/** 模式一：Agent 已抓好的 articles.json */
function loadFromInput(file) {
  const rows = JSON.parse(readFileSync(path.resolve(ROOT, file), 'utf8'));
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('articles.json 必須是非空陣列');
  return rows.map((row, index) => ({
    title: String(row.title || `（無標題 ${index + 1}）`),
    url: String(row.url || ''),
    published_at: row.published_at ? String(row.published_at) : null,
    body_html: typeof row.body_html === 'string' ? row.body_html : null,
    body_text: typeof row.body_text === 'string' ? row.body_text : null,
    headings: Array.isArray(row.headings) ? row.headings.map(String) : [],
    images: Array.isArray(row.images) ? row.images : [],
  }));
}

/** 模式二：Beauty100 Supabase REST（intro + section_1..5，圖在 section_N_images） */
async function loadFromBeauty100(supabaseUrl, anonKey, limit) {
  const base = supabaseUrl.replace(/\/+$/, '');
  const select = [
    'title', 'handle', 'excerpt', 'intro', 'published_at', 'cover_image_url',
    ...Array.from({ length: 5 }, (_, i) => `section_${i + 1}_title,section_${i + 1}_content,section_${i + 1}_images`),
  ].join(',');
  const url = `${base}/rest/v1/blog_articles?select=${encodeURIComponent(select)}&status=eq.active&order=published_at.desc.nullslast&limit=${limit}`;
  const rows = await fetchJson(url, { apikey: anonKey, Authorization: `Bearer ${anonKey}` });
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('blog_articles 讀不到 active 文章（檢查 anon key 與 RLS）');
  return rows.map((row) => {
    const parts = [];
    const intro = typeof row.intro === 'string' ? row.intro : JSON.stringify(row.intro ?? '');
    if (intro && intro !== 'null' && intro !== '""') parts.push(intro.replace(/^"|"$/g, ''));
    for (let i = 1; i <= 5; i += 1) {
      const title = row[`section_${i}_title`];
      const content = row[`section_${i}_content`];
      const images = row[`section_${i}_images`];
      if (title) parts.push(`<h2>${title}</h2>`);
      if (content) parts.push(typeof content === 'string' ? content : JSON.stringify(content));
      if (Array.isArray(images)) {
        for (const src of images) {
          if (typeof src === 'string' && src) parts.push(`<img src="${src}" alt="${title || ''}" />`);
        }
      }
    }
    return {
      title: String(row.title || row.handle || '（無標題）'),
      url: row.handle ? `https://www.beauty100-magazine.com/topics/${encodeURIComponent(row.handle)}` : '',
      published_at: row.published_at ?? null,
      body_html: parts.join('\n'),
      body_text: null,
      headings: [],
      images: [],
      cover: row.cover_image_url ? { src: row.cover_image_url } : null,
    };
  });
}

/** 模式三：逐頁抓取（內建抽取；JS 渲染頁會抽不到 → 如實記 warning） */
async function loadFromUrls(file) {
  const urls = readFileSync(path.resolve(ROOT, file), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .slice(0, LIMIT);
  if (urls.length === 0) throw new Error('urls 檔案沒有有效網址');
  const articles = [];
  for (const url of urls) {
    try {
      const html = await fetchText(url);
      const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() || url;
      // 優先 <article>，其次 <main>，最後全文
      const scoped = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0]
        || /<main\b[\s\S]*?<\/main>/i.exec(html)?.[0]
        || html;
      articles.push({
        title: stripHtml(title),
        url,
        published_at: null,
        body_html: scoped,
        body_text: null,
        headings: [],
        images: [],
      });
      console.log(`  抓取 ${url}`);
    } catch (error) {
      console.warn(`  抓取失敗（略過）${url}：${error instanceof Error ? error.message : error}`);
    }
  }
  if (articles.length === 0) throw new Error('全部網址都抓取失敗');
  return articles;
}

// ------------------------------------------------------------
// 統計
// ------------------------------------------------------------

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function median(numbers) {
  return percentile([...numbers].sort((a, b) => a - b), 50);
}

// ------------------------------------------------------------
// 主流程
// ------------------------------------------------------------

async function main() {
  console.log('\n站點寫作風格蒸餾 · 量化量測');
  let rawArticles;
  let method;
  if (INPUT_FILE) {
    rawArticles = loadFromInput(INPUT_FILE);
    method = `input:${path.relative(ROOT, path.resolve(ROOT, INPUT_FILE))}`;
  } else if (BEAUTY100_URL) {
    if (!ANON_KEY) throw new Error('--beauty100 需要 --anon-key（站方公開 anon key）');
    rawArticles = await loadFromBeauty100(BEAUTY100_URL, ANON_KEY, LIMIT);
    method = 'beauty100-rest';
  } else {
    rawArticles = await loadFromUrls(URLS_FILE);
    method = 'html-fetch';
  }

  const warnings = [];
  const measured = [];
  for (const article of rawArticles.slice(0, LIMIT)) {
    let blocks;
    let preImages = [];
    if (article.body_html) {
      blocks = htmlToBlocks(article.body_html);
    } else {
      // body_text 模式：段落以空行分隔；headings/images 用提供的中繼資料
      blocks = String(article.body_text || '')
        .split(/\n\s*\n/)
        .map((text) => text.trim())
        .filter(Boolean)
        .flatMap((text) => {
          const heading = /^(#{1,4})\s+(.*)$/.exec(text);
          if (heading) return [{ type: 'heading', level: heading[1].length, text: heading[2].trim() }];
          return [{ type: 'paragraph', text }];
        });
      preImages = article.images;
    }
    const stats = measureBlocks(blocks);
    // body_text 模式：圖片位置由輸入中繼資料提供（沒有就計 0 張並記 warning）
    const images = stats.images.length > 0 ? stats.images : preImages.map((img) => ({
      src: String(img.src || ''),
      alt: String(img.alt || ''),
      after_heading: img.after_heading != null ? String(img.after_heading) : null,
      paragraph_index: Number.isFinite(Number(img.paragraph_index)) ? Number(img.paragraph_index) : 0,
      chars_before: null,
    }));
    const textChars = stats.paragraphs.reduce((sum, n) => sum + n, 0);
    if (textChars < 80) {
      warnings.push(`「${article.title}」只抽到 ${textChars} 字——若是 JS 渲染頁，請改用 jina reader／trafilatura 抓正文後走 --input`);
    }
    measured.push({
      title: article.title,
      url: article.url,
      published_at: article.published_at,
      text_chars: textChars,
      paragraphs: stats.paragraphs.length,
      avg_paragraph_chars: stats.paragraphs.length
        ? Math.round(textChars / stats.paragraphs.length)
        : 0,
      h2_h3_count: stats.headings.filter((h) => h.level >= 2 && h.level <= 3).length,
      headings: stats.headings.filter((h) => h.level >= 2).map((h) => h.text).slice(0, 12),
      opening: blocks.filter((b) => b.type === 'paragraph').slice(0, 2).map((b) => b.text).join(' ').slice(0, 300),
      closing: blocks.filter((b) => b.type === 'paragraph').slice(-2).map((b) => b.text).join(' ').slice(-300),
      inline_images: images.length,
      total_images: images.length + (article.cover ? 1 : 0),
      images,
    });
  }

  const usable = measured.filter((item) => item.text_chars >= 80);
  if (usable.length === 0) {
    throw new Error(`沒有任何一篇抽到 ≥80 字正文。${warnings[0] || ''}`);
  }

  const charList = usable.map((item) => item.text_chars).sort((a, b) => a - b);
  const imageCounts = usable.map((item) => item.inline_images).sort((a, b) => a - b);
  const charsPerImageSamples = usable
    .filter((item) => item.inline_images > 0)
    .map((item) => Math.round(item.text_chars / item.inline_images))
    .sort((a, b) => a - b);
  const paragraphAvgs = usable.map((item) => item.avg_paragraph_chars).filter(Boolean).sort((a, b) => a - b);
  const h2Counts = usable.map((item) => item.h2_h3_count).sort((a, b) => a - b);

  // 插圖位置分佈：以「圖前字數 / 全文字數」分三段
  const placement = { first_third: 0, middle_third: 0, last_third: 0, unknown: 0 };
  for (const item of usable) {
    for (const img of item.images) {
      if (img.chars_before == null || !item.text_chars) {
        placement.unknown += 1;
        continue;
      }
      const ratio = img.chars_before / item.text_chars;
      if (ratio < 1 / 3) placement.first_third += 1;
      else if (ratio < 2 / 3) placement.middle_third += 1;
      else placement.last_third += 1;
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    method,
    articles_analyzed: usable.length,
    articles_skipped: measured.length - usable.length,
    warnings,
    text_chars: {
      min: charList[0],
      p25: percentile(charList, 25),
      median: percentile(charList, 50),
      p75: percentile(charList, 75),
      max: charList[charList.length - 1],
    },
    paragraphs: {
      avg_paragraph_chars_median: median(paragraphAvgs),
    },
    headings: {
      h2_h3_median: median(h2Counts),
      h2_h3_min: h2Counts[0],
      h2_h3_max: h2Counts[h2Counts.length - 1],
    },
    images: {
      inline_median: median(imageCounts),
      inline_min: imageCounts[0],
      inline_max: imageCounts[imageCounts.length - 1],
      chars_per_image_median: median(charsPerImageSamples) || null,
      placement,
    },
    articles: measured,
  };

  // SiteStyleProfile 骨架：量化欄位已填；質化欄位（styleCard、voice、patterns）
  // 留空給 Agent 閱讀 samples.md 後親自補上——腳本不猜語氣。
  const targetMin = Math.max(1200, Math.round(percentile(charList, 25) / 100) * 100);
  const targetMax = Math.min(4000, Math.max(targetMin + 400, Math.round(percentile(charList, 75) / 100) * 100));
  const perArticleMin = Math.min(6, Math.max(4, median(imageCounts) + 1));
  const perArticleMax = Math.min(6, Math.max(perArticleMin, imageCounts[imageCounts.length - 1] + 1));
  const suggested = {
    version: 1,
    distilledAt: new Date().toISOString(),
    distilledBy: 'agent-skill:site-style-distill',
    source: {
      articlesAnalyzed: usable.length,
      method,
      sampleUrls: usable.map((item) => item.url).filter(Boolean).slice(0, 12),
    },
    length: {
      medianChars: percentile(charList, 50),
      p25Chars: percentile(charList, 25),
      p75Chars: percentile(charList, 75),
      targetMinChars: targetMin,
      targetMaxChars: targetMax,
    },
    structure: {
      headingPattern: `【Agent 填寫】實測 H2/H3 中位數 ${median(h2Counts)} 個（${h2Counts[0]}–${h2Counts[h2Counts.length - 1]}）`,
      paragraphChars: median(paragraphAvgs),
      introPattern: '【Agent 填寫】',
      closingPattern: '【Agent 填寫】',
    },
    voice: {
      toneDescriptors: [],
      sentenceStyle: '',
      lexicalRules: [],
      avoid: [],
    },
    images: {
      perArticleMin,
      perArticleMax,
      charsPerImage: median(charsPerImageSamples) || 420,
      placement: [
        `【Agent 依 report.json placement 分佈填寫】首段 ${placement.first_third}／中段 ${placement.middle_third}／尾段 ${placement.last_third}`,
      ],
      coverStyle: '【Agent 填寫】',
      inlineStyle: '【Agent 填寫】',
    },
    styleCard: '',
  };

  const samples = [
    `# 風格蒸餾樣本（${usable.length} 篇，method=${method}）`,
    '',
    ...measured.map((item) => [
      `## ${item.title}`,
      `- URL：${item.url || '（無）'}`,
      `- 字數：${item.text_chars}｜段落：${item.paragraphs}（均 ${item.avg_paragraph_chars} 字）｜H2/H3：${item.h2_h3_count}｜內文圖：${item.inline_images}`,
      `- 小節：${item.headings.join('／') || '（無）'}`,
      `- 配圖位置：${item.images.map((img) => `${img.after_heading || '導言'}·第${img.paragraph_index + 1}段後${img.alt ? `（alt：${img.alt}）` : ''}`).join('；') || '（無）'}`,
      `- 開頭：${item.opening}`,
      `- 結尾：${item.closing}`,
      '',
    ].join('\n')),
  ].join('\n');

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(path.join(OUT_DIR, 'samples.md'), samples);
  writeFileSync(path.join(OUT_DIR, 'suggested-profile.json'), JSON.stringify(suggested, null, 2));

  console.log(`\n量測完成：${usable.length} 篇（略過 ${measured.length - usable.length} 篇過短）`);
  console.log(`  字數 p25/中位/p75：${report.text_chars.p25} / ${report.text_chars.median} / ${report.text_chars.p75}`);
  console.log(`  內文圖 中位：${report.images.inline_median} 張｜每圖字數中位：${report.images.chars_per_image_median ?? '（無圖）'}`);
  console.log(`  建議產稿字數：${targetMin}–${targetMax}｜建議每篇圖數（含封面）：${perArticleMin}–${perArticleMax}`);
  if (warnings.length) {
    console.log('\n警告：');
    for (const warning of warnings.slice(0, 5)) console.log(`  - ${warning}`);
  }
  console.log(`\n輸出：${path.relative(ROOT, OUT_DIR)}/report.json、samples.md、suggested-profile.json`);
  console.log('下一步（Agent）：閱讀 samples.md 補上 suggested-profile.json 的質化欄位，再寫入 MPS。');
}

main().catch((error) => {
  console.error(`\n失敗：${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
