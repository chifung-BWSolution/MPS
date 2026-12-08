/**
 * ALT Pilot · 品質規則（v2）
 *
 * 硬規則 = 不可批准（空、超長、關鍵字堆砌、非候選 SEO 詞硬塞、重複、語言錯、
 * 檔名外洩、HTML、只有通用詞）。
 * 軟規則 = 扣分與提示（太短、沒有視覺細節、照抄標題、全大寫、與頁面無關、
 * 依賴視覺的指示語、emoji、重複詞、引用不存在的證據 ID）。
 *
 * 分數只用作排序與提示，不會自動批准。
 */

import {
  cjkRatio,
  containsCjk,
  countChars,
  normalizeForCompare,
  normalizeWhitespace,
} from './altText.ts';
import type {
  AltImageCandidate,
  AltIssue,
  AltKeywordCandidate,
  AltPageContext,
  AltPageEvidence,
  AltRisk,
} from './altTypes.ts';

export interface AltQualityInput {
  alt: string;
  page: AltPageContext;
  image: AltImageCandidate;
  keyword?: string;
  /** 同頁其他建議（不含這一張），用來偵測重複。 */
  existingAlts?: string[];
  decorative?: boolean;
  /** 本頁可用的關鍵詞候選；`source` 與排序原因由 altKeywords 產生。 */
  keywordCandidates?: Array<Pick<AltKeywordCandidate, 'id' | 'keyword'> | string>;
  /** 站點詞彙（SEO 詞庫）；用於偵測「不在候選集卻被硬塞」的 SEO 詞。 */
  siteVocabulary?: string[];
  pageEvidence?: AltPageEvidence | null;
  localEvidenceIds?: string[];
  draft?: {
    used_local_evidence_ids?: string[];
    used_page_evidence?: string;
    used_keyword_candidate_ids?: string[];
    uncertainties?: string[];
    decorative_reason?: string;
  };
}

export interface AltQualityResult {
  issues: AltIssue[];
  score: number;
  risk: AltRisk;
}

const HARD_PENALTY = 40;
const SOFT_PENALTY = 8;

const GENERIC_PREFIX = /^(圖片|照片|圖像|相片|image|photo|picture|pic)(\s|$|[：:，,、-])/i;
const FILENAME_ONLY = /^img[_-]?\d+$/i;
const GENERIC_ALONE = new Set([
  'logo',
  'icon',
  'image',
  'photo',
  'banner',
  'background',
  'decoration',
  'arrow',
  'slider',
  'section',
  '圖片',
  '照片',
  '圖像',
  '標誌',
  '標識',
  '圖標',
  '圖示',
  '箭頭',
  '背景',
  '橫幅',
  '裝飾',
  '區塊',
]);
const LINK_PHRASE =
  /^(了解更多|按此|點擊這裡|點擊|立即查看|查看詳情|learn more|read more|click here|more info|view more|see more)$/i;
const DEPENDS_ON_VISION = /(見(上|下)圖|如上(圖|所示)|如下(圖|所示)|左上|右下|上圖|下圖|click here|see below|see above|read more|learn more|了解更多|按此|點擊這裡)/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const VISUAL_DETAIL =
  /(紅|橙|黃|綠|藍|紫|粉|黑|白|灰|金|銀|木|石|玻璃|金屬|不鏽鋼|水泥|混凝土|布|皮|光|影|窗|門|牆|地板|天花|燈|桌|椅|櫃|床|沙發|植物|花|樹|人|設計師|客戶|團隊|男|女|手|站|坐|走|討論|閱讀|示範|施工|安裝|種植|煮|喝|吃|隔音|靜音|緩衝|趟門|屏風|卡位|工作位|會議|洽談|茶水間|接待處|吧台|展櫃|酒柜|文件櫃|儲物櫃|吊燈|燈槽|實木|木紋|胡桃木|岩板|大理石|磨砂|落地窗|海景|酒會|晚宴|剪綵|背板|舞台|音響|長條圖|圓餅圖|折線圖|散點圖|表格|地圖|標誌|logo|red|orange|yellow|green|blue|purple|pink|black|white|grey|gray|gold|silver|wood|stone|glass|metal|steel|concrete|fabric|leather|light|shadow|window|door|wall|floor|ceiling|lamp|desk|chair|table|sofa|plant|tree|person|people|designer|client|team|standing|sitting|walking|discussing|reading|installing|chart|graph|map|\d+)/i;

