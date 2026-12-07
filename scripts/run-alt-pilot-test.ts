import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzePage, summarizeHtml } from '../src/lib/altPageParser.ts';
import { buildAltPrompt, normalizeAltDraft, parseAltModelJson } from '../src/lib/altPrompt.ts';
import { evaluateAlt } from '../src/lib/altQuality.ts';
import {
  buildAltExportRows,
  toBatchReportCsv,
  toCsv,
  toJson,
  toTsv,
} from '../src/lib/altCsv.ts';
import { hostMatches, normalizeAssetUrl, normalizePageUrl } from '../src/lib/altUrl.ts';
import { isSitemapUrl, parseSitemap } from '../src/lib/altSitemap.ts';
import { auditAltImages } from '../src/lib/altAudit.ts';
import {
  assertPublicHost,
  bytesToBase64,
  isPrivateIpv4,
  sha256Hex,
} from '../supabase/functions/alt-pilot/guard.ts';
import {
  buildImageKey,
  buildSyncIdempotencyKey,
  stableHashHex,
} from '../src/lib/altHash.ts';
import {
  buildKeywordCandidates,
  pickPrimaryKeyword,
  siteVocabulary,
} from '../src/lib/altKeywords.ts';
import {
  classifyHttpStatus,
  classifyNetworkError,
  detectPlatformFromHtml,
  failureClassOf,
  failureSuggestions,
  looksLikeJsShell,
} from '../src/lib/altDiagnostics.ts';
import {
  buildFramerAltInventoryProgram,
  buildFramerAltReadbackProgram,
  buildFramerAltWriteProgram,
  framerPagePathOf,
  matchFramerInventoryImage,
  parseFramerAltInventory,
  parseFramerAltReadback,
  parseFramerAltWriteResult,
} from '../src/lib/altFramerPrograms.ts';
import {
  findHtmlImages,
  preflightShopifyAlt,
  readShopifyAlt,
  replaceHtmlImageAlt,
  writeShopifyAlt,
} from '../supabase/functions/_shared/contentAdapters/shopifyAlt.ts';
import {
  canSyncPreflight,
  formatSyncOutcome,
  hasBaselineConflict,
  jobStatusAfterSync,
  preflightButtonState,
  resolveInitialItemStatus,
  selectPreflightCandidates,
  summarizeSyncItems,
  syncButtonState,
  targetAltOf,
} from '../src/lib/altSync.ts';
import {
  findSiteForUrl,
  normalizePlatform,
  resolveSiteAllowedHosts,
  siteTargetSyncReadiness,
  validateSiteTargetInput,
} from '../src/lib/altSiteTargets.ts';
import { countWords, sliceContextAfter, sliceContextBefore, truncateText } from '../src/lib/altText.ts';
import { formatAltQuota, isAltQuotaExceeded } from '../src/lib/altQuota.ts';
import { normalizeLocalEvidenceList } from '../src/lib/altEvidence.ts';
import { altModelRankMark, pickCurrentModelUsage, rankUsedAltModels } from '../src/lib/altModels.ts';
import { connectedModelMenu, TEXT_LLM_ORDER } from '../src/lib/llmProviderOrder.ts';
import { canManageAltPilot } from '../src/lib/altPermissions.ts';
import { emptyAltImageCandidate } from '../src/lib/altTypes.ts';
import type {
  AltPreflightItem,
  AltSuggestionRow,
  AltSyncItemRow,
  AltSiteTargetRow,
} from '../src/lib/altTypes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readFixture = (name: string) => readFileSync(join(root, 'scripts', 'fixtures', name), 'utf8');

// ---------------------------------------------------------------------------
// 1) Page parser v2：圖片實例、前後 200 字、全頁證據、窗口
// ---------------------------------------------------------------------------
const framerHtml = readFixture('alt-page-framer.html');
const framer = analyzePage(framerHtml, 'https://www.bwteam.com/office-design');

assert.equal(framer.page.title, '香港辦公室設計｜BW Interior 志豐設計工程');
assert.equal(framer.page.lang, 'zh-HK');
assert.equal(framer.page.h1, '香港辦公室設計');
assert.equal(framer.page.canonical, 'https://www.bwteam.com/office-design');
assert.equal(framer.page.h2s.includes('開放式辦公室'), true);
// v2：同 URL 出現兩次是兩個實例，不再被 URL 去重吃掉。
assert.equal(framer.images.length, 7);
assert.equal(framer.imageTotal, 7);
assert.equal(framer.imageElements, 10);
assert.equal(framer.page.imageCount, 7);
assert.equal(framer.page.skippedImageCount, 3);
assert.equal(framer.hasMore, false);

const office01 = framer.images.find((image) => image.url.endsWith('/images/office-01.jpg'));
assert.ok(office01);
assert.equal(office01?.location, 'main');
assert.equal(office01?.nearbyHeading, '開放式辦公室');
assert.equal(office01?.nearbyCaption.includes('中環辦公室項目'), true);
assert.equal(office01?.occurrenceIndex, 0);
assert.match(office01?.imageKey || '', /^ik_[0-9a-f]{24}$/);
assert.equal(office01?.pageEvidenceId, framer.page.evidence?.id);
assert.ok((office01?.contextBefore.length || 0) <= 200);
assert.ok((office01?.contextAfter.length || 0) <= 200);
assert.equal(office01?.contextBeforeChars, Array.from(office01?.contextBefore || '').length);
assert.ok((office01?.localEvidenceIds.length || 0) >= 3);

const office01Duplicate = framer.images[2];
assert.equal(office01Duplicate.url, office01?.url);
assert.notEqual(office01Duplicate.imageKey, office01?.imageKey);
assert.equal(office01Duplicate.currentAlt, '重複的圖片');

const office02 = framer.images.find((image) => image.url.endsWith('/images/office-02.jpg'));
assert.ok(office02);
assert.equal(office02?.currentAlt, '舊的 ALT：辦公室');
assert.equal(office02?.hasAltAttr, true);

const office03 = framer.images.find((image) => image.url.includes('office-03-large.jpg'));
assert.ok(office03);
assert.equal(office03?.resolvedSrcset.includes('office-03-large.jpg'), true);

const deco = framer.images.find((image) => image.url.includes('deco.png'));
assert.ok(deco);
assert.equal(deco?.decorative, true);
assert.equal(deco?.decorativeReason.includes('aria-hidden'), true);

const footerLogo = framer.images.find((image) => image.url.includes('footer-logo.png'));
assert.ok(footerLogo);
assert.equal(footerLogo?.location, 'footer');

assert.equal(framer.images.some((image) => image.url.endsWith('.svg')), false);
assert.equal(framer.images.some((image) => image.url.endsWith('.gif')), false);

// 窗口：offset/limit 不影響實例鍵，且 hasMore 明確。
const windowed = analyzePage(framerHtml, 'https://www.bwteam.com/office-design', {
  imageOffset: 5,
  imageLimit: 2,
});
assert.equal(windowed.images.length, 2);
assert.equal(windowed.hasMore, false);
assert.equal(windowed.imageOffset, 5);
assert.equal(windowed.images[0].imageKey, framer.images[5].imageKey);

const firstWindow = analyzePage(framerHtml, 'https://www.bwteam.com/office-design', {
  imageOffset: 0,
  imageLimit: 3,
});
assert.equal(firstWindow.images.length, 3);
assert.equal(firstWindow.hasMore, true);

// 長頁：局部上下文不足要明確標記，不能把整頁文字當成前文。
const instances = analyzePage(
  readFixture('alt-page-instances.html'),
  'https://example.com/gallery',
);
assert.equal(instances.images.length, 5);
const artworkKeys = instances.images
  .filter((image) => image.url.includes('/media/artwork.jpg'))
  .map((image) => image.imageKey);
assert.equal(artworkKeys.length, 3);
assert.equal(new Set(artworkKeys).size, 3);
assert.equal(instances.images[4].localContextLimited, false);

