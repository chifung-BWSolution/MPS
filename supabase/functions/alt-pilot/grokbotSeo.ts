/**
 * ALT Pilot · GrokBot 外部 SEO（「其他人也在搜」）4 層輕量生成引擎
 *
 * Layer 1：零 Token 裝飾圖旁路 + 同批圖片主題聚類（4–6 張圖聚成 1–3 個 Seed Query）
 * Layer 2：Supabase `alt_keyword_research_cache` 14 天快取（命中 0ms / 0 Token）
 * Layer 3：0-Token 外部 Google 關鍵詞採集（Google Suggest + 可選 Serper `relatedSearches`）
 * Layer 4：單次批次呼叫 GrokBot（Prompt A / 方案 A），結合外部熱搜詞與畫面脈絡生成建議 ALT，
 *          並逐張執行 `evaluateAlt` 品質規則（含同批次內防重複）。
 */

import {
  AltModelParseError,
  buildGrokbotBatchPrompt,
  deriveImageSeedQueries,
  mergeExternalKeywordCandidates,
  normalizeSeedKey,
  parseGrokbotBatchJson,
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
import { generateGrokbotBatch, type ProviderResult } from './providers.ts';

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
const EXTERNAL_SEARCH_TIMEOUT_MS = 4500;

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

export async function fetchGoogleSuggestKeywords(
  seed: string,
  lang = 'zh-HK',
  region = 'HK',
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<string[]> {
  const query = normalizeWhitespace(seed);
  if (!query) return [];
  const hl = /^en/i.test(lang) ? 'en' : 'zh-TW';
  const gl = (region || 'HK').toUpperCase();
  const endpoint = `https://suggestqueries.google.com/complete/search?client=firefox&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&q=${encodeURIComponent(query)}`;

  try {
    const response = await fetchFn(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(EXTERNAL_SEARCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!Array.isArray(payload) || !Array.isArray(payload[1])) return [];
    const list = (payload[1] as unknown[]).map((entry) => String(entry || ''));
    return sanitizeRelatedTerms(query, list, 8);
  } catch {
    return [];
  }
}

export async function fetchSerperRelatedKeywords(
  seed: string,
  lang = 'zh-HK',
  region = 'HK',
  apiKey = '',
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<string[]> {
  const trimmedKey = apiKey.trim();
  const query = normalizeWhitespace(seed);
  if (!trimmedKey || !query) return [];

  const hl = /^en/i.test(lang) ? 'en' : 'zh-tw';
  const gl = (region || 'hk').toLowerCase();

  try {
    const response = await fetchFn('https://google.serper.dev/search', {
      method: 'POST',
      signal: AbortSignal.timeout(EXTERNAL_SEARCH_TIMEOUT_MS),
      headers: {
        'X-API-KEY': trimmedKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: query, gl, hl, num: 6 }),
    });
    if (!response.ok) return [];
    const payload = (await response.json().catch(() => null)) as {
      relatedSearches?: Array<{ query?: string }>;
      peopleAlsoAsk?: Array<{ question?: string }>;
    } | null;
    const raw = [
      ...(payload?.relatedSearches || []).map((item) => String(item.query || '')),
      ...(payload?.peopleAlsoAsk || []).map((item) => String(item.question || '').replace(/[?？]+$/, '')),
    ];
    return sanitizeRelatedTerms(query, raw, 8);
  } catch {
    return [];
  }
}

async function readKeywordCache(
  admin: MinimalDbClient | null,
  seeds: readonly string[],
  lang: string,
  region: string,
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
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
    for (const row of (data || []) as Array<{ normalized_seed?: string; related_keywords?: unknown }>) {
      const key = String(row.normalized_seed || '').trim();
      const terms = Array.isArray(row.related_keywords)
        ? row.related_keywords.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
      if (key && terms.length > 0) result.set(key, terms);
    }
  } catch {
    // 快取讀取失敗不阻斷主生成流程
  }
  return result;
}

async function writeKeywordCache(
  admin: MinimalDbClient | null,
  seed: string,
  terms: readonly string[],
  lang: string,
  region: string,
): Promise<void> {
  if (!admin || terms.length === 0) return;
  const normalizedSeed = normalizeSeedKey(seed);
  if (!normalizedSeed) return;

  try {
    const now = Date.now();
    const { error } = await admin.from('alt_keyword_research_cache').upsert(
      {
        normalized_seed: normalizedSeed,
        lang,
        region,
        seed_query: truncateText(normalizeWhitespace(seed), 80),
        related_keywords: terms.slice(0, 10),
        source: ALT_GROKBOT_KEYWORD_SOURCE,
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
 * 執行完整的 4 層 GrokBot 外部 SEO 關鍵詞採集與批次 ALT 生成。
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

  // Layer 1b：主題聚類（最多 3 個 Seed Query）
  const { seeds, imageSeedMap } = deriveImageSeedQueries({
    page,
    images: activeImages,
    primaryKeyword,
    maxSeeds: 3,
  });

  // Layer 2：查 14 天外部關鍵詞快取
  const cachedByKey = await readKeywordCache(admin, seeds, lang, region);
  const relatedBySeed: Record<string, string[]> = {};
  let cacheHits = 0;
  let liveSearches = 0;
  const uncachedSeeds: string[] = [];

  for (const seed of seeds) {
    const key = normalizeSeedKey(seed);
    const cached = cachedByKey.get(key);
    if (cached && cached.length > 0) {
      relatedBySeed[seed] = cached;
      cacheHits += 1;
    } else {
      uncachedSeeds.push(seed);
    }
  }

  // Layer 3：未命中快取的 Seed 平行抓外部 Google「其他人也在搜」（0 LLM Token）
  const serperKey = ((globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get('SERPER_API_KEY') || '').trim();
  if (uncachedSeeds.length > 0) {
    await Promise.all(
      uncachedSeeds.map(async (seed) => {
        liveSearches += 1;
        const [suggestTerms, serperTerms] = await Promise.all([
          fetchGoogleSuggestKeywords(seed, lang, region, fetchFn),
          serperKey ? fetchSerperRelatedKeywords(seed, lang, region, serperKey, fetchFn) : Promise.resolve([]),
        ]);
        const merged = sanitizeRelatedTerms(seed, [...serperTerms, ...suggestTerms], 8);
        if (merged.length > 0) {
          relatedBySeed[seed] = merged;
          await writeKeywordCache(admin, seed, merged, lang, region);
        }
      }),
    );
  }

  const unseededKeys = new Set<string>();
  for (const img of activeImages) {
    const key = img.imageKey || img.url;
    const seed = imageSeedMap[key];
    if (!seed || !relatedBySeed[seed] || relatedBySeed[seed].length === 0) {
      unseededKeys.add(key);
    }
  }

  // 先建立合併後的關鍵詞候選集
  let mergedCandidates = mergeExternalKeywordCandidates(relatedBySeed, baseKeywordCandidates);

  // Layer 4：單次批次呼叫 GrokBot 合成建議 ALT（方案 A）
  const prompt = buildGrokbotBatchPrompt({
    page,
    images: activeImages,
    relatedKeywordsBySeed: relatedBySeed,
    imageSeedMap,
    unseededKeys,
    existingAlts,
    primaryKeyword,
  });

  const llmResults: ProviderResult[] = [];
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

  // 若 GrokBot 補充了新的 discovered_keywords，寫回快取與候選集
  if (Object.keys(parsed.discoveredKeywords).length > 0) {
    for (const [seed, rawTerms] of Object.entries(parsed.discoveredKeywords)) {
      const terms = Array.isArray(rawTerms) ? rawTerms.map((item) => String(item || '')) : [];
      const clean = sanitizeRelatedTerms(seed, terms, 8);
      if (clean.length > 0) {
        relatedBySeed[seed] = Array.from(new Set([...(relatedBySeed[seed] || []), ...clean])).slice(0, 8);
        await writeKeywordCache(admin, seed, relatedBySeed[seed], lang, region);
      }
    }
    mergedCandidates = mergeExternalKeywordCandidates(relatedBySeed, baseKeywordCandidates);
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