/** 太泛、不能當成「同一行業」的二字詞。 */
const GENERIC_INDUSTRY_BIGRAM = new Set([
  '香港',
  '公司',
  '服務',
  '專業',
  '提供',
  '我們',
  '以及',
  '可以',
  '這個',
  '一個',
  '進行',
  '使用',
  '需要',
  '如果',
  '相關',
  '包括',
]);

function cjkBigrams(text: string): Set<string> {
  const chars = Array.from(text).filter((char) => /[\u4e00-\u9fff]/.test(char));
  const grams = new Set<string>();
  for (let index = 0; index < chars.length - 1; index += 1) {
    grams.add(chars[index] + chars[index + 1]);
  }
  return grams;
}

/**
 * 詞與頁面標題／H1 是否共享行業詞根（例如「辦公傢俬」與「茶水間傢俬」共享「傢俬」）。
 * 「香港」「公司」這類泛詞不算。
 */
function sharesIndustryRoot(term: string, page: AltPageContext): boolean {
  const pageGrams = cjkBigrams(`${page.title || ''} ${page.h1 || ''}`);
  for (const gram of cjkBigrams(term)) {
    if (GENERIC_INDUSTRY_BIGRAM.has(gram)) continue;
    if (pageGrams.has(gram)) return true;
  }
  return false;
}

function addIssue(
  issues: AltIssue[],
  id: string,
  severity: 'hard' | 'soft',
  message: string,
): void {
  issues.push({ id, severity, message });
}

function countOccurrences(text: string, needle: string): number {
  const haystack = String(text ?? '').toLowerCase();
  const target = String(needle ?? '').toLowerCase().trim();
  if (!haystack || !target) return 0;
  let count = 0;
  let index = 0;
  while (index <= haystack.length - target.length) {
    const found = haystack.indexOf(target, index);
    if (found === -1) break;
    count += 1;
    index = found + target.length;
  }
  return count;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    previous = current;
  }
  return previous[b.length];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const max = Math.max(a.length, b.length);
  if (max === 0) return 0;
  return 1 - levenshtein(a, b) / max;
}

function bigrams(value: string): Set<string> {
  const normalized = normalizeForCompare(value);
  const chars = Array.from(normalized);
  const result = new Set<string>();
  for (let i = 0; i < chars.length - 1; i += 1) {
    result.add(chars[i] + chars[i + 1]);
  }
  return result;
}

function sharesTopicWithPage(alt: string, page: AltPageContext, keyword: string): boolean {
  const altTokens = bigrams(alt);
  if (altTokens.size === 0) return false;
  const pageTokens = bigrams(
    [page.title, page.h1, ...page.h2s, keyword].filter(Boolean).join(' '),
  );
  for (const token of altTokens) {
    if (pageTokens.has(token)) return true;
  }
  return false;
}

function effectiveLanguage(page: AltPageContext): 'zh' | 'en' | 'other' {
  if (/^zh/i.test(page.lang || '')) return 'zh';
  if (/^en/i.test(page.lang || '')) return 'en';
  return 'other';
}

function candidateKeywords(
  input: AltQualityInput,
): Array<{ id: string; keyword: string }> {
  const result: Array<{ id: string; keyword: string }> = [];
  for (const item of input.keywordCandidates || []) {
    const source = typeof item === 'string' ? { id: '', keyword: item } : item;
    const keyword = normalizeWhitespace(source.keyword);
    // 單字關鍵詞拿來比對只會誤判堆砌；候選集本身也會過濾短詞。
    if (!keyword || Array.from(keyword).length < 2) continue;
    result.push({ id: String(source.id || ''), keyword });
  }
  return result;
}

