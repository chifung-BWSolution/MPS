/**
 * ALT Pilot · 30 張盲測評分器
 *
 * 盲測需要「先產生、後評分」：本腳本只負責評分，不呼叫 LLM、不寫 DB。
 *
 * 用法：
 *   1. 在 ALT Pilot 產生 ALT（真實 Vision 呼叫），用「匯出 JSON」得到 items。
 *   2. 把 30 張（或更多）整理成 blind set JSON：
 *        {
 *          "page": { "url": "...", "title": "...", "h1": "...", "lang": "zh-HK",
 *                    "h2s": [], "paragraphs": [] },
 *          "items": [
 *            { "id": "1", "image_url": "...", "filename": "office-01",
 *              "alt": "系統產生的 ALT", "keyword_candidates": [],
 *              "context_before": "...", "context_after": "...",
 *              "nearby_heading": "", "nearby_caption": "",
 *              "human_decision": "approve | edit | reject"   // 選填，由人工標記
 *            }
 *          ]
 *        }
 *   3. 執行：
 *        node scripts/run-alt-blind-test.ts path/to/blind-set.json
 *   4. 驗收門檻：30 張至少 24 張免修改可批准（80%）。
 *
 * 評分規則與 App 內完全一致（altQuality.evaluateAlt）：有任何 hard issue → 不可批准。
 * 若提供 `human_decision`，會另外統計「人工與規則不一致」的案例，用來修正規則。
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateAlt } from '../src/lib/altQuality.ts';
import { buildKeywordCandidates } from '../src/lib/altKeywords.ts';
import { emptyAltImageCandidate } from '../src/lib/altTypes.ts';
import type { AltPageContext } from '../src/lib/altTypes.ts';

interface BlindItem {
  id?: string;
  image_url: string;
  filename?: string;
  alt: string;
  keyword_candidates?: Array<{
    keyword: string;
    level?: string;
    search_volume?: number | null;
    target_page?: string | null;
    source?: string;
    impressions?: number | null;
  }>;
  context_before?: string;
  context_after?: string;
  nearby_heading?: string;
  nearby_caption?: string;
  decorative?: boolean;
  human_decision?: 'approve' | 'edit' | 'reject';
}

interface BlindSet {
  site_id?: string;
  page: Partial<AltPageContext> & { url: string };
  items: BlindItem[];
  /** 人工檢查後可把已知不合格的圖排除（例如圖片已被移除）。預設 30。 */
  min_items?: number;
  /** 免修改可批准的最低張數。預設 ceil(min_items * 0.8)。 */
  min_approvable?: number;
}

const fileArg = process.argv[2] || process.env.ALT_BLIND_SET || '';
if (!fileArg) {
  console.log('ALT 盲測尚未執行：沒有提供 blind set。');
  console.log('用法：node scripts/run-alt-blind-test.ts path/to/blind-set.json');
  console.log('說明：盲測需要先產生真實 ALT，再依固定規則評分；產生命令見 docs/development_plan/2026-12-04/實作記錄-ALT-Pilot-v2.0.md。');
  process.exit(0);
}

const set = JSON.parse(readFileSync(resolve(fileArg), 'utf8')) as BlindSet;
const minItems = Math.max(1, Math.round(set.min_items ?? 30));
const minApprovable = Math.max(0, Math.round(set.min_approvable ?? Math.ceil(minItems * 0.8)));

const page: AltPageContext = {
  url: set.page.url,
  host: (() => {
    try {
      return new URL(set.page.url).host;
    } catch {
      return '';
    }
  })(),
  title: set.page.title || '',
  description: set.page.description || '',
  lang: set.page.lang || '',
  canonical: set.page.canonical || '',
  ogTitle: '',
  ogDescription: '',
  h1: set.page.h1 || '',
  h2s: set.page.h2s || [],
  h3s: set.page.h3s || [],
  paragraphs: set.page.paragraphs || [],
  wordCount: set.page.wordCount || 0,
  summary: set.page.summary || '',
  imageCount: set.items.length,
  skippedImageCount: 0,
  backgroundImageCount: 0,
  truncated: false,
};

const results = set.items.map((item, index) => {
  const candidates = buildKeywordCandidates({
    siteId: set.site_id || '',
    pageUrl: page.url,
    canonicalUrl: page.canonical,
    keywords: (item.keyword_candidates || []).map((candidate) => ({
      keyword: candidate.keyword,
      level: candidate.level,
      search_volume: candidate.search_volume,
      target_page: candidate.target_page,
      source: candidate.source,
      impressions: candidate.impressions,
    })),
  });

  const image = emptyAltImageCandidate({
    url: item.image_url,
    filename: item.filename || '',
    currentAlt: '',
    decorative: Boolean(item.decorative),
    nearbyHeading: item.nearby_heading || '',
    nearbyCaption: item.nearby_caption || '',
    contextBefore: item.context_before || '',
    contextAfter: item.context_after || '',
    contextBeforeChars: Array.from(item.context_before || '').length,
    contextAfterChars: Array.from(item.context_after || '').length,
    localContextLimited: !item.context_before && !item.context_after && !item.nearby_caption,
    imageKey: `blind-${index}`,
    occurrenceIndex: index,
  });

  const quality = evaluateAlt({
    alt: item.alt,
    page,
    image,
    keywordCandidates: candidates,
    siteVocabulary: candidates.map((candidate) => candidate.keyword),
  });

  const hard = quality.issues.filter((issue) => issue.severity === 'hard');
  return {
    index: index + 1,
    image_url: item.image_url,
    alt: item.alt,
    hard_issue_ids: hard.map((issue) => issue.id),
    soft_issue_ids: quality.issues
      .filter((issue) => issue.severity === 'soft')
      .map((issue) => issue.id),
    rules_approvable: hard.length === 0 && (Boolean(item.decorative) || item.alt.trim().length > 0),
    human_decision: item.human_decision || null,
  };
});

const approvable = results.filter((result) => result.rules_approvable);
const failures = results.filter((result) => !result.rules_approvable);
const failureTypes = new Map<string, number>();
for (const failure of failures) {
  for (const id of failure.hard_issue_ids) failureTypes.set(id, (failureTypes.get(id) || 0) + 1);
}

const humanMarked = results.filter((result) => result.human_decision);
const humanApproved = humanMarked.filter((result) => result.human_decision === 'approve');
const humanApprovedByRules = humanApproved.filter((result) => result.rules_approvable);

console.log(`ALT 盲測：${results.length} 張，規則判定可批准 ${approvable.length} 張（門檻 ${minApprovable}/${minItems}）。`);
if (failures.length > 0) {
  console.log('\n不可批准清單：');
  for (const failure of failures) {
    console.log(`- #${failure.index} ${failure.image_url} → ${failure.hard_issue_ids.join(', ')}: ${failure.alt}`);
  }
  console.log('\n失敗類型統計：');
  for (const [id, count] of [...failureTypes.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`- ${id}: ${count}`);
  }
}
if (humanMarked.length > 0) {
  console.log(
    `\n人工標記 ${humanMarked.length} 張，其中人工批准 ${humanApproved.length} 張；規則與人工一致 ${humanApprovedByRules.length} 張。`,
  );
}

const itemCountOk = results.length >= minItems;
const passed = itemCountOk && approvable.length >= minApprovable;
if (!itemCountOk) console.log(`\n未達最少張數：${results.length} < ${minItems}。`);
console.log(passed ? '\nALT 盲測通過。' : '\nALT 盲測未通過，請修正失敗類型後重跑。');
process.exit(passed ? 0 : 1);