const isolated = analyzePage(
  `<html lang="zh-HK"><body><div>${'x'.repeat(2200)}</div><img src="/media/isolated.jpg" width="800" height="600"></body></html>`,
  'https://example.com/isolated',
);
assert.equal(isolated.images.length, 1);
assert.equal(isolated.images[0].localContextLimited, true);
assert.equal(isolated.images[0].contextBeforeChars, 0);
assert.equal(isolated.images[0].localEvidence.length, 0);

const wordpress = analyzePage(
  readFixture('alt-page-wordpress.html'),
  'https://winepassions.com/events/',
);
assert.equal(wordpress.page.lang, 'en');
assert.equal(wordpress.page.h1, 'Wine Tasting Events in Hong Kong');
assert.equal(wordpress.images.length, 3);
const lazyImage = wordpress.images.find((image) => image.url.endsWith('/media/venue.jpg'));
assert.ok(lazyImage);

// 頁首／頁尾的導覽與版權文字不進全頁語意分析，但仍可當圖片的局部上下文。
const chromeHtml = `<!doctype html><html lang="zh-HK"><body>
  <header><h1>選單</h1><p>首頁 關於我們 聯絡我們 版權所有不得轉載</p></header>
  <main><h1>真正的主標題</h1><p>主內容段落，描述這個頁面真正的主題與服務內容。</p>
    <img src="/media/main.jpg" alt="" width="800" height="600"></main>
  <footer><p>地址：香港中環 電話：1234 5678 傳真：8765 4321</p></footer>
</body></html>`;
const chrome = analyzePage(chromeHtml, 'https://example.com/chrome');
assert.equal(chrome.page.h1, '真正的主標題');
assert.equal(chrome.page.paragraphs.length, 1);
assert.equal(chrome.page.paragraphs[0].includes('主內容段落'), true);
assert.equal(chrome.images[0].location, 'main');
assert.equal(chrome.images[0].contextBefore.includes('主內容段落'), true);

// JS 空殼偵測
const shellHtml = readFixture('alt-page-js-shell.html');
const shellProbe = summarizeHtml(shellHtml);
const shell = looksLikeJsShell({
  html: shellHtml,
  textChars: shellProbe.textChars,
  imageElements: shellProbe.imageElements,
  paragraphCount: shellProbe.paragraphCount,
  headingCount: shellProbe.headingCount,
});
assert.equal(shell.isShell, true);
assert.equal(shell.reasons.length >= 1, true);
assert.equal(
  looksLikeJsShell({ textChars: 1200, imageElements: 3, paragraphCount: 2, headingCount: 1 }).isShell,
  false,
);

// ---------------------------------------------------------------------------
// 2) Prompt v2：證據 IDs、關鍵詞候選、uncertainties
// ---------------------------------------------------------------------------
const candidates = buildKeywordCandidates({
  siteId: 'site-bw',
  pageUrl: 'https://www.bwteam.com/office-design',
  canonicalUrl: 'https://www.bwteam.com/office-design/',
  keywords: [
    {
      keyword: '辦公室設計',
      level: 'level_1',
      search_volume: 2400,
      target_page: '/office-design',
      source: 'manual',
      impressions: 12000,
    },
    {
      keyword: '香港裝修公司',
      level: 'level_2',
      search_volume: 8000,
      target_page: null,
      source: 'gsc',
      impressions: 3000,
    },
    {
      keyword: '辦公室設計',
      level: 'level_1',
      search_volume: 2400,
      target_page: '/office-design',
      source: 'manual',
      impressions: 12000,
    },
  ],
});
assert.equal(candidates.length, 2);
assert.equal(candidates[0].keyword, '辦公室設計');
assert.equal(candidates[0].match, 'canonical_exact');
assert.equal(candidates[0].search_volume, 2400);
assert.equal(candidates[0].impressions, 12000);
assert.equal(candidates[1].source, 'gsc');
assert.equal(candidates[1].match, 'site_related');
assert.equal(pickPrimaryKeyword(candidates), '辦公室設計');
assert.equal(siteVocabulary(candidates).length, 2);
assert.equal(new Set(candidates.map((candidate) => candidate.id)).size, 2);

const prompt = buildAltPrompt({
  page: framer.page,
  image: office01!,
  keywordCandidates: candidates,
  pageEvidence: framer.page.evidence,
  localEvidence: office01!.localEvidence,
  existingAlts: ['淺木色開放式辦公室'],
});
assert.equal(prompt.system.includes('只輸出 JSON'), true);
assert.equal(prompt.system.includes('used_local_evidence_ids'), true);
assert.equal(prompt.user.includes('香港辦公室設計'), true);
assert.equal(prompt.user.includes('辦公室設計'), true);
assert.equal(prompt.user.includes('office 01'), true);
assert.equal(prompt.user.includes(candidates[0].id), true);
assert.equal(prompt.user.includes(framer.page.evidence!.id), true);
assert.equal(prompt.user.includes('圖片前文'), true);
assert.equal(prompt.user.includes('圖片後文'), true);
// v2.1：頁面正文摘要要一起餵給模型，不能只有章節摘要。
assert.equal(prompt.user.includes('## 頁面文字摘要'), true);
assert.equal(prompt.user.includes('淺木色地台配合落地玻璃'), true);
assert.equal(prompt.user.includes('## 局部證據'), true);

// 由 DB／客戶端帶回的 local evidence：保留有效 ID、補回失效 ID、去重與截斷。
const restoredEvidence = normalizeLocalEvidenceList(
  [
    { id: 'le_keep1230', kind: 'heading', text: '開放式辦公室', chars: 6 },
    { kind: 'caption', text: '中環辦公室項目：開放式工作區', chars: 14 },
    { id: 'bad-id', kind: 'paragraph', text: '中環辦公室項目：開放式工作區', chars: 14 },
    { kind: 'unknown_kind', text: '  多餘空白   的文字  ' },
    { kind: 'paragraph', text: '   ' },
    { kind: 'preceding_text', text: '前文' },
  ],
  'ik_test',
);
assert.equal(restoredEvidence.length, 5);
assert.equal(restoredEvidence[0].id, 'le_keep1230');
assert.equal(restoredEvidence[0].kind, 'heading');
assert.equal(restoredEvidence[1].kind, 'caption');
// 無效 ID 會用穩定雜湊補回
assert.match(restoredEvidence[2].id, /^le_[0-9a-f]+2$/);
assert.equal(restoredEvidence[2].kind, 'paragraph');
// 未知 kind 收斂成 paragraph；多餘空白正規化、空白項目丟棄
assert.equal(restoredEvidence[3].kind, 'paragraph');
assert.equal(restoredEvidence[3].text, '多餘空白 的文字');
assert.equal(restoredEvidence[4].kind, 'preceding_text');
assert.equal(normalizeLocalEvidenceList(null, 'ik_test').length, 0);
assert.equal(normalizeLocalEvidenceList([], 'ik_test').length, 0);

const draft = parseAltModelJson(
  '```json\n{"alt":"淺木色開放式辦公室，設計師在落地窗前討論平面圖","short_alt":"淺木色開放式辦公室","alternatives":["設計師在窗邊討論平面圖"],"rationale":"以材質與動作描述畫面。","confidence":0.86,"risk":"low","decorative":false,"issues":[],"used_local_evidence_ids":["le_abc1230"],"used_page_evidence":"pe_x","used_keyword_candidate_ids":["kw_abc123"],"uncertainties":["不確定窗外的樓層"]}\n```',
);
assert.equal(draft.decorative, false);
assert.equal(draft.alternatives.length, 1);
assert.equal(draft.confidence, 0.86);
assert.deepEqual(draft.used_local_evidence_ids, ['le_abc1230']);
assert.equal(draft.used_page_evidence, 'pe_x');
assert.deepEqual(draft.used_keyword_candidate_ids, ['kw_abc123']);
assert.deepEqual(draft.uncertainties, ['不確定窗外的樓層']);

const decorativeDraft = normalizeAltDraft({
  alt: '不應保留',
  decorative: true,
  confidence: 2,
});
assert.equal(decorativeDraft.alt, '');
assert.equal(decorativeDraft.short_alt, '');
assert.equal(decorativeDraft.confidence, 1);