/** 重複詞／重複短句：英文重複單詞，或中文 3-gram 出現兩次。 */
function findRepetition(alt: string): string {
  const text = normalizeWhitespace(alt);
  const latinWords = text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) || [];
  const latinSeen = new Set<string>();
  for (const word of latinWords) {
    if (latinSeen.has(word)) return word;
    latinSeen.add(word);
  }

  const cjkRuns = text.match(/[\u3400-\u9fff]{6,}/g) || [];
  for (const run of cjkRuns) {
    const chars = Array.from(run);
    const seen = new Set<string>();
    for (let i = 0; i + 3 <= chars.length; i += 1) {
      const gram = chars.slice(i, i + 3).join('');
      if (seen.has(gram)) return gram;
      seen.add(gram);
    }
  }
  return '';
}

/**
 * 評估單一 ALT。`decorative` 由模型或 DOM 判斷；裝飾圖允許空字串。
 */
export function evaluateAlt(input: AltQualityInput): AltQualityResult {
  const alt = String(input.alt ?? '').trim();
  const decorative = Boolean(input.decorative ?? input.image.decorative);
  const keyword = String(input.keyword ?? '').trim();
  const language = effectiveLanguage(input.page);
  const normalized = normalizeForCompare(alt);
  const issues: AltIssue[] = [];
  const candidates = candidateKeywords(input);

  if (!decorative && !alt) {
    addIssue(issues, 'empty', 'hard', '非裝飾圖的 ALT 不可空白。');
  }

  if (alt) {
    if (countChars(alt) > 125) {
      addIssue(issues, 'too_long', 'hard', `ALT 長度 ${countChars(alt)} 字元，超過 125 上限。`);
    }
    if (GENERIC_PREFIX.test(alt)) {
      addIssue(issues, 'generic_prefix', 'hard', '不要以「圖片／照片／image」開頭。');
    }
    if (/<[^>]+>/.test(alt)) {
      addIssue(issues, 'html', 'hard', 'ALT 不可包含 HTML 標籤。');
    }
    if (FILENAME_ONLY.test(normalized) || normalized === normalizeForCompare(input.image.filename)) {
      addIssue(issues, 'filename_leak', 'hard', 'ALT 不可直接等於檔名。');
    }
    if (GENERIC_ALONE.has(normalized)) {
      addIssue(issues, 'generic_alt', 'hard', 'ALT 只有通用詞（logo／banner／圖片），無法說明內容。');
    }
    if (LINK_PHRASE.test(alt)) {
      addIssue(issues, 'link_phrase', 'soft', '「了解更多／按此」不是可理解的圖片描述。');
    }
    if (DEPENDS_ON_VISION.test(alt)) {
      addIssue(issues, 'not_self_contained', 'soft', 'ALT 依賴視覺位置（見上圖／點擊這裡），單獨閱讀無法理解。');
    }
    if (EMOJI.test(alt)) {
      addIssue(issues, 'emoji', 'soft', 'ALT 不應包含 emoji。');
    }

    const duplicates = (input.existingAlts || [])
      .map((item) => normalizeForCompare(item))
      .filter(Boolean);
    if (normalized && duplicates.includes(normalized)) {
      addIssue(issues, 'duplicate', 'hard', '與同頁其他圖片的 ALT 重複。');
    }

    // --- 關鍵詞：單一主詞與候選集都要檢查 ---
    const keywordHits = new Map<string, number>();
    for (const candidate of candidates) {
      const hits = countOccurrences(alt, candidate.keyword);
      if (hits > 0) keywordHits.set(candidate.keyword, hits);
    }
    if (keyword) {
      const occurrences = countOccurrences(alt, keyword);
      if (occurrences > 1) {
        addIssue(
          issues,
          'keyword_stuffing',
          'hard',
          `主關鍵字「${keyword}」出現 ${occurrences} 次，超過一次。`,
        );
      } else if (normalized && normalized === normalizeForCompare(keyword)) {
        addIssue(issues, 'keyword_stuffing', 'hard', 'ALT 不可以只有主關鍵字。');
      }
    }
    for (const [candidate, hits] of keywordHits) {
      if (hits > 1) {
        addIssue(
          issues,
          'keyword_stuffing',
          'hard',
          `候選關鍵字「${candidate}」出現 ${hits} 次，屬於堆砌。`,
        );
        break;
      }
    }
    const matchedKeywords = Array.from(keywordHits.keys());
    const distinctKeywordHits = matchedKeywords.filter((kw) => {
      const kwLower = kw.toLowerCase();
      const kwHits = keywordHits.get(kw) || 0;
      return !matchedKeywords.some((other) => {
        if (other === kw) return false;
        const otherLower = other.toLowerCase();
        if (otherLower.length <= kwLower.length || !otherLower.includes(kwLower)) return false;
        const otherHits = keywordHits.get(other) || 0;
        return kwHits <= otherHits;
      });
    });
    if (distinctKeywordHits.length >= 3) {
      addIssue(
        issues,
        'keyword_stuffing',
        'hard',
        `ALT 塞入 ${distinctKeywordHits.length} 個不同候選關鍵字（${distinctKeywordHits.join('、')}），屬於堆砌。`,
      );
    }

    // --- 非候選 SEO 詞：站點詞庫有、但這頁沒有候選、頁面文字也沒有 ---
    const vocabulary = (input.siteVocabulary || [])
      .map((item) => normalizeWhitespace(item))
      .filter((item) => item.length >= 3);
    if (vocabulary.length > 0) {
      const pageText = [
        input.page.title,
        input.page.h1,
        ...(input.page.h2s || []),
        ...(input.page.paragraphs || []).slice(0, 8),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const candidateSet = new Set(candidates.map((item) => item.keyword.toLowerCase()));
      const offCandidate = vocabulary.find((term) => {
        const lower = term.toLowerCase();
        if (candidateSet.has(lower)) return false;
        if (!alt.toLowerCase().includes(lower)) return false;
        if (pageText.includes(lower)) return false;
        // 外部候選、主優化詞已在候選集；與此頁標題／H1 同行業的商業詞不再硬擋。
        if (sharesIndustryRoot(term, input.page)) return false;
        const pageKeyword = normalizeWhitespace(input.keyword || '').toLowerCase();
        if (pageKeyword && (pageKeyword === lower || pageKeyword.includes(lower))) return false;
        return true;
      });
      if (offCandidate) {
        addIssue(
          issues,
          'off_candidate_keyword',
          'hard',
          `ALT 使用了不在本頁候選集、頁面也沒有出現的 SEO 詞「${offCandidate}」；請移除或改用候選集內的詞。`,
        );
      }
    }

    const repetition = findRepetition(alt);
    if (repetition) {
      addIssue(issues, 'repetition', 'soft', `ALT 重複出現「${repetition}」，讀起來累贅。`);
    }

    if (language === 'zh' && cjkRatio(alt) < 0.2 && countChars(alt) >= 8) {
      addIssue(issues, 'language_mismatch', 'hard', '頁面是中文，但 ALT 幾乎全英文。');
    }
    if (language === 'en' && cjkRatio(alt) > 0.5) {
      addIssue(issues, 'language_mismatch', 'hard', '頁面是英文，但 ALT 以中文為主。');
    }

    if (!decorative) {
      const minChars = language === 'en' ? 25 : 12;
      if (countChars(alt) < minChars) {
        addIssue(issues, 'too_short', 'soft', `ALT 只有 ${countChars(alt)} 字元，可能過短。`);
      }
      if (!VISUAL_DETAIL.test(alt)) {
        addIssue(issues, 'no_visual_detail', 'soft', '沒有明顯的視覺細節（物件／材質／顏色／動作）。');
      }
      if (input.image.nearbyCaption && normalizeForCompare(input.image.nearbyCaption) === normalized) {
        addIssue(issues, 'caption_copy', 'soft', '與圖片下方 caption 逐字重複。');
      }
      if (
        !keyword &&
        (input.page.title || input.page.h1) &&
        !sharesTopicWithPage(alt, input.page, '')
      ) {
        addIssue(issues, 'no_page_link', 'soft', '與頁面主題沒有明顯關聯。');
      }
    }

    if (input.page.h1) {
      const titleSimilarity = similarity(normalized, normalizeForCompare(input.page.h1));
      if (titleSimilarity >= 0.82) {
        addIssue(issues, 'title_copy', 'soft', '與 H1 過於相似，沒有補充畫面資訊。');
      }
    }

    const latinOnly = !containsCjk(alt) && /[A-Z]/.test(alt);
    if (latinOnly && alt.length > 6 && alt === alt.toUpperCase()) {
      addIssue(issues, 'all_caps', 'soft', '英文 ALT 不建議全大寫。');
    }

    // 模型宣稱的證據必須真的存在，否則就是「假裝用了證據」。
    const draft = input.draft || {};
    const knownLocalIds = input.localEvidenceIds;
    if (knownLocalIds && knownLocalIds.length > 0) {
      const unknown = (draft.used_local_evidence_ids || []).find((id) => !knownLocalIds.includes(id));
      if (unknown) {
        addIssue(issues, 'unknown_evidence_id', 'soft', `模型引用了不存在的局部證據 ${unknown}。`);
      }
    }
    const pageEvidenceId = input.pageEvidence?.id || '';
    if (pageEvidenceId && draft.used_page_evidence && draft.used_page_evidence !== pageEvidenceId) {
      addIssue(issues, 'page_evidence_mismatch', 'soft', '模型引用的全頁證據 ID 與這一頁不符。');
    }
    if (candidates.length > 0 && (draft.used_keyword_candidate_ids || []).length > 0) {
      const knownKeywordIds = new Set(candidates.map((item) => item.id).filter(Boolean));
      const unknownKeyword = draft.used_keyword_candidate_ids!.find((id) => !knownKeywordIds.has(id));
      if (unknownKeyword) {
        addIssue(issues, 'unknown_keyword_id', 'soft', `模型引用了不存在的關鍵詞候選 ${unknownKeyword}。`);
      }
    }
  }

  if (decorative && !input.image.decorative) {
    addIssue(
      issues,
      'decorative_unverified',
      'soft',
      '模型判定為裝飾圖，但 DOM 沒有標記；批准前請確認畫面真的沒有資訊價值。',
    );
  }

  const hardCount = issues.filter((issue) => issue.severity === 'hard').length;
  const softCount = issues.filter((issue) => issue.severity === 'soft').length;
  const score = Math.max(0, 100 - hardCount * HARD_PENALTY - softCount * SOFT_PENALTY);
  const risk: AltRisk = hardCount > 0 || score < 60 ? 'high' : score < 80 ? 'medium' : 'low';

  return { issues, score, risk };
}

/** 把模型自帶的 issues 轉成同一個結構，方便存入 jsonb 與 UI 顯示。 */
export function normalizeModelIssues(values: string[] | undefined): AltIssue[] {
  return (values || [])
    .map((message) => String(message || '').trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((message) => ({ id: 'model_note', severity: 'soft' as const, message }));
}

export function combineIssues(issues: AltIssue[], modelIssues: AltIssue[]): AltIssue[] {
  const seen = new Set<string>();
  const result: AltIssue[] = [];
  for (const issue of [...issues, ...modelIssues]) {
    const key = `${issue.id}|${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}

/** 有 hard issue 的建議不可批准；UI 與 Edge Function 共用同一判斷。 */
export function hasBlockingIssues(issues: readonly AltIssue[]): boolean {
  return (issues || []).some((issue) => issue.severity === 'hard');
}
