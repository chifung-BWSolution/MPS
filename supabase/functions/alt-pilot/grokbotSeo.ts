/**
 * ALT Pilot · GrokBot 外部 SEO 三段式閉環
 *
 * Step 0：裝飾圖 0-Token 旁路
 * Step 1：GrokBot 看圖抽出 2–6 字短種子詞（同批最多 3 個）
 * Step 2：14 天快取，未命中才向 Google「其他人也在搜／類似圖片」做真實採集
 * Step 3：只用真實外部詞批次合成建議 ALT
 *
 * 模型離線自造詞不得寫入 `alt_keyword_research_cache`。
 */

import {
  AltModelParseError,
  buildGrokbotBatchPrompt,
  buildGrokbotVisualSeedPrompt,
  deriveImageSeedQueries,
  externalKeywordReason,
  mergeExternalKeywordCandidates,
  normalizeSeedKey,
  parseGrokbotBatchJson,
  parseGrokbotVisualSeedJson,
  type ExternalKeywordSource,
} from '../../../src/lib/altPrompt.ts';
import {
  combineIssues,
  evaluateAlt,
  normalizeModelIssues,
} from '../../../src/lib/altQuality.ts';
import { normalizeWhitespace, truncateText } from '../../../src/lib/altText.ts';
import {
  ALT_GROKBOT_KEYWORD_SOURCE,
  type AltImageCandidate,
  type AltIssue,
  type AltKeywordCandidate,
  type AltPageContext,
  type AltRisk,
  type AltSettingsRow,
  type AltSuggestionDraft,
} from '../../../src/lib/altTypes.ts';
import { fetchRealGoogleRelatedKeywords, type RealRelatedKeyword } from './googleRelatedSearch.ts';
import { extractGrokbotVisualSeeds, generateGrokbotBatch, type ProviderResult } from './providers.ts';

export interface MinimalDbClient {
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
}

export interface GrokbotGeneratedItem {
  image: AltImageCandidate;
  draft: AltSuggestionDraft;
  keywordCandidates: AltKeywordCandidate[];
  pickedKeywords: string[];
  issues: AltIssue[];
  risk: AltRisk;
  provider: string;
  model: string;
}

export interface GrokbotBatchOutcome {
  items: GrokbotGeneratedItem[];
  llmResults: ProviderResult[];
  externalSeo: {
    cacheHits: number;
    liveSearches: number;
    relatedKeywords: string[];
  };
}

const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const REAL_KEYWORD_SOURCES = new Set<ExternalKeywordSource>([
  'google_pasf',
  'google_images',
  'google_suggest',
  'xai_web_search',
]);

function isMissingCacheTable(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const code = String(shape?.code || '');
  if (code === '42P01' || code === 'PGRST205') return true;
  return /relation .* does not exist|could not find the table|schema cache/i.test(
    [shape?.message, shape?.details].filter(Boolean).join(' '),
  );
}

function riskRank(risk: AltRisk): number {
  return risk === 'high' ? 3 : risk === 'medium' ? 2 : 1;
}

function maxRisk(a: AltRisk, b: AltRisk): AltRisk {
  return riskRank(a) >= riskRank(b) ? a : b;
}

function sanitizeRelatedTerms(seed: string, rawTerms: readonly string[], limit = 8): string[] {
  const seedKey = normalizeSeedKey(seed);
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of rawTerms) {
    const term = truncateText(normalizeWhitespace(String(raw || '')), 42)
      .replace(/^https?:\/\/\S+/i, '')
      .trim();
    const key = normalizeSeedKey(term);
    if (!key || Array.from(term).length < 2) continue;
    if (key === seedKey || seen.has(key)) continue;
    seen.add(key);
    clean.push(term);
    if (clean.length >= limit) break;
  }
  return clean;
}

function parseCachedKeywords(value: unknown, seed: string): RealRelatedKeyword[] {
  if (!Array.isArray(value)) return [];
  const parsed: RealRelatedKeyword[] = [];
  for (const item of value) {
    const term = typeof item === 'string'
      ? item
      : item && typeof item === 'object'
        ? String((item as { term?: string; keyword?: string }).term || (item as { keyword?: string }).keyword || '')
        : '';
    const sourceRaw = item && typeof item === 'object'
      ? String((item as { source?: string }).source || 'google_pasf')
      : 'google_pasf';
    const source = REAL_KEYWORD_SOURCES.has(sourceRaw as ExternalKeywordSource)
      ? (sourceRaw as ExternalKeywordSource)
      : 'google_pasf';
    const clean = sanitizeRelatedTerms(seed, [term], 1)[0];
    if (!clean || normalizeSeedKey(clean) === 'seed') continue;
    parsed.push({ term: clean, source, reason: externalKeywordReason(source, seed) });
  }
  return parsed;
}