assert.throws(() => parseAltModelJson('不是 JSON'), /JSON/);

// ---------------------------------------------------------------------------
// 3) Quality rules v2
// ---------------------------------------------------------------------------
const good = evaluateAlt({
  alt: '淺木色開放式辦公室，設計師在落地窗前討論平面圖',
  page: framer.page,
  image: office01!,
  keyword: '辦公室設計',
  existingAlts: [],
  keywordCandidates: candidates,
  siteVocabulary: ['辦公室設計', '香港裝修公司'],
  pageEvidence: framer.page.evidence,
  localEvidenceIds: office01!.localEvidenceIds,
  draft: {
    used_local_evidence_ids: office01!.localEvidenceIds.slice(0, 1),
    used_page_evidence: framer.page.evidence!.id,
    used_keyword_candidate_ids: [candidates[0].id],
  },
});
assert.equal(good.issues.filter((issue) => issue.severity === 'hard').length, 0);
assert.equal(good.risk, 'low');

const empty = evaluateAlt({ alt: '', page: framer.page, image: office01! });
assert.equal(empty.issues.some((issue) => issue.id === 'empty' && issue.severity === 'hard'), true);
assert.equal(empty.risk, 'high');

const decorative = evaluateAlt({
  alt: '',
  page: framer.page,
  image: deco!,
  decorative: true,
});
assert.equal(decorative.issues.length, 0);
assert.equal(decorative.risk, 'low');

const decorativeUnverified = evaluateAlt({
  alt: '',
  page: framer.page,
  image: office01!,
  decorative: true,
});
assert.equal(
  decorativeUnverified.issues.some((issue) => issue.id === 'decorative_unverified'),
  true,
);

const duplicate = evaluateAlt({
  alt: '淺木色開放式辦公室，設計師在落地窗前討論平面圖',
  page: framer.page,
  image: office01!,
  existingAlts: ['淺木色開放式辦公室，設計師在落地窗前討論平面圖'],
});
assert.equal(duplicate.issues.some((issue) => issue.id === 'duplicate'), true);

const stuffing = evaluateAlt({
  alt: '辦公室設計推薦：香港辦公室設計公司',
  page: framer.page,
  image: office01!,
  keyword: '辦公室設計',
});
assert.equal(stuffing.issues.some((issue) => issue.id === 'keyword_stuffing'), true);

const multiKeywordStuffing = evaluateAlt({
  alt: '辦公室設計與香港裝修公司與商業空間設計',
  page: framer.page,
  image: office01!,
  keywordCandidates: [
    { id: 'kw_1', keyword: '辦公室設計' },
    { id: 'kw_2', keyword: '香港裝修公司' },
    { id: 'kw_3', keyword: '商業空間設計' },
  ],
});
assert.equal(multiKeywordStuffing.issues.some((issue) => issue.id === 'keyword_stuffing'), true);

const offCandidate = evaluateAlt({
  alt: '淺木色辦公室，適合香港裝修公司',
  page: framer.page,
  image: office01!,
  siteVocabulary: ['香港裝修公司', '辦公室設計'],
  keywordCandidates: [{ id: 'kw_1', keyword: '辦公室設計' }],
});
assert.equal(offCandidate.issues.some((issue) => issue.id === 'off_candidate_keyword'), true);

const tooLong = evaluateAlt({ alt: '辦'.repeat(126), page: framer.page, image: office01! });
assert.equal(tooLong.issues.some((issue) => issue.id === 'too_long'), true);

const generic = evaluateAlt({ alt: '圖片：香港辦公室設計', page: framer.page, image: office01! });
assert.equal(generic.issues.some((issue) => issue.id === 'generic_prefix'), true);

const genericAlone = evaluateAlt({ alt: 'LOGO', page: framer.page, image: office01! });
assert.equal(genericAlone.issues.some((issue) => issue.id === 'generic_alt'), true);

const linkPhrase = evaluateAlt({ alt: '了解更多', page: framer.page, image: office01! });
assert.equal(linkPhrase.issues.some((issue) => issue.id === 'link_phrase'), true);

const visionDependent = evaluateAlt({
  alt: '如上圖所示，設計師正在討論平面圖',
  page: framer.page,
  image: office01!,
});
assert.equal(visionDependent.issues.some((issue) => issue.id === 'not_self_contained'), true);

const repetition = evaluateAlt({
  alt: '落地窗前的設計師與落地窗前的平面圖',
  page: framer.page,
  image: office01!,
});
assert.equal(repetition.issues.some((issue) => issue.id === 'repetition'), true);

const unknownEvidence = evaluateAlt({
  alt: '淺木色開放式辦公室，設計師在落地窗前討論平面圖',
  page: framer.page,
  image: office01!,
  localEvidenceIds: ['le_known1'],
  pageEvidence: framer.page.evidence,
  draft: {
    used_local_evidence_ids: ['le_unknown'],
    used_page_evidence: 'pe_wrong',
    used_keyword_candidate_ids: ['kw_missing'],
  },
  keywordCandidates: [{ id: 'kw_1', keyword: '辦公室設計' }],
});
assert.equal(unknownEvidence.issues.some((issue) => issue.id === 'unknown_evidence_id'), true);
assert.equal(unknownEvidence.issues.some((issue) => issue.id === 'page_evidence_mismatch'), true);
assert.equal(unknownEvidence.issues.some((issue) => issue.id === 'unknown_keyword_id'), true);

const englishPageChineseAlt = evaluateAlt({
  alt: '專業的葡萄酒品鑑活動，侍酒師為客人倒酒',
  page: wordpress.page,
  image: wordpress.images[0],
});
assert.equal(
  englishPageChineseAlt.issues.some((issue) => issue.id === 'language_mismatch'),
  true,
);

// ---------------------------------------------------------------------------
// 4) Export
// ---------------------------------------------------------------------------
const suggestion: AltSuggestionRow = {
  id: 's1',
  run_id: 'r1',
  image_url: 'https://example.com/a.jpg',
  image_host: 'example.com',
  image_hash: null,
  filename: 'a',
  location: 'main',
  current_alt: '舊',
  context_excerpt: '',
  suggested_alt: '淺木色辦公室，"落地窗"',
  short_alt: '淺木色辦公室',
  alternatives: [],
  rationale: 'r',
  keyword: '辦公室',
  confidence: 0.9,
  risk: 'low',
  issues: [],
  decorative: false,
  provider: 'gemini',
  status: 'approved',
  final_alt: null,
  reviewed_by: null,
  reviewed_at: null,
  created_at: '2026-11-25T00:00:00.000Z',
  updated_at: '2026-11-25T00:00:00.000Z',
  image_key: 'ik_test',
  occurrence_index: 0,
  dom_path: 'body>main>img:nth(1)',
  resolved_srcset: '',
  source_attributes: {},
  context_before: '前文',
  context_after: '後文',
  context_before_chars: 2,
  context_after_chars: 2,
  local_evidence: [],
  page_evidence: null,
  keyword_candidates: [],
  decorative_reason: '',
  platform_mapping_status: 'mapped',
  used_local_evidence_ids: [],
  used_keyword_candidate_ids: [],
  uncertainties: [],
  external_object_id: '',
  mapping_method: '',
  baseline_hash: '',
  sync_status: 'unsynced',
  synced_at: null,
};

const rows = buildAltExportRows({ page_url: 'https://example.com/page' }, [suggestion]);
assert.equal(rows.length, 1);
const csv = toCsv(rows);
assert.equal(csv.startsWith('\uFEFF'), true);
assert.equal(csv.includes('"淺木色辦公室，""落地窗"""'), true);
const json = JSON.parse(toJson({ page_url: 'https://example.com/page' }, rows));
assert.equal(json.items[0].alt, '淺木色辦公室，"落地窗"');
assert.equal(toTsv(rows), 'a\t淺木色辦公室，"落地窗"');

