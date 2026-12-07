/**
 * 社媒自動化營運 · 模板內容生成（v0 autopilot）
 *
 * 目的：在沒有 LLM key 的情況下也能**立即產出可審核的文案**，
 * 讓「熱點 → 1 篇長文 + 每平台每帳號一條導流」整條流程今天就能跑起來。
 * 日後接上 Gemini 時，只需把 composeLongform / composeSocial 換成 LLM 版本，
 * 其餘（批次、狀態、UI）不用改。
 *
 * 純函式，Deno 與瀏覽器皆可載入。
 */

export type SocialPlatformKey =
  | 'instagram'
  | 'threads'
  | 'facebook'
  | 'xiaohongshu'
  | 'youtube'
  | 'framer'
  | 'other';

export const SOCIAL_PLATFORM_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  threads: 'Threads',
  facebook: 'Facebook',
  xiaohongshu: '小紅書',
  youtube: 'YouTube',
  framer: 'Framer',
  other: '其他',
};

export const SOCIAL_PLATFORM_ORDER: SocialPlatformKey[] = [
  'instagram',
  'threads',
  'facebook',
  'xiaohongshu',
  'youtube',
  'framer',
  'other',
];

export function socialPlatformLabel(platform: string | null | undefined): string {
  return SOCIAL_PLATFORM_LABEL[(platform || '').trim()] || platform || '其他';
}

export function platformOrder(platform: string): number {
  const index = SOCIAL_PLATFORM_ORDER.indexOf(platform as SocialPlatformKey);
  return index >= 0 ? index : SOCIAL_PLATFORM_ORDER.length;
}