function cachePayload(terms: readonly RealRelatedKeyword[]): Array<{ term: string; source: ExternalKeywordSource }> {
  return terms
    .filter((item) => REAL_KEYWORD_SOURCES.has(item.source) && normalizeSeedKey(item.term) !== 'seed')
    .slice(0, 10)
    .map((item) => ({ term: item.term, source: item.source }));
}

async function readKeywordCache(
  admin: MinimalDbClient | null,
  seeds: readonly string[],
  lang: string,
  region: string,
): Promise<Map<string, RealRelatedKeyword[]>> {
  const result = new Map<string, RealRelatedKeyword[]>();
  if (!admin || seeds.length === 0) return result;
  const normalizedSeeds = Array.from(new Set(seeds.map(normalizeSeedKey).filter(Boolean)));
  if (normalizedSeeds.length === 0) return result;

  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await admin
      .from('alt_keyword_research_cache')
      .select('normalized_seed, related_keywords, expires_at')
      .in('normalized_seed', normalizedSeeds)
      .eq('lang', lang)
      .eq('region', region)
      .gt('expires_at', nowIso);
    if (error) {
      if (!isMissingCacheTable(error)) {
        console.warn('[alt-pilot] keyword cache read warning:', error.message || error);
      }
      return result;
    }
    for (const row of (data || []) as Array<{ normalized_seed?: string; related_keywords?: unknown; seed_query?: string }>) {
      const key = String(row.normalized_seed || '').trim();
      if (!key || key === 'seed' || normalizeSeedKey(String(row.seed_query || key)) === 'seed') continue;
      const terms = parseCachedKeywords(row.related_keywords, key);
      if (terms.length > 0) result.set(key, terms);
    }
  } catch {
    // 快取讀取失敗不阻斷主生成流程
  }
  return result;
}

async function writeKeywordCache(
  admin: MinimalDbClient | null,
  seed: string,
  terms: readonly RealRelatedKeyword[],
  lang: string,
  region: string,
): Promise<void> {
  const payload = cachePayload(terms);
  if (!admin || payload.length === 0) return;
  const normalizedSeed = normalizeSeedKey(seed);
  if (!normalizedSeed || normalizedSeed === 'seed') return;

  try {
    const now = Date.now();
    const sources = Array.from(new Set(payload.map((item) => item.source)));
    const { error } = await admin.from('alt_keyword_research_cache').upsert(
      {
        normalized_seed: normalizedSeed,
        lang,
        region,
        seed_query: truncateText(normalizeWhitespace(seed), 80),
        related_keywords: payload,
        source: sources.join('+') || ALT_GROKBOT_KEYWORD_SOURCE,
        updated_at: new Date(now).toISOString(),
        expires_at: new Date(now + CACHE_TTL_MS).toISOString(),
      },
      { onConflict: 'normalized_seed,lang,region' },
    );
    if (error && !isMissingCacheTable(error)) {
      console.warn('[alt-pilot] keyword cache upsert warning:', error.message || error);
    }
  } catch {
    // 快取寫入失敗不阻斷主生成流程
  }
}

function buildDecorativeItem(
  image: AltImageCandidate,
  page: AltPageContext,
  keywordCandidates: AltKeywordCandidate[],
): GrokbotGeneratedItem {
  const draft: AltSuggestionDraft = {
    alt: '',
    short_alt: '',
    alternatives: [],
    rationale: image.decorativeReason
      ? `裝飾性圖片（${image.decorativeReason}），留空 alt="" 以利無障礙閱讀器跳過`
      : '裝飾性圖片，留空 alt=""',
    confidence: 0.95,
    risk: 'low',
    decorative: true,
    decorative_reason: image.decorativeReason || 'DOM 標記為裝飾圖',
    issues: [],
    used_local_evidence_ids: [],
    used_page_evidence: page.evidence?.id || '',
    used_keyword_candidate_ids: [],
    uncertainties: [],
  };
  const quality = evaluateAlt({
    alt: '',
    page,
    image,
    decorative: true,
    keywordCandidates,
  });
  return {
    image,
    draft,
    keywordCandidates,
    pickedKeywords: [],
    issues: quality.issues,
    risk: quality.risk,
    provider: 'grokbot',
    model: 'decorative-rule-0token',
  };
}

/**
 * 執行三段式 GrokBot 外部 SEO：看圖抽短詞 → 真實外部搜尋／快取 → 合成建議 ALT。
 */