// ---------------------------------------------------------------------------
// 5) URL helpers
// ---------------------------------------------------------------------------
assert.equal(normalizePageUrl('example.com/a#b'), 'https://example.com/a');
assert.equal(normalizePageUrl('/about', 'https://www.bwteam.com/'), 'https://www.bwteam.com/about');
assert.throws(() => normalizePageUrl('javascript:alert(1)'), /http/);
assert.equal(hostMatches('blog.example.com', 'example.com'), true);
assert.equal(hostMatches('example.com.evil.com', 'example.com'), false);
assert.equal(hostMatches('www.example.com', 'example.com'), true);
assert.equal(
  normalizeAssetUrl('https://CDN.Example.com/a/b.jpg?v=2#x'),
  'cdn.example.com/a/b.jpg',
);
assert.equal(
  normalizeAssetUrl('https://cdn.example.com/a/b.jpg'),
  normalizeAssetUrl('https://www.cdn.example.com/a/b.jpg?scale-down-to=512'),
);

// ---------------------------------------------------------------------------
// 5b) Sitemap parser
// ---------------------------------------------------------------------------
const urlset = parseSitemap(
  '<?xml version="1.0"?><urlset><url><loc>https://example.com/a</loc></url><url><loc>/b</loc></url><url><loc>https://example.com/a</loc></url></urlset>',
  'https://example.com/',
);
assert.equal(urlset.kind, 'urlset');
assert.deepEqual(urlset.urls, ['https://example.com/a', 'https://example.com/b']);

const index = parseSitemap(
  '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://example.com/sitemap-1.xml</loc></sitemap><sitemap><loc>https://example.com/sitemap-2.xml</loc></sitemap></sitemapindex>',
  'https://example.com/',
);
assert.equal(index.kind, 'sitemapindex');
assert.equal(index.urls.length, 2);

const entities = parseSitemap(
  '<urlset><url><loc>https://example.com/a?x=1&amp;y=2</loc></url></urlset>',
  'https://example.com/',
);
assert.equal(entities.urls[0], 'https://example.com/a?x=1&y=2');

const cdata = parseSitemap(
  '<urlset><url><loc><![CDATA[https://example.com/cdata]]></loc></url></urlset>',
  'https://example.com/',
);
assert.equal(cdata.urls[0], 'https://example.com/cdata');
assert.equal(isSitemapUrl('https://example.com/sitemap.xml'), true);
assert.equal(isSitemapUrl('https://example.com/sitemap.xml.gz'), true);
assert.equal(isSitemapUrl('https://example.com/page'), false);

const invalidEntity = parseSitemap(
  '<urlset><url><loc>https://example.com/a&#999999;</loc></url></urlset>',
  'https://example.com/',
);
assert.equal(invalidEntity.urls.length, 1);

// ---------------------------------------------------------------------------
// 5c) Audit summary（v2：重複 URL 也算一個實例）
// ---------------------------------------------------------------------------
const audit = auditAltImages(framer.images);
assert.equal(audit.imageCount, 7);
assert.equal(audit.missing, 1);
assert.equal(audit.decorative, 2);
assert.equal(audit.duplicates, 0);
assert.equal(audit.currentAlts.length, 5);

const batchCsv = toBatchReportCsv([
  {
    page_url: 'https://example.com/a',
    title: 'A "quoted" page',
    image_count: 3,
    missing: 1,
    duplicates: 0,
    too_long: 0,
    decorative: 1,
  },
]);
assert.equal(batchCsv.startsWith('\uFEFF'), true);
assert.equal(batchCsv.includes('page_url,title,image_count,missing,duplicates,too_long,decorative'), true);
assert.equal(batchCsv.includes('"A ""quoted"" page"'), true);

// ---------------------------------------------------------------------------
// 6) Text helpers
// ---------------------------------------------------------------------------
assert.equal(countWords('香港辦公室 design studio'), 7);
assert.equal(countWords('香港辦公室'), 5);
assert.equal(truncateText('abcdef', 4), 'abc…');

const before = sliceContextBefore(`prefix ${'a'.repeat(400)} 尾巴文字`, 200);
assert.ok(before.chars <= 200);
assert.equal(before.chars, Array.from(before.text).length);
const after = sliceContextAfter(`${'b'.repeat(400)} suffix words here`, 200);
assert.ok(after.chars <= 200);
assert.equal(after.text.endsWith(' '), false);
// 英文不可從半個單詞開始
const wordBoundary = sliceContextBefore(`${'x'.repeat(250)} hello world`, 6);
assert.equal(wordBoundary.text.startsWith('o'), false);

// ---------------------------------------------------------------------------
// 7) SSRF guard helpers
// ---------------------------------------------------------------------------
assert.equal(isPrivateIpv4('127.0.0.1'), true);
assert.equal(isPrivateIpv4('10.0.0.1'), true);
assert.equal(isPrivateIpv4('192.168.1.1'), true);
assert.equal(isPrivateIpv4('8.8.8.8'), false);
assert.throws(() => assertPublicHost('localhost'), /localhost/);
assert.throws(() => assertPublicHost('127.0.0.1'), /內網/);
assert.equal(bytesToBase64(new Uint8Array([104, 105])), 'aGk=');
assert.equal((await sha256Hex(new Uint8Array([104, 105]))).length, 64);

// ---------------------------------------------------------------------------
// 8) Quota: 0 = unlimited
// ---------------------------------------------------------------------------
assert.equal(isAltQuotaExceeded(9999, 0), false);
assert.equal(isAltQuotaExceeded(49, 50), false);
assert.equal(isAltQuotaExceeded(50, 50), true);
assert.equal(formatAltQuota(12, 0), '12');
assert.equal(formatAltQuota(12, 50), '12/50');

// ---------------------------------------------------------------------------
// 9) Delete permission
// ---------------------------------------------------------------------------
assert.equal(canManageAltPilot('management'), true);
assert.equal(canManageAltPilot('super_admin'), true);
assert.equal(canManageAltPilot('system_dev'), true);
assert.equal(canManageAltPilot('designer'), false);
assert.equal(canManageAltPilot(null), false);

// ---------------------------------------------------------------------------
// 10) 實際使用的模型
// ---------------------------------------------------------------------------
assert.deepEqual([...TEXT_LLM_ORDER], ['grok', 'gemini']);
assert.equal(altModelRankMark(1), '①');
assert.equal(altModelRankMark(2), '②');
assert.equal(altModelRankMark(3), '③');
const ranked = rankUsedAltModels([
  { model: ' grok-4.7 ', createdAt: '2026-11-27T01:00:00.000Z' },
  { model: 'grok-4.7', createdAt: '2026-11-27T01:05:00.000Z' },
  { model: 'deepseek-v4.1-flash', createdAt: '2026-11-27T02:00:00.000Z' },
  { model: '', createdAt: '2026-11-27T03:00:00.000Z' },
]);
assert.equal(ranked.lastModel, 'deepseek-v4.1-flash');
assert.deepEqual(
  ranked.models.map((item) => `${item.model} ${item.mark}`),
  ['grok-4.7 ①', 'deepseek-v4.1-flash ②'],
);
assert.equal(rankUsedAltModels([]).lastModel, null);