function trimTo(value: string, max: number): string {
  const text = (value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).replace(/[，,、；;\s]+$/, '')}…`;
}

export interface ComposeLongformInput {
  eventTitle: string;
  eventSummary?: string | null;
  groupName?: string | null;
  brandName?: string | null;
  /** 文章欄目（顯示在副標） */
  sectionName?: string | null;
}

export interface ComposedLongform {
  title: string;
  excerpt: string;
  body_md: string;
  hashtags: string[];
}

const HOOKS = [
  '近期同一個問題反覆出現',
  '這個題目在這一週被多次提起',
  '編輯部收到的詢問，都指向同一件事',
  '類似情況在讀者之間並不罕見',
];

function pick<T>(list: T[], seed: string): T {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100_000;
  }
  return list[hash % list.length];
}

/** 標題是否仍是原題：去標點後相同，或只加了四個字以內。 */
export function sameHeadline(a: string, b: string): boolean {
  const norm = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  return longer.includes(shorter) && longer.length - shorter.length <= 4;
}

const HTTP_URL_PATTERN = /https?:\/\/[^\s<>"'）】]+/gi;

/** 拿掉文案裡的 http(s) 網址。站外稿在主站上線前不應留下新聞來源連結。 */
export function stripHttpUrls(text: string): string {
  return (text || '')
    .replace(HTTP_URL_PATTERN, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * 站外文案只保留傳入的主站網址與指定保留的推廣連結。
 * 先清掉原文裡所有 http(s) 連結，再把主站網址與推廣連結各寫一次。
 *
 * @param keepUrls 不能被清掉的連結（品牌組推廣連結）；已有就保留，沒有就補上。
 */
export function applyMainSiteLinks(
  copy: string,
  urls: readonly string[],
  keepUrls: readonly string[] = [],
): string {
  const keep: string[] = [];
  const keepSeen = new Set<string>();
  for (const raw of keepUrls) {
    const url = (raw || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const key = url.replace(/\/+$/, '');
    if (keepSeen.has(key)) continue;
    keepSeen.add(key);
    keep.push(url);
  }

  let protectedCopy = copy || '';
  const placeholders = new Map<string, string>();
  keep.forEach((url, index) => {
    const placeholder = `__MPS_KEEP_URL_${index}__`;
    if (protectedCopy.includes(url)) {
      protectedCopy = protectedCopy.split(url).join(placeholder);
      placeholders.set(placeholder, url);
    }
  });

  let base = stripHttpUrls(protectedCopy);
  for (const [placeholder, url] of placeholders) {
    base = base.split(placeholder).join(url);
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  const append = (raw: string) => {
    const url = (raw || '').trim();
    if (!/^https?:\/\//i.test(url)) return;
    const key = url.replace(/\/+$/, '');
    if (seen.has(key)) return;
    seen.add(key);
    unique.push(url);
  };

  for (const url of urls) append(url);
  // 推廣連結沒有在原文出現 → 補在最後，保證每篇文案都帶到
  for (const url of keep) {
    if (base.toLowerCase().includes(url.toLowerCase())) continue;
    append(url);
  }

  if (unique.length === 0) return base;
  if (!base) return unique.join('\n');
  return `${base}\n\n${unique.join('\n')}`;
}

/**
 * 清掉舊模板／模型誤放進標題的內部字眼。
 * 只處理特定的「編輯室改寫：」前綴與「：編輯部如何看／點睇／觀點」後綴；
 * 不會移除正文語意上正常的「改寫」（例如「孤獨經濟改寫消費定價權」）。
 */
export function stripMetaTitleLabels(value: string): string {
  return (value || '')
    .replace(/^\s*編輯室改寫\s*[：:]\s*/u, '')
    .replace(/\s*[：:]\s*編輯部(?:如何看|點睇|觀點)\s*$/u, '')
    .trim();
}

/**
 * 模板退路用的標題：只清理熱點原題，不冒充「編輯部改寫」。
 *
 * 模板稿本身會在 UI 以 generator='template' 標示；標題保留熱點事實，
 * 加上中性的內容描述（不是「編輯室」「編輯部」「改寫」等內部字眼）。
 * 先預留 suffix 長度再截 core，避免舊版把 suffix 截掉、只剩原題的情況。
 */
const TEMPLATE_TITLE_SUFFIX = '｜五個重點整理';

export function washHeadline(source: string): string {
  const raw = source.replace(/\s+/g, ' ').trim();
  if (!raw) return '今日熱話';
  const core = stripMetaTitleLabels(
    raw
      .replace(/^(專訪|獨家|最新消息|一文看懂|一文睇清)\s*/u, '')
      .replace(/[？?！!]+$/u, '')
      .trim(),
  );
  if (!core) return '今日熱話';
  const maxCore = Math.max(8, 42 - TEMPLATE_TITLE_SUFFIX.length);
  return `${trimTo(core, maxCore)}${TEMPLATE_TITLE_SUFFIX}`;
}

function hashtagsOf(title: string, extra: string[] = []): string[] {
  const stop = new Set(['嘅', '咗', '係', '同', '與', '及', '的', '了', '在', '和', '就', '都', '唔', '好', '呢', '個', '我', '你', '他', '她', '這', '那', '有', '無', '要', '會', '可以', '一次', '點', '樣', '做', '嗎', '？', '?']);
  const tokens = (title || '')
    .replace(/[A-Za-z0-9]+/g, (match) => ` ${match} `)
    .split(/[\s，,。.!！?？、：:；;「」『』（）()\-—|/]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && token.length <= 10 && !stop.has(token));
  const merged = [...new Set([...extra, ...tokens])];
  return merged.slice(0, 6).map((tag) => tag.replace(/^#/, ''));
}

/**
 * 產生站內長文（Markdown）。結構固定，讓審核者一眼看完：
 * 為什麼值得談 → 重點整理 → 實際做法 → 常見誤區 → 重點總結。
 */
export function composeLongform(input: ComposeLongformInput): ComposedLongform {
  const title = washHeadline(input.eventTitle);
  const summary = trimTo(input.eventSummary || '', 120);
  const group = (input.groupName || input.brandName || '').trim();
  const hook = pick(HOOKS, title);

  const excerpt = summary
    ? `${summary}${summary.endsWith('。') ? '' : '。'}以下整理五個重點同實際做法，幫你一次睇清楚。`
    : `${hook}：${title}。以下用五個部分整理重點、實際做法同常見誤區，睇完就可以決定下一步。`;

  const sections: { heading: string; body: string }[] = [
    {
      heading: '點解呢件事值得留意',
      body: `${hook}。熱點原題是：**${input.eventTitle}**。\n\n${summary || '值得先看的不是「有沒有效」，而是是否適合自己的時間與預算。下文把討論收成可以執行的版本。'}`,
    },
    {
      heading: '重點整理',
      body: [
        `- **核心問題**：${trimTo(summary || input.eventTitle, 60)}`,
        '- **誰需要留意**：正在考慮同類選擇，或已經試過但效果不符預期的人。',
        '- **常見誤解**：把「別人有效」直接當成「自己一定有效」，忽略條件差異。',
        '- **判斷標準**：先看自己的條件與限制，再看做法。',
      ].join('\n'),
    },
    {
      heading: '實際可以點做',
      body: [
        '1. **先釐清目標**：要的是即時效果、長期穩定，還是兩者兼顧。目標不同，選擇就不同。',
        '2. **檢查自身條件**：把時間、預算和可承受的風險寫下來，再作比較。',
        '3. **由小範圍開始**：先用最小可行的方法試一輪，記錄結果，再決定是否加碼。',
        '4. **預留調整空間**：任何做法都需要一次修正，不要把時間表排到剛好。',
      ].join('\n'),
    },
    {
      heading: '常見誤區',
      body: [
        '- 只看見成功例子，沒有看見對方背後的條件與投入。',
        '- 一次把所有方法疊加，結果分不清哪一項有效。',
        '- 用「有沒有效」取代「適不適合」，最後花了錢仍未解決問題。',
      ].join('\n'),
    },
    {
      heading: '重點總結',
      body: `建議先處理最影響結果的一個變數，其餘暫時放下。${group ? `\n\n本文由 ${group} 整理。` : ''}`,
    },
  ];

  const body_md = sections
    .map((section) => `## ${section.heading}\n\n${section.body}`)
    .join('\n\n');

  return {
    title,
    excerpt: trimTo(excerpt, 150),
    body_md,
    hashtags: hashtagsOf(title, summary ? [trimTo(summary, 12)] : []),
  };
}