export async function runGrokbotSeoBatch(params: {
  admin: MinimalDbClient | null;
  page: AltPageContext;
  images: readonly AltImageCandidate[];
  settings: AltSettingsRow;
  primaryKeyword: string;
  baseKeywordCandidates: readonly AltKeywordCandidate[];
  siteVocabulary: readonly string[];
  existingAlts: readonly string[];
  region?: string;
  fetchFn?: typeof fetch;
}): Promise<GrokbotBatchOutcome> {
  const {
    admin,
    page,
    images,
    settings,
    primaryKeyword,
    baseKeywordCandidates,
    siteVocabulary,
    existingAlts,
    fetchFn = globalThis.fetch,
  } = params;
  const lang = page.lang || 'zh-HK';
  const region = (params.region || 'HK').toUpperCase();

  // Layer 1：分離裝飾圖（0 Token）與實質圖片
  const decorativeImages: AltImageCandidate[] = [];
  const activeImages: AltImageCandidate[] = [];
  for (const image of images) {
    if (image.decorative) decorativeImages.push(image);
    else activeImages.push(image);
  }

  const outcomeItems = new Map<string, GrokbotGeneratedItem>();
  for (const dec of decorativeImages) {
    outcomeItems.set(
      dec.imageKey || dec.url,
      buildDecorativeItem(dec, page, [...baseKeywordCandidates]),
    );
  }

  if (activeImages.length === 0) {
    return {
      items: images
        .map((img) => outcomeItems.get(img.imageKey || img.url))
        .filter((item): item is GrokbotGeneratedItem => Boolean(item)),
      llmResults: [],
      externalSeo: { cacheHits: 0, liveSearches: 0, relatedKeywords: [] },
    };
  }

  // Step 1：先看圖抽出 2–6 字短種子詞。看圖失敗才退回頁面主題，而且那些主題不能寫進快取。
  const llmResults: ProviderResult[] = [];
  let seeds: string[] = [];
  let imageSeedMap: Record<string, string> = {};
  let visuals: Record<string, string> = {};
  try {
    const seedPrompt = buildGrokbotVisualSeedPrompt({ page, images: activeImages, primaryKeyword });
    const seedResult = await extractGrokbotVisualSeeds({
      system: seedPrompt.system,
      user: seedPrompt.user,
      imageUrls: activeImages.map((image) => image.url),
      model: settings.model,
      fallbackModel: settings.fallback_model,
      maxTokens: 350,
    });
    llmResults.push(seedResult);
    const parsedSeeds = parseGrokbotVisualSeedJson(seedResult.text, activeImages);
    seeds = parsedSeeds.seeds;
    imageSeedMap = parsedSeeds.imageSeedMap;
    visuals = parsedSeeds.visuals;
  } catch (error) {
    console.warn(
      '[alt-pilot] visual seed fallback:',
      error instanceof Error ? error.message : error,
    );
    const derived = deriveImageSeedQueries({
      page,
      images: activeImages,
      primaryKeyword,
      maxSeeds: 3,
    });
    seeds = derived.seeds.filter((seed) => normalizeSeedKey(seed) !== 'seed');
    imageSeedMap = derived.imageSeedMap;
  }

  // Step 2：只讀寫有真實外部來源的 14 天快取
  const cachedByKey = await readKeywordCache(admin, seeds, lang, region);
  const relatedBySeed: Record<string, string[]> = {};
  const reasonsByTerm: Record<string, string> = {};
  let cacheHits = 0;
  let liveSearches = 0;
  const uncachedSeeds: string[] = [];

  for (const seed of seeds) {
    const key = normalizeSeedKey(seed);
    const cached = cachedByKey.get(key);
    if (cached && cached.length > 0) {
      relatedBySeed[seed] = cached.map((item) => item.term);
      for (const item of cached) reasonsByTerm[normalizeSeedKey(item.term)] = item.reason;
      cacheHits += 1;
    } else if (key && key !== 'seed') {
      uncachedSeeds.push(seed);
    }
  }

  if (uncachedSeeds.length > 0) {
    await Promise.all(
      uncachedSeeds.map(async (seed) => {
        liveSearches += 1;
        const related = await fetchRealGoogleRelatedKeywords({ seed, lang, region, fetchFn });
        if (related.length === 0) return;
        relatedBySeed[seed] = related.map((item) => item.term);
        for (const item of related) reasonsByTerm[normalizeSeedKey(item.term)] = item.reason;
        await writeKeywordCache(admin, seed, related, lang, region);
      }),
    );
  }

  const mergedCandidates = mergeExternalKeywordCandidates(
    relatedBySeed,
    baseKeywordCandidates,
    reasonsByTerm,
  );

  // Step 3：只用真實外部詞合成建議 ALT。模型若自造詞，解析器會丟棄，這裡也不寫回快取。
  const prompt = buildGrokbotBatchPrompt({
    page,
    images: activeImages,
    relatedKeywordsBySeed: relatedBySeed,
    imageSeedMap,
    existingAlts,
    primaryKeyword,
    visualByImageKey: visuals,
  });

  const invokeBatch = async (userPrompt: string) => {
    const res = await generateGrokbotBatch({
      system: prompt.system,
      user: userPrompt,
      imageUrls: activeImages.map((img) => img.url),
      model: settings.model,
      fallbackModel: settings.fallback_model,
    });
    if (res.provider !== 'grokbot') {
      throw new Error(`ALT 必須由 GrokBot 生成，實際為 ${res.provider}`);
    }
    llmResults.push(res);
    return parseGrokbotBatchJson(res.text, activeImages, mergedCandidates);
  };

  let parsed;
  try {
    parsed = await invokeBatch(prompt.user);
  } catch (error) {
    if (!(error instanceof AltModelParseError)) throw error;
    parsed = await invokeBatch(
      `${prompt.user}\n\nIMPORTANT: Your previous reply was invalid JSON. Output ONLY one valid JSON object matching Output Schema.`,
    );
  }

  const lastResult = llmResults[llmResults.length - 1]!;
  const runningExistingAlts = [...existingAlts];

  // 若極少數情況下模型漏回某張圖，針對漏掉的圖補做一次精簡呼叫，確保批次不掉圖
  const missingImages = activeImages.filter((img) => !parsed.itemsByKey.has(img.imageKey || img.url));
  if (missingImages.length > 0) {
    const retryPrompt = buildGrokbotBatchPrompt({
      page,
      images: missingImages,
      relatedKeywordsBySeed: relatedBySeed,
      imageSeedMap,
      existingAlts: runningExistingAlts,
      primaryKeyword,
      visualByImageKey: visuals,
    });
    try {
      const retryRes = await generateGrokbotBatch({
        system: retryPrompt.system,
        user: retryPrompt.user,
        imageUrls: missingImages.map((img) => img.url),
        model: settings.model,
        fallbackModel: settings.fallback_model,
      });
      llmResults.push(retryRes);
      const retryParsed = parseGrokbotBatchJson(retryRes.text, missingImages, mergedCandidates);
      for (const [k, v] of retryParsed.itemsByKey.entries()) {
        parsed.itemsByKey.set(k, v);
      }
    } catch {
      // 保留給下方 missing check 拋出明確錯誤
    }
  }

  for (const image of activeImages) {
    const key = image.imageKey || image.url;
    const item = parsed.itemsByKey.get(key);
    if (!item) {
      throw new AltModelParseError(`GrokBot 未回傳圖片 ${image.filename || key} 的建議 ALT`);
    }

    // 把該張圖實際 pickedKeywords 也確保收進候選集，避免品質規則誤判 off_candidate_keyword
    const itemCandidates =
      item.pickedKeywords.length > 0
        ? mergeExternalKeywordCandidates(
            { [imageSeedMap[key] || primaryKeyword || page.title || 'seo']: item.pickedKeywords },
            mergedCandidates,
          )
        : mergedCandidates;

    const pickedIds = item.pickedKeywords
      .map((kw) => {
        const match = itemCandidates.find(
          (cand) => normalizeSeedKey(cand.keyword) === normalizeSeedKey(kw),
        );
        return match?.id || '';
      })
      .filter(Boolean);

    const draft: AltSuggestionDraft = {
      ...item.draft,
      used_keyword_candidate_ids:
        pickedIds.length > 0 ? pickedIds : item.draft.used_keyword_candidate_ids,
    };

    const quality = evaluateAlt({
      alt: draft.alt,
      page,
      image,
      keyword: primaryKeyword,
      existingAlts: runningExistingAlts,
      decorative: draft.decorative,
      keywordCandidates: itemCandidates,
      siteVocabulary: [...siteVocabulary],
      pageEvidence: page.evidence ?? null,
      localEvidenceIds: image.localEvidenceIds,
      draft: {
        used_local_evidence_ids: draft.used_local_evidence_ids,
        used_page_evidence: draft.used_page_evidence,
        used_keyword_candidate_ids: draft.used_keyword_candidate_ids,
        decorative_reason: draft.decorative_reason,
      },
    });

    if (draft.alt) runningExistingAlts.push(draft.alt);

    outcomeItems.set(key, {
      image,
      draft,
      keywordCandidates: itemCandidates,
      pickedKeywords: item.pickedKeywords,
      issues: combineIssues(quality.issues, normalizeModelIssues(draft.issues)),
      risk: maxRisk(quality.risk, draft.risk),
      provider: lastResult.provider,
      model: lastResult.model,
    });
  }

  const allRelated = Array.from(
    new Set(Object.values(relatedBySeed).flat().filter(Boolean)),
  ).slice(0, 20);

  return {
    items: images
      .map((img) => outcomeItems.get(img.imageKey || img.url))
      .filter((item): item is GrokbotGeneratedItem => Boolean(item)),
    llmResults,
    externalSeo: {
      cacheHits,
      liveSearches,
      relatedKeywords: allRelated,
    },
  };
}