const older = { model: 'gemini-2.5-flash', createdAt: '2026-11-01T00:00:00.000Z', runId: 'old' };
const latestGrok = { model: 'grok-4.7', createdAt: '2026-11-27T03:00:00.000Z', runId: 'new' };
const latestDeepseek = { model: 'deepseek-v4.1-flash', createdAt: '2026-11-27T04:00:00.000Z', runId: 'new' };
const recent = [latestDeepseek, latestGrok, older];
assert.deepEqual(
  pickCurrentModelUsage('empty-run', [], recent).map((item) => item.model),
  ['deepseek-v4.1-flash', 'grok-4.7'],
);
assert.deepEqual(
  pickCurrentModelUsage('old', [older], recent).map((item) => item.model),
  ['gemini-2.5-flash'],
);
assert.deepEqual(pickCurrentModelUsage(null, [], []), []);
const backToFirst = rankUsedAltModels([
  { model: 'grok-4.7', createdAt: '2026-11-27T01:00:00.000Z' },
  { model: 'deepseek-v4.1-flash', createdAt: '2026-11-27T02:00:00.000Z' },
  { model: 'grok-4.7', createdAt: '2026-11-27T03:00:00.000Z' },
]);
assert.equal(backToFirst.lastModel, 'grok-4.7');
assert.deepEqual(backToFirst.models.map((item) => item.mark), ['①', '②']);
const menu = connectedModelMenu([
  { model: 'grok-4.7', createdAt: '2026-11-27T01:00:00.000Z' },
  { model: 'gemini-2.5-flash', createdAt: '2026-11-27T02:00:00.000Z' },
]);
assert.deepEqual(
  menu.items.map((item) => `${item.label}:${item.muted ? 'gray' : 'on'}`),
  ['grok-4.7:gray', 'gemini-2.5-flash:on'],
);
assert.deepEqual(connectedModelMenu([]).items.map((item) => item.muted), [true, true]);

// ---------------------------------------------------------------------------
// 11) 穩定雜湊與圖片實例鍵
// ---------------------------------------------------------------------------
assert.equal(stableHashHex('abc'), stableHashHex('abc'));
assert.equal(stableHashHex('abc').length, 32);
assert.notEqual(stableHashHex('abc'), stableHashHex('abd'));
assert.notEqual(
  buildImageKey('https://example.com/p', 'https://cdn.example.com/a.jpg', 0),
  buildImageKey('https://example.com/p', 'https://cdn.example.com/a.jpg', 1),
);
assert.equal(buildImageKey('https://example.com/p', 'https://cdn.example.com/a.jpg', 0).length, 27);
assert.notEqual(
  buildSyncIdempotencyKey({ pageUrl: 'p', imageKey: 'ik_a', targetAlt: 'x' }),
  buildSyncIdempotencyKey({ pageUrl: 'p', imageKey: 'ik_a', targetAlt: 'y' }),
);

// ---------------------------------------------------------------------------
// 12) 診斷分類
// ---------------------------------------------------------------------------
assert.equal(classifyHttpStatus(403), 'UPSTREAM_FORBIDDEN');
assert.equal(classifyHttpStatus(404), 'UPSTREAM_NOT_FOUND');
assert.equal(classifyHttpStatus(429), 'UPSTREAM_RATE_LIMITED');
assert.equal(classifyHttpStatus(502), 'UPSTREAM_UNAVAILABLE');
assert.equal(classifyNetworkError('getaddrinfo ENOTFOUND example.com'), 'DNS_OR_TLS_ERROR');
assert.equal(classifyNetworkError('TLS handshake failed'), 'DNS_OR_TLS_ERROR');
assert.equal(classifyNetworkError('The operation was aborted due to timeout'), 'TIMEOUT');
assert.equal(failureClassOf('REDIRECT_HOST_NOT_ALLOWED'), 'redirect');
assert.equal(failureClassOf('HTML_TOO_LARGE'), 'size');
assert.equal(failureClassOf('JS_RENDER_REQUIRED'), 'render');
assert.equal(failureClassOf(''), 'none');
assert.ok(failureSuggestions('HOST_NOT_ALLOWED', { host: 'example.com' }).length > 0);
assert.ok(failureSuggestions('JS_RENDER_REQUIRED').join(' ').includes('ALT_RENDERER_URL'));

const platform = detectPlatformFromHtml(
  '<html><body><img src="https://framerusercontent.com/images/a.png"></body></html>',
  'https://example.com/',
);
assert.equal(platform.platform, 'framer');
assert.equal(
  detectPlatformFromHtml('<html><body><img src="https://cdn.shopify.com/a.jpg"></body></html>').platform,
  'shopify',
);
assert.equal(
  detectPlatformFromHtml('<html><body><img src="/wp-content/a.jpg"></body></html>').platform,
  'wordpress',
);
assert.equal(detectPlatformFromHtml('<html><body>plain</body></html>').platform, 'unknown');

// ---------------------------------------------------------------------------
// 13) 站點 target
// ---------------------------------------------------------------------------
assert.equal(normalizePlatform('Framer'), 'framer');
assert.equal(normalizePlatform('next.js'), 'next_custom');
assert.equal(normalizePlatform('unknown-platform'), 'unknown');

const hosts = resolveSiteAllowedHosts({
  target: { allowed_hosts: ['bwdesign.asia', 'www.bwteam.com'], canonical_url: 'https://www.bwteam.com/' },
  siteDomain: 'bwteam.com',
  envHosts: ['internal.example'],
});
assert.deepEqual(hosts.sort(), ['bwdesign.asia', 'bwteam.com', 'internal.example']);
assert.equal(hosts.includes('www.bwteam.com'), false);

const validation = validateSiteTargetInput({
  canonical_url: 'https://example.com',
  allowed_hosts: ['example.com', '*.example.org'],
  platform: 'framer',
  framer_project_url: 'https://framer.com/projects/abc',
});
assert.equal(validation.ok, false);
assert.equal(validation.errors.some((error) => error.includes('萬用字元')), true);

const goodValidation = validateSiteTargetInput({
  canonical_url: 'example.com',
  allowed_hosts: ['example.com'],
  platform: 'framer',
  framer_project_id: 'abc',
  framer_project_url: 'https://framer.com/projects/abc',
});
assert.equal(goodValidation.ok, true);
assert.deepEqual(goodValidation.target.allowed_hosts, ['example.com']);

// URL → 站點解析：貼任何已登記站點的 URL 都應對應到它，不受下拉選單影響。
const siteDirectory = [
  { id: 'ws1', websiteName: 'BW', domainUrl: 'https://www.bwteam.com/' },
  { id: 'ws8', websiteName: 'BW Office', domainUrl: 'https://brandingworks-office.com/' },
  { id: 'ws50', websiteName: 'Sub', domainUrl: 'https://shop.brandingworks-office.com/' },
  { id: 'ws60', websiteName: 'No domain', domainUrl: null as unknown as string },
];
assert.equal(findSiteForUrl(siteDirectory, 'https://www.bwteam.com/office-design')?.id, 'ws1');
assert.equal(findSiteForUrl(siteDirectory, 'https://brandingworks-office.com/page')?.id, 'ws8');
// 取最長網域：子網域站點優先於主網域
assert.equal(findSiteForUrl(siteDirectory, 'https://shop.brandingworks-office.com/x')?.id, 'ws50');
assert.equal(findSiteForUrl(siteDirectory, 'https://unknown.example.com/'), null);
assert.equal(findSiteForUrl(siteDirectory, 'not a url'), null);
assert.equal(findSiteForUrl([], 'https://www.bwteam.com/'), null);

const targetRow: AltSiteTargetRow = {
  id: 'target-1',
  site_id: 'site-1',
  canonical_url: 'https://example.com',
  allowed_hosts: ['example.com'],
  platform: 'framer',
  framer_project_id: 'abc',
  framer_project_url: 'https://framer.com/projects/abc',
  shopify_shop_domain: '',
  sync_enabled: true,
  framer_publish_enabled: false,
  notes: '',
  created_at: '',
  updated_at: '',
};
assert.equal(siteTargetSyncReadiness(targetRow).ready, true);
assert.equal(siteTargetSyncReadiness({ ...targetRow, sync_enabled: false }).ready, false);
assert.equal(siteTargetSyncReadiness({ ...targetRow, framer_project_id: '', framer_project_url: '' }).ready, false);
assert.equal(siteTargetSyncReadiness(null).ready, false);