export interface ComposeSocialInput {
  platform: SocialPlatformKey | string;
  title: string;
  excerpt?: string | null;
  hashtags?: string[];
  /** 站內文章連結（有就放入 CTA） */
  link?: string | null;
  groupName?: string | null;
}

export interface ComposedSocial {
  caption: string;
  hashtags: string[];
}

function tagLine(tags: string[]): string {
  return tags.map((tag) => `#${tag.replace(/\s+/g, '')}`).join(' ');
}

/** 依平台產生導流文案；同一平台多個帳號共用同一份（PRD §10）。 */
export function composeSocial(input: ComposeSocialInput): ComposedSocial {
  const platform = (input.platform || 'other') as SocialPlatformKey;
  const title = trimTo(input.title, 40);
  const excerpt = trimTo(input.excerpt || '', 90);
  const tags = (input.hashtags && input.hashtags.length > 0
    ? input.hashtags
    : hashtagsOf(input.title)
  ).slice(0, 8);
  const linkLine = input.link ? `\n\n完整文章：${input.link}` : '';

  switch (platform) {
    case 'instagram': {
      const caption = [
        `✨ ${title}`,
        '',
        excerpt,
        '',
        '以下整理 5 個重點：',
        '1️⃣ 先釐清目標',
        '2️⃣ 檢查自身條件',
        '3️⃣ 由小範圍開始試',
        '',
        input.link ? `👉 完整文章見 bio 連結` : '👉 想看完整版本，可以留言',
        '',
        tagLine(tags.slice(0, 5)),
      ].join('\n');
      return { caption, hashtags: tags.slice(0, 5) };
    }
    case 'threads': {
      const caption = [
        `${title}`,
        '',
        `${excerpt || '這個問題不少人都問過。'}`,
        '',
        '你會怎樣看這件事？歡迎留下自己的經驗。',
        '',
        tagLine(tags.slice(0, 2)),
      ].join('\n');
      return { caption, hashtags: tags.slice(0, 2) };
    }
    case 'facebook': {
      const caption = [
        `【${title}】`,
        '',
        excerpt || '近期與不少讀者談過這個題目，整理幾個重點。',
        '',
        '文章會寫清：為什麼值得留意、實際可以怎樣做，以及常見誤區。',
        linkLine,
        '',
        tagLine(tags.slice(0, 3)),
      ].join('\n');
      return { caption, hashtags: tags.slice(0, 3) };
    }
    case 'xiaohongshu': {
      const caption = [
        `🔥 ${title}`,
        '',
        '這個問題很多人都問過。',
        excerpt ? `\n${excerpt}\n` : '',
        '✅ 重點一次看清：',
        '· 先弄清自己想要的結果',
        '· 不要一次疊加太多方法',
        '· 預留時間調整',
        '',
        input.link ? '📎 完整文章連結放在下面' : '📎 想看完整版可以留言',
        '',
        tagLine(tags.slice(0, 6)),
      ].join('\n');
      return { caption, hashtags: tags.slice(0, 6) };
    }
    default: {
      const caption = [`${title}`, '', excerpt, linkLine, '', tagLine(tags.slice(0, 3))]
        .filter((line) => line !== '')
        .join('\n');
      return { caption, hashtags: tags.slice(0, 3) };
    }
  }
}

/** 下一個排定時間：下一個香港時間 10:00（若已過就順延一日） */
export function nextPublishAtHkt(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  const dateStr = `${read('year')}-${read('month')}-${read('day')}`;
  const hour = Number(read('hour'));
  const minute = Number(read('minute'));
  const alreadyPast = hour > 10 || (hour === 10 && minute >= 0);

  const [year, month, day] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1, day + (alreadyPast ? 1 : 0), 10 - 8, 0, 0));
  return target.toISOString();
}