// ---------------------------------------------------------------------------
// 14) 同步判斷（純函式）
// ---------------------------------------------------------------------------
assert.equal(targetAltOf(suggestion), '淺木色辦公室，"落地窗"');
assert.equal(hasBaselineConflict({ beforeAlt: '舊', platformCurrentAlt: '舊' }), false);
assert.equal(hasBaselineConflict({ beforeAlt: '舊', platformCurrentAlt: '新' }), true);
assert.equal(
  hasBaselineConflict({ beforeAlt: '舊', platformCurrentAlt: '新', mappingStatus: 'unsupported' }),
  false,
);
assert.equal(
  resolveInitialItemStatus({ mappingStatus: 'mapped', beforeAlt: '舊', platformCurrentAlt: '舊' }),
  'ready',
);
assert.equal(
  resolveInitialItemStatus({ mappingStatus: 'mapped', beforeAlt: '舊', platformCurrentAlt: '新' }),
  'conflict',
);
assert.equal(
  resolveInitialItemStatus({ mappingStatus: 'unsupported', beforeAlt: '', platformCurrentAlt: '' }),
  'unsupported',
);
assert.equal(
  resolveInitialItemStatus({ mappingStatus: 'ambiguous', beforeAlt: '', platformCurrentAlt: '' }),
  'unsupported',
);

const preflightItem = (overrides: Partial<AltPreflightItem> = {}): AltPreflightItem => ({
  suggestion_id: 's1',
  image_key: 'ik_1',
  image_url: 'https://example.com/a.jpg',
  filename: 'a',
  location: 'main',
  after_alt: '新 ALT',
  before_alt: '舊',
  platform_current_alt: '舊',
  mapping_method: 'framer_node_background_image',
  mapping_status: 'mapped',
  mapping_note: '',
  external_object_id: 'node-1',
  baseline_hash: 'h',
  status: 'ready',
  conflict_reason: '',
  ...overrides,
});

const preflight = {
  job_id: 'job-1',
  site_target_id: 'target-1',
  platform: 'framer' as const,
  page_url: 'https://example.com/page',
  publish_required: true,
  publish_status: 'pending' as const,
  summary: {
    total: 3,
    ready: 1,
    conflict: 1,
    unsupported: 1,
    succeeded: 0,
    failed: 0,
    pending: 0,
  },
  items: [preflightItem()],
  blockers: [],
  warnings: [],
  can_sync: true,
};
assert.equal(canSyncPreflight(preflight), true);
assert.equal(canSyncPreflight({ ...preflight, can_sync: false }), false);

assert.equal(
  preflightButtonState({
    approvedCount: 0,
    targetReady: true,
    targetReasons: [],
    platform: 'framer',
    busy: false,
  }).enabled,
  false,
);
assert.equal(
  preflightButtonState({
    approvedCount: 2,
    targetReady: false,
    targetReasons: ['站點尚未開啟同步'],
    platform: 'framer',
    busy: false,
  }).reason,
  '站點尚未開啟同步',
);
assert.equal(
  preflightButtonState({
    approvedCount: 2,
    targetReady: true,
    targetReasons: [],
    platform: 'wordpress',
    busy: false,
  }).enabled,
  false,
);
assert.equal(
  preflightButtonState({
    approvedCount: 2,
    targetReady: true,
    targetReasons: [],
    platform: 'framer',
    busy: false,
  }).enabled,
  true,
);
assert.equal(syncButtonState({ preflight: null, alreadySucceeded: false, busy: false }).enabled, false);
assert.equal(
  syncButtonState({ preflight, alreadySucceeded: false, busy: false }).enabled,
  true,
);
assert.equal(
  syncButtonState({ preflight, alreadySucceeded: true, busy: false }).enabled,
  false,
);

assert.equal(
  jobStatusAfterSync({
    summary: { total: 1, ready: 0, conflict: 0, unsupported: 0, succeeded: 1, failed: 0, pending: 0 },
    publishStatus: 'published',
    publishRequired: true,
  }),
  'succeeded',
);
assert.equal(
  jobStatusAfterSync({
    summary: { total: 2, ready: 0, conflict: 1, unsupported: 0, succeeded: 1, failed: 0, pending: 0 },
    publishStatus: 'published',
    publishRequired: true,
  }),
  'partial',
);
assert.equal(
  jobStatusAfterSync({
    summary: { total: 1, ready: 0, conflict: 0, unsupported: 0, succeeded: 1, failed: 0, pending: 0 },
    publishStatus: 'failed',
    publishRequired: true,
  }),
  'partial',
);
assert.equal(
  jobStatusAfterSync({
    summary: { total: 1, ready: 0, conflict: 0, unsupported: 0, succeeded: 0, failed: 1, pending: 0 },
    publishStatus: 'published',
    publishRequired: true,
  }),
  'failed',
);
assert.equal(
  formatSyncOutcome({
    status: 'partial',
    summary: { total: 2, ready: 0, conflict: 1, unsupported: 0, succeeded: 1, failed: 0, pending: 0 },
    publishStatus: 'published',
  }).includes('衝突 1'),
  true,
);

const selection = selectPreflightCandidates([
  { ...suggestion, id: 'a', status: 'approved', platform_mapping_status: 'unmapped' },
  { ...suggestion, id: 'b', status: 'pending' },
  // 映射狀態是 preflight 的產物，不應在挑選階段就被排除（要顯示不支援原因）。
  { ...suggestion, id: 'c', status: 'approved', platform_mapping_status: 'ambiguous' },
  { ...suggestion, id: 'd', status: 'approved', suggested_alt: '', final_alt: '' },
]);
assert.equal(selection.candidates.length, 2);
assert.equal(selection.candidates.map((item) => item.id).join(','), 'a,c');
assert.equal(selection.excluded.length, 2);

const hardIssueExclusion = selectPreflightCandidates([
  {
    ...suggestion,
    id: 'e',
    status: 'approved',
    issues: [{ id: 'too_long', severity: 'hard', message: '超過 125 字元' }],
  },
]);
assert.equal(hardIssueExclusion.candidates.length, 0);
assert.equal(hardIssueExclusion.excluded[0].reason.includes('硬性品質問題'), true);

const syncItem = (overrides: Partial<AltSyncItemRow> = {}): AltSyncItemRow => ({
  id: 'item-1',
  job_id: 'job-1',
  suggestion_id: 's1',
  run_id: 'r1',
  image_key: 'ik_1',
  image_url: 'https://example.com/a.jpg',
  external_object_id: 'node-1',
  external_object_type: 'FrameNode',
  mapping_method: 'framer_node_background_image',
  mapping_status: 'mapped',
  mapping_note: '',
  baseline_hash: 'h',
  before_alt: '舊',
  after_alt: '新',
  platform_current_alt: '舊',
  node_index: 0,
  status: 'ready',
  error_code: '',
  error_message: '',
  attempt_count: 0,
  idempotency_key: 'k',
  readback_alt: '',
  readback_status: 'unverified',
  readback_at: null,
  public_verify_status: 'unverified',
  public_verify_alt: '',
  public_verified_at: null,
  created_at: '',
  updated_at: '',
  ...overrides,
});
const summary = summarizeSyncItems([
  syncItem(),
  syncItem({ id: 'item-2', status: 'conflict' }),
  syncItem({ id: 'item-3', status: 'unsupported' }),
  syncItem({ id: 'item-4', status: 'succeeded' }),
  syncItem({ id: 'item-5', status: 'failed' }),
]);
assert.deepEqual(summary, {
  total: 5,
  ready: 1,
  conflict: 1,
  unsupported: 1,
  succeeded: 1,
  failed: 1,
  pending: 0,
});

// ---------------------------------------------------------------------------
// 15) Framer 程式與映射
// ---------------------------------------------------------------------------
const inventoryProgram = buildFramerAltInventoryProgram({});
assert.equal(inventoryProgram.includes('getNodesOfTypes("WebPageNode")'), true);
assert.equal(inventoryProgram.includes('backgroundImage'), true);
// 只讀：只探測能力，不呼叫寫入 API。
assert.equal(inventoryProgram.includes('.setAttributes('), false);
assert.equal(inventoryProgram.includes('.cloneWithAttributes('), false);

// 大型專案只掃目前頁面（pagePaths 會內嵌成正規化後的白名單）。
const scopedInventory = buildFramerAltInventoryProgram({ pagePaths: ['/office-design/'] });
assert.equal(scopedInventory.includes('pageFilter'), true);
assert.equal(scopedInventory.includes('/office-design'), true);

const writeProgram = buildFramerAltWriteProgram([
  { nodeId: 'n1', expectedUrl: 'https://a/b.jpg', expectedAlt: '舊', alt: '新' },
]);
assert.equal(writeProgram.includes('cloneWithAttributes({ altText: item.alt })'), true);
assert.equal(writeProgram.includes('node.setAttributes({ backgroundImage: next })'), true);
assert.equal(writeProgram.includes('baseline_alt_mismatch'), true);

const readbackProgram = buildFramerAltReadbackProgram(['n1']);
assert.equal(readbackProgram.includes('backgroundImage'), true);
assert.equal(readbackProgram.includes('setAttributes'), false);

const inventory = parseFramerAltInventory({
  ok: true,
  pages: [{ path: '/office-design', nodeId: 'p1' }],
  images: [
    {
      nodeId: 'n1',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'https://framerusercontent.com/images/a.jpg?scale-down-to=512',
      altText: '舊',
      source: 'backgroundImage',
      canCloneWithAttributes: true,
      canSetAttributes: true,
    },
    {
      nodeId: 'n2',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'https://framerusercontent.com/images/a.jpg',
      altText: '',
      source: 'backgroundImage',
      canCloneWithAttributes: true,
      canSetAttributes: true,
    },
    {
      nodeId: 'n3',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'https://framerusercontent.com/images/b.jpg',
      altText: '',
      source: 'fill',
      canCloneWithAttributes: false,
      canSetAttributes: true,
    },
  ],
  capabilities: { canPublish: true },
  warnings: [],
  probe: { imagesFound: 3 },
});
assert.equal(inventory.ok, true);
assert.equal(inventory.images.length, 3);
assert.equal(inventory.capabilities?.canPublish, true);

const mapped = matchFramerInventoryImage(inventory, {
  imageUrl: 'https://framerusercontent.com/images/a.jpg',
  occurrenceIndex: 0,
  pagePath: '/office-design',
  sameUrlCount: 2,
});
assert.equal(mapped.mapping_status, 'mapped');
assert.equal(mapped.external_object_id, 'n1');
assert.equal(mapped.mapping_method, 'framer_node_background_image');
assert.equal(mapped.current_alt, '舊');

const ambiguousOccurrence = matchFramerInventoryImage(inventory, {
  imageUrl: 'https://framerusercontent.com/images/a.jpg',
  occurrenceIndex: 5,
  pagePath: '/office-design',
});
assert.equal(ambiguousOccurrence.mapping_status, 'ambiguous');

const unsupportedApi = matchFramerInventoryImage(inventory, {
  imageUrl: 'https://framerusercontent.com/images/b.jpg',
  occurrenceIndex: 0,
  pagePath: '/office-design',
});
assert.equal(unsupportedApi.mapping_status, 'ambiguous');

const notFound = matchFramerInventoryImage(inventory, {
  imageUrl: 'https://framerusercontent.com/images/missing.jpg',
  occurrenceIndex: 0,
  pagePath: '/office-design',
});
assert.equal(notFound.mapping_status, 'not_found');

// MCP agent API：圖片 fill 是 asset reference，用目前 ALT 精準對應，再用 api.tree.patch 寫 altText。
const mcpInventory = parseFramerAltInventory({
  ok: true,
  pages: [{ path: '/office-design', nodeId: 'p1' }],
  images: [
    {
      nodeId: 'm1',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'data:framer/asset-reference,abc.png?originalFilename=a.png',
      altText: '目前 ALT',
      source: 'fill',
      canCloneWithAttributes: false,
      canSetAttributes: true,
      writeMode: 'altText',
      canPatchAttributes: true,
    },
  ],
  capabilities: { canPublish: true },
  warnings: [],
  probe: { imagesFound: 1 },
});
const mappedByAlt = matchFramerInventoryImage(mcpInventory, {
  imageUrl: 'https://framerusercontent.com/images/a.jpg',
  currentAlt: '目前 ALT',
  occurrenceIndex: 0,
  pagePath: '/office-design',
});
assert.equal(mappedByAlt.mapping_status, 'mapped');
assert.equal(mappedByAlt.mapping_method, 'framer_image_asset');
assert.equal(mappedByAlt.external_object_id, 'm1');

// 同 ALT 的變體節點：選最短 node id 作 base，避免逐個寫入造成 baseline mismatch。
const variantInventory = parseFramerAltInventory({
  ok: true,
  pages: [{ path: '/office-design', nodeId: 'p1' }],
  images: [
    {
      nodeId: 'BF4e7wnsJU6Zni9HGh',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'data:framer/asset-reference,a.png',
      altText: '同一個 ALT',
      source: 'fill',
      canSetAttributes: true,
      writeMode: 'altText',
      canPatchAttributes: true,
    },
    {
      nodeId: 'U6Zni9HGh',
      pagePath: '/office-design',
      nodeType: 'FrameNode',
      url: 'data:framer/asset-reference,a.png',
      altText: '同一個 ALT',
      source: 'fill',
      canSetAttributes: true,
      writeMode: 'altText',
      canPatchAttributes: true,
    },
  ],
  capabilities: { canPublish: true },
  warnings: [],
  probe: { imagesFound: 2 },
});
const mappedVariant = matchFramerInventoryImage(variantInventory, {
  imageUrl: 'https://framerusercontent.com/images/a.jpg',
  currentAlt: '同一個 ALT',
  occurrenceIndex: 0,
  pagePath: '/office-design',
});
assert.equal(mappedVariant.mapping_status, 'mapped');
assert.equal(mappedVariant.external_object_id, 'U6Zni9HGh');

assert.equal(writeProgram.includes('api.tree.patch'), true);

assert.equal(framerPagePathOf('https://www.bwteam.com/office-design/'), '/office-design');
assert.equal(framerPagePathOf('https://www.bwteam.com/'), '/');

const writeResult = parseFramerAltWriteResult({
  ok: true,
  results: [
    { nodeId: 'n1', ok: true, error: '', currentAlt: '舊', readbackAlt: '新' },
    { nodeId: 'n2', ok: false, error: 'baseline_alt_mismatch', currentAlt: '別人改過', readbackAlt: null },
  ],
});
assert.equal(writeResult.length, 2);
assert.equal(writeResult[0].ok, true);
assert.equal(writeResult[1].error, 'baseline_alt_mismatch');

const readback = parseFramerAltReadback({
  ok: true,
  results: [{ nodeId: 'n1', found: true, url: 'https://a/b.jpg', altText: '新' }],
});
assert.equal(readback[0].found, true);
assert.equal(readback[0].altText, '新');

// ---------------------------------------------------------------------------
// 16) Shopify ALT adapter（mock fetch）
// ---------------------------------------------------------------------------
const bodyHtml =
  '<p>內文</p><img src="https://cdn.shopify.com/s/files/1/artwork.jpg?v=1" alt="舊的 ALT"><p>更多</p><img data-src="https://cdn.shopify.com/s/files/1/artwork.jpg" alt="">';
const images = findHtmlImages(bodyHtml);
assert.equal(images.length, 2);
assert.equal(images[0].alt, '舊的 ALT');
assert.equal(images[1].hasAlt, true);

const edited = replaceHtmlImageAlt(
  bodyHtml,
  'https://cdn.shopify.com/s/files/1/artwork.jpg',
  1,
  '新 "引號" & 內容',
);
assert.equal(edited.ok, true);
assert.equal(edited.before_alt, '');
assert.equal(edited.html.includes('alt="新 &quot;引號&quot; &amp; 內容"'), true);
assert.equal(edited.html.includes('舊的 ALT'), true);
assert.equal(edited.html.split('<img').length, 3);

const missingIndex = replaceHtmlImageAlt(
  bodyHtml,
  'https://cdn.shopify.com/s/files/1/artwork.jpg',
  3,
  'x',
);
assert.equal(missingIndex.ok, false);
assert.equal(missingIndex.html, bodyHtml);

const noAltAttribute = replaceHtmlImageAlt(
  '<p><img src="https://cdn.shopify.com/a.jpg"></p>',
  'https://cdn.shopify.com/a.jpg',
  0,
  '新 ALT',
);
assert.equal(noAltAttribute.ok, true);
assert.equal(noAltAttribute.html.includes('alt="新 ALT"'), true);

interface MockCall {
  method: string;
  url: string;
  body: string;
}

function createShopifyMock() {
  const calls: MockCall[] = [];
  const state = {
    articleBody: '<p>文章</p><img src="https://cdn.shopify.com/s/files/1/artwork.jpg" alt="舊文章 ALT">',
    pageBody: '<p>頁面</p><img src="https://cdn.shopify.com/s/files/1/page.jpg" alt="">',
    fileAlt: '舊檔案 ALT',
  };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = String(init?.body || '');
    calls.push({ method, url, body });

    const json = (payload: unknown, status = 200) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json' },
      });

    if (url.includes('/articles.json') && method === 'GET') {
      return json({ articles: [{ id: 1001, handle: 'art', title: 'Art', body_html: state.articleBody }] });
    }
    if (url.includes('/pages.json') && method === 'GET') {
      return json({ pages: [{ id: 2001, handle: 'gallery', title: 'Gallery', body_html: state.pageBody }] });
    }
    if (url.includes('/graphql.json') && method === 'POST') {
      if (body.includes('fileUpdate')) {
        const parsed = JSON.parse(body) as { variables: { file: { alt: string } } };
        state.fileAlt = parsed.variables.file.alt;
        return json({ data: { fileUpdate: { file: { id: 'gid://shopify/MediaImage/1', alt: state.fileAlt }, userErrors: [] } } });
      }
      if (body.includes('node(id:')) {
        return json({ data: { node: { id: 'gid://shopify/MediaImage/1', alt: state.fileAlt } } });
      }
      return json({
        data: {
          files: {
            nodes: [
              { id: 'gid://shopify/MediaImage/1', alt: state.fileAlt, image: { url: 'https://cdn.shopify.com/s/files/1/file.jpg' } },
            ],
          },
        },
      });
    }
    if (url.match(/\/articles\/1001\.json/) && method === 'GET') {
      return json({ article: { id: 1001, body_html: state.articleBody } });
    }
    if (url.match(/\/articles\/1001\.json/) && method === 'PUT') {
      const parsed = JSON.parse(body) as { article: { body_html: string } };
      state.articleBody = parsed.article.body_html;
      return json({ article: { id: 1001, body_html: state.articleBody } });
    }
    if (url.match(/\/pages\/2001\.json/) && method === 'GET') {
      return json({ page: { id: 2001, body_html: state.pageBody } });
    }
    if (url.match(/\/pages\/2001\.json/) && method === 'PUT') {
      const parsed = JSON.parse(body) as { page: { body_html: string } };
      state.pageBody = parsed.page.body_html;
      return json({ page: { id: 2001, body_html: state.pageBody } });
    }
    return json({ error: `unexpected ${method} ${url}` }, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, state };
}

const shopifyConfig = {
  shopDomain: 'example.myshopify.com',
  token: 'shpat_test_token',
  apiVersion: '2024-10',
};

const mock = createShopifyMock();
const articleMapping = await preflightShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/blogs/news/art',
  imageUrl: 'https://cdn.shopify.com/s/files/1/artwork.jpg',
  occurrenceIndex: 0,
  fetchImpl: mock.fetchImpl,
});
assert.equal(articleMapping.mapping_status, 'mapped');
assert.equal(articleMapping.mapping_method, 'shopify_article_body');
assert.equal(articleMapping.external_object_id, '1001');
assert.equal(articleMapping.current_alt, '舊文章 ALT');
assert.equal(articleMapping.node_index, 0);

const articleWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/blogs/news/art',
  imageUrl: 'https://cdn.shopify.com/s/files/1/artwork.jpg',
  mapping: articleMapping,
  alt: '新的文章 ALT',
  fetchImpl: mock.fetchImpl,
});
assert.equal(articleWrite.ok, true);
assert.equal(articleWrite.readback_alt, '新的文章 ALT');
assert.equal(mock.state.articleBody.includes('alt="新的文章 ALT"'), true);
assert.equal(
  mock.calls.some((call) => call.url.includes('articles.json') && call.method === 'GET'),
  true,
);

const pageMapping = await preflightShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/page.jpg',
  occurrenceIndex: 0,
  fetchImpl: mock.fetchImpl,
});
assert.equal(pageMapping.mapping_status, 'mapped');
assert.equal(pageMapping.mapping_method, 'shopify_page_body');
assert.equal(pageMapping.external_object_id, '2001');

const fileMapping = await preflightShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  occurrenceIndex: 0,
  fetchImpl: mock.fetchImpl,
});
assert.equal(fileMapping.mapping_status, 'mapped');
assert.equal(fileMapping.mapping_method, 'shopify_file');
assert.equal(fileMapping.current_alt, '舊檔案 ALT');

const fileWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: fileMapping,
  alt: '新的檔案 ALT',
  fetchImpl: mock.fetchImpl,
});
assert.equal(fileWrite.ok, true);
assert.equal(fileWrite.readback_alt, '新的檔案 ALT');

const fileRead = await readShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: fileMapping,
  fetchImpl: mock.fetchImpl,
});
assert.equal(fileRead.ok, true);
assert.equal(fileRead.alt, '新的檔案 ALT');

// baseline：preflight 之後有人改了平台 ALT → 不可覆蓋
mock.state.fileAlt = '別人改過的 ALT';
const staleWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: fileMapping,
  alt: '我們想寫的 ALT',
  expectedCurrentAlt: '新的檔案 ALT',
  fetchImpl: mock.fetchImpl,
});
assert.equal(staleWrite.ok, false);
assert.equal(staleWrite.error, 'baseline_alt_mismatch');
assert.equal(mock.state.fileAlt, '別人改過的 ALT');

// baseline 一致時才寫入
const freshWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: fileMapping,
  alt: '我們想寫的 ALT',
  expectedCurrentAlt: '別人改過的 ALT',
  fetchImpl: mock.fetchImpl,
});
assert.equal(freshWrite.ok, true);
assert.equal(mock.state.fileAlt, '我們想寫的 ALT');

const externalMapping = await preflightShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://images.example.org/theme/hero.jpg',
  occurrenceIndex: 0,
  fetchImpl: mock.fetchImpl,
});
assert.equal(externalMapping.mapping_status, 'unsupported');
assert.equal(externalMapping.mapping_method, 'none');

const notFoundMapping = await preflightShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/unknown.jpg',
  occurrenceIndex: 0,
  fetchImpl: mock.fetchImpl,
});
assert.equal(notFoundMapping.mapping_status, 'unsupported');

// 寫入失敗不應拋出，而是回傳可重試狀態
const failingShopify = (async () => new Response('{"error":"boom"}', { status: 500 })) as unknown as typeof fetch;
const failedWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: fileMapping,
  alt: 'x',
  fetchImpl: failingShopify,
});
assert.equal(failedWrite.ok, false);
assert.equal(failedWrite.readback_status, 'failed');

// 未映射不可寫
const blockedWrite = await writeShopifyAlt({
  config: shopifyConfig,
  pageUrl: 'https://example.com/pages/gallery',
  imageUrl: 'https://cdn.shopify.com/s/files/1/file.jpg',
  mapping: externalMapping,
  alt: 'x',
  fetchImpl: mock.fetchImpl,
});
assert.equal(blockedWrite.ok, false);
assert.equal(blockedWrite.error, 'mapping_not_ready');

// 空圖片候選工廠
const emptyCandidate = emptyAltImageCandidate({ url: 'https://example.com/a.jpg' });
assert.equal(emptyCandidate.imageKey, '');
assert.equal(emptyCandidate.localContextLimited, true);

console.log('alt pilot tests passed');
