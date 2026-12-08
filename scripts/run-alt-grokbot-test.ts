/**
 * ALT Pilot × GrokBot 契約測試（不連網、不碰資料庫）。
 *
 * 執行：node scripts/run-alt-grokbot-test.ts
 */

import assert from 'node:assert/strict';
import { decideChromeAttach, selectChromeProfile } from './grokbot-bridge/chromeProfile.mjs';
import { fillAltItems } from './grokbot-bridge/index.mjs';
import {
  approvableIdentitiesAfterGenerate,
  isRowSelectedApprovable,
  isRowSelectedToGenerate,
  isRowUngenerated,
} from '../src/lib/altActionState.ts';
import { resolveGrokbotFillRoute } from '../src/lib/altFillTargets.ts';
import { deriveImageSeedQueries, normalizeSeedKey } from '../src/lib/altPrompt.ts';
import { evaluateAlt } from '../src/lib/altQuality.ts';
import {
  keywordPayloadForAnalyze,
  nextKeywordForSite,
  resolveUrlOnSiteChange,
  runMatchesSiteRecord,
} from '../src/lib/altSiteTargets.ts';
import {
  parseGoogleImagesRelatedHtml,
  parseGoogleSerpRelatedHtml,
} from '../supabase/functions/alt-pilot/googleRelatedSearch.ts';
import { hostOf } from '../src/lib/altUrl.ts';
import {
  emptyAltImageCandidate,
  type AltImageCandidate,
  type AltPageContext,
  type AltSettingsRow,
} from '../src/lib/altTypes.ts';
import { runGrokbotSeoBatch } from '../supabase/functions/alt-pilot/grokbotSeo.ts';

const realFetch = globalThis.fetch;

function page(): AltPageContext {
  return {
    url: 'https://www.example.com/office',
    host: 'example.com',
    title: '香港辦公室設計',
    description: '開放式辦公室',
    lang: 'zh-HK',
    canonical: 'https://www.example.com/office',
    ogTitle: '',
    ogDescription: '',
    h1: '香港辦公室設計',
    h2s: ['接待處', '會議區'],
    h3s: [],
    paragraphs: ['開放式辦公室採用白色桌椅與落地玻璃窗'],
    wordCount: 24,
    summary: '香港辦公室設計',
    imageCount: 1,
    skippedImageCount: 0,
    backgroundImageCount: 0,
    truncated: false,
  };
}

function settings(): AltSettingsRow {
  return {
    id: 'settings',
    enabled: true,
    model: 'grok-4.5',
    fallback_model: 'grok-4.5',
    daily_call_limit: 100,
    max_images_per_run: 20,
    max_images_per_call: 6,
    created_at: '',
    updated_at: '',
  };
}

function image(patch: Partial<AltImageCandidate> = {}): AltImageCandidate {
  return emptyAltImageCandidate({
    url: 'https://cdn.example.com/office.jpg',
    filename: 'office.jpg',
    imageKey: 'ik_office',
    nearbyHeading: '開放式辦公室',
    ...patch,
  });
}

function installDeno(values: Record<string, string>): void {
  (globalThis as unknown as { Deno: { env: { get(name: string): string | undefined } } }).Deno = {
    env: { get: (name) => values[name] },
  };
}

interface CacheRow {
  normalized_seed: string;
  lang: string;
  region: string;
  related_keywords: string[];
  expires_at: string;
  seed_query?: string;
}

function memoryCache(initial: CacheRow[] = []) {
  const rows = initial.map((row) => ({ ...row }));
  const upserts: CacheRow[] = [];
  return {
    upserts,
    from(table: string) {
      if (table !== 'alt_keyword_research_cache') {
        throw new Error(`unexpected table ${table}`);
      }
      const filters: {
        lang?: string;
        region?: string;
        seeds?: string[];
        expiresAfter?: string;
      } = {};
      const builder = {
        select() {
          return builder;
        },
        in(_column: string, values: string[]) {
          filters.seeds = values;
          return builder;
        },
        eq(column: string, value: string) {
          if (column === 'lang') filters.lang = value;
          if (column === 'region') filters.region = value;
          return builder;
        },
        gt(column: string, value: string) {
          if (column === 'expires_at') filters.expiresAfter = value;
          return builder;
        },
        upsert(payload: CacheRow) {
          upserts.push(payload);
          const index = rows.findIndex(
            (row) =>
              row.normalized_seed === payload.normalized_seed &&
              row.lang === payload.lang &&
              row.region === payload.region,
          );
          if (index >= 0) rows[index] = payload;
          else rows.push(payload);
          return Promise.resolve({ error: null });
        },
        then(resolve: (value: { data: CacheRow[]; error: null }) => void, reject?: (reason: unknown) => void) {
          try {
            const data = rows.filter((row) => {
              if (filters.seeds && !filters.seeds.includes(row.normalized_seed)) return false;
              if (filters.lang && row.lang !== filters.lang) return false;
              if (filters.region && row.region !== filters.region) return false;
              if (filters.expiresAfter && !(row.expires_at > filters.expiresAfter)) return false;
              return true;
            });
            resolve({ data, error: null });
          } catch (error) {
            reject?.(error);
          }
        },
      };
      return builder;
    },
  };
}

function grokJson(images: readonly AltImageCandidate[]): string {
  return JSON.stringify({
    discovered_keywords: {},
    items: images
      .filter((item) => !item.decorative)
      .map((item) => ({
        image_key: item.imageKey,
        picked_keywords: ['香港辦公室設計'],
        alt: '香港辦公室設計的白色桌椅與落地玻璃窗',
        short_alt: '白色桌椅與落地玻璃窗',
        alternatives: ['開放式辦公室的白色桌椅'],
        decorative: false,
        confidence: 0.9,
        rationale: '融入香港辦公室設計，並寫出玻璃窗',
      })),
  });
}

function installFetch(
  handler: (url: string, init?: RequestInit) => Response,
): { suggest: number; grok: number; responses: number } {
  const counts = { suggest: 0, grok: 0, responses: 0 };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('suggestqueries.google.com')) counts.suggest += 1;
    if (url.includes('/v1/responses')) counts.responses += 1;
    else if (url.includes('api.x.ai')) counts.grok += 1;
    return handler(url, init);
  }) as typeof fetch;
  return counts;
}

function visualSeedResponse(imageKey: string): Response {
  return jsonResponse({
    choices: [{
      message: {
        content: JSON.stringify({
          items: [{ image_key: imageKey, visual: '白色桌椅與玻璃窗', seed: '辦公室設計', decorative: false }],
        }),
      },
    }],
    usage: { prompt_tokens: 8, completion_tokens: 12 },
    model: 'grok-4.5',
  });
}

function isVisualSeedRequest(init?: RequestInit): boolean {
  const body = JSON.parse(String(init?.body || '{}')) as {
    messages?: Array<{ content?: unknown }>;
  };
  const system = body.messages?.[0]?.content;
  return typeof system === 'string' && system.includes('視覺分析師');
}

function storedTerms(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (
    typeof item === 'string' ? item : String((item as { term?: string }).term || '')
  )).filter(Boolean);
}

function assertGrokbotRequest(init?: RequestInit): void {
  const body = JSON.parse(String(init?.body || '{}')) as {
    model?: string;
    search_parameters?: unknown;
  };
  if (body.search_parameters) throw new Error('GrokBot 不應再送已停用的 live search');
  if (body.model !== 'grok-4.5') throw new Error(`GrokBot 模型應為 grok-4.5，實際 ${body.model}`);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FakeNode {
  tagName: string;
  id: string;
  name: string;
  value: string;
  textContent: string;
  src: string;
  isContentEditable: boolean;
  parentElement: FakeNode | null;
  children: FakeNode[];
  attrs: Record<string, string>;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): FakeNode[];
  querySelector(selector: string): FakeNode | null;
  dispatchEvent(): void;
}

function matches(node: FakeNode, selector: string): boolean {
  return selector.split(',').some((part) => {
    const token = part.trim();
    if (token === 'img') return node.tagName === 'IMG';
    if (token === 'button') return node.tagName === 'BUTTON';
    if (token === 'a') return node.tagName === 'A';
    if (token === 'input') return node.tagName === 'INPUT';
    if (token === 'textarea') return node.tagName === 'TEXTAREA';
    if (token === '[role="button"]') return node.getAttribute('role') === 'button';
    if (token === '[contenteditable="true"]') return node.getAttribute('contenteditable') === 'true';
    if (token.startsWith('#')) return node.id === token.slice(1);
    return false;
  });
}

function descendants(node: FakeNode): FakeNode[] {
  const list: FakeNode[] = [];
  for (const child of node.children) {
    list.push(child);
    list.push(...descendants(child));
  }
  return list;
}

function element(tag: string, props: {
  id?: string;
  name?: string;
  value?: string;
  text?: string;
  src?: string;
  attrs?: Record<string, string>;
  children?: FakeNode[];
} = {}): FakeNode {
  const node = {
    tagName: tag.toUpperCase(),
    id: props.id || '',
    name: props.name || '',
    value: props.value || '',
    textContent: props.text || '',
    src: props.src || '',
    isContentEditable: false,
    parentElement: null,
    children: props.children || [],
    attrs: props.attrs || {},
    getAttribute(name: string) {
      if (name === 'src') return this.src || null;
      return this.attrs[name] ?? null;
    },
    querySelectorAll(selector: string) {
      return descendants(this).filter((child) => matches(child, selector));
    },
    querySelector(selector: string) {
      return this.querySelectorAll(selector)[0] || null;
    },
    dispatchEvent() {},
  } as FakeNode;
  for (const child of node.children) child.parentElement = node;
  return node;
}

function documentOf(children: FakeNode[]) {
  const root = element('body', { children, text: children.map((child) => child.textContent).join(' ') });
  return {
    body: root,
    documentElement: root,
    querySelectorAll: (selector: string) => root.querySelectorAll(selector),
    querySelector: (selector: string) => root.querySelector(selector),
  };
}

try {
  // -------------------------------------------------------------------------
  // 站點切換：無 scheme 網域、無條件換址、攔截跨站髒紀錄
  // -------------------------------------------------------------------------
  assert.equal(hostOf('bwteam.com'), 'bwteam.com');
  assert.equal(hostOf('www.bwteam.com/office'), 'bwteam.com');
  assert.equal(hostOf('https://www.bwteam.com/office'), 'bwteam.com');
  assert.equal(hostOf('javascript:alert(1)'), '');

  assert.equal(resolveUrlOnSiteChange({ domainUrl: 'bwteam.com' }), 'https://bwteam.com');
  assert.equal(
    resolveUrlOnSiteChange({ domainUrl: 'https://artdimensions.asia/projects' }),
    'https://artdimensions.asia/projects',
  );
  assert.equal(resolveUrlOnSiteChange({ domainUrl: '' }), '');
  assert.notEqual(
    resolveUrlOnSiteChange({ domainUrl: 'artdimensions.asia' }),
    resolveUrlOnSiteChange({ domainUrl: 'bwteam.com' }),
  );

  assert.equal(
    runMatchesSiteRecord(
      { site_id: 'site-b', page_url: 'https://bwteam.com/office', page_host: 'bwteam.com' },
      { id: 'site-a', domainUrl: 'bwteam.com' },
      { requireDomainMatch: true },
    ),
    false,
  );
  assert.equal(
    runMatchesSiteRecord(
      { site_id: 'site-a', page_url: 'https://evil.example/office', page_host: 'evil.example' },
      { id: 'site-a', domainUrl: 'bwteam.com' },
      { requireDomainMatch: true },
    ),
    false,
  );
  assert.equal(
    runMatchesSiteRecord(
      { site_id: 'site-a', page_url: 'https://www.bwteam.com/office', page_host: 'bwteam.com' },
      { id: 'site-a', domainUrl: 'bwteam.com' },
      { requireDomainMatch: true },
    ),
    true,
  );

  // -------------------------------------------------------------------------
  // 6 張圖收斂成不超過 3 個 Seed
  // -------------------------------------------------------------------------
  const headings = ['接待處', '會議區', '茶水間', '開放工位', '材料樣板', '夜景外觀'];
  const clustered = deriveImageSeedQueries({
    page: page(),
    primaryKeyword: '香港辦公室設計',
    maxSeeds: 3,
    images: headings.map((heading, index) =>
      image({
        imageKey: `ik_${index}`,
        filename: `office-${index}.jpg`,
        url: `https://cdn.example.com/office-${index}.jpg`,
        nearbyHeading: heading,
      }),
    ),
  });
  assert.ok(clustered.seeds.length >= 1 && clustered.seeds.length <= 3);
  assert.equal(Object.keys(clustered.imageSeedMap).length, 6);

  // -------------------------------------------------------------------------
  // 裝飾圖 0-Token 旁路
  // -------------------------------------------------------------------------
  installDeno({ XAI_API_KEY: 'test-key' });
  const decorativeCounts = installFetch(() => {
    throw new Error('裝飾圖不應呼叫外部搜尋或 GrokBot');
  });
  const decorativeOnly = await runGrokbotSeoBatch({
    admin: null,
    page: page(),
    images: [image({ decorative: true, decorativeReason: 'aria-hidden', imageKey: 'ik_deco' })],
    settings: settings(),
    primaryKeyword: '香港辦公室設計',
    baseKeywordCandidates: [],
    siteVocabulary: [],
    existingAlts: [],
    fetchFn: globalThis.fetch,
  });
  assert.equal(decorativeOnly.llmResults.length, 0);
  assert.equal(decorativeOnly.externalSeo.liveSearches, 0);
  assert.equal(decorativeOnly.externalSeo.cacheHits, 0);
  assert.equal(decorativeOnly.items[0]?.model, 'decorative-rule-0token');
  assert.equal(decorativeOnly.items[0]?.draft.alt, '');
  assert.equal(decorativeCounts.grok, 0);
  assert.equal(decorativeCounts.suggest, 0);

  // -------------------------------------------------------------------------
  // 快取命中：0 次 Google Suggest，仍只呼叫一次 GrokBot
  // -------------------------------------------------------------------------
  const cachedImage = image({
    filename: 'IMG_1234.jpg',
    nearbyHeading: '',
    nearbyCaption: '',
    nearbyParagraph: '',
  });
  const hitAdmin = memoryCache([
    {
      normalized_seed: normalizeSeedKey('辦公室設計'),
      lang: 'zh-HK',
      region: 'HK',
      related_keywords: ['香港辦公室設計', '開放式辦公室佈局'],
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    },
  ]);
  const hitCounts = installFetch((url, init) => {
    if (url.includes('suggestqueries.google.com') || url.includes('/v1/responses') || url.includes('browserless')) {
      throw new Error('快取命中不應再打外部搜尋');
    }
    if (url.includes('api.x.ai')) {
      assertGrokbotRequest(init);
      if (isVisualSeedRequest(init)) return visualSeedResponse(cachedImage.imageKey);
      return jsonResponse({
        choices: [{ message: { content: grokJson([cachedImage]) } }],
        usage: { prompt_tokens: 12, completion_tokens: 24 },
        model: 'grok-4.5',
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const cacheHit = await runGrokbotSeoBatch({
    admin: hitAdmin,
    page: page(),
    images: [cachedImage],
    settings: settings(),
    primaryKeyword: '香港辦公室設計',
    baseKeywordCandidates: [],
    siteVocabulary: [],
    existingAlts: [],
    fetchFn: globalThis.fetch,
  });
  assert.equal(cacheHit.externalSeo.cacheHits, 1);
  assert.equal(cacheHit.externalSeo.liveSearches, 0);
  assert.equal(hitCounts.suggest, 0);
  assert.equal(hitCounts.responses, 0);
  assert.equal(hitCounts.grok, 2);
  assert.equal(cacheHit.llmResults[0]?.provider, 'grokbot');
  assert.equal(cacheHit.items[0]?.provider, 'grokbot');
  assert.equal(hitAdmin.upserts.length, 0);
  assert.equal(
    cacheHit.items[0]?.issues.some((issue) => issue.severity === 'hard'),
    false,
  );

  // -------------------------------------------------------------------------
  // 快取未命中：Mock Google Suggest、寫入快取、單次 GrokBot，並通過 evaluateAlt
  // -------------------------------------------------------------------------
  const missImage = image({
    imageKey: 'ik_miss',
    filename: 'IMG_5678.jpg',
    url: 'https://cdn.example.com/miss.jpg',
    nearbyHeading: '',
    nearbyCaption: '',
    nearbyParagraph: '',
  });
  const missAdmin = memoryCache();
  const missCounts = installFetch((url, init) => {
    if (url.includes('suggestqueries.google.com')) {
      return jsonResponse(['辦公室設計', ['辦公室設計', '開放式辦公室佈局', '寫字樓間隔', '會議室設計']]);
    }
    if (url.includes('/v1/responses')) {
      return jsonResponse({
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"terms":["腦補詞"]}' }] }],
      });
    }
    if (url.includes('api.x.ai')) {
      assertGrokbotRequest(init);
      if (isVisualSeedRequest(init)) return visualSeedResponse(missImage.imageKey);
      return jsonResponse({
        choices: [{ message: { content: grokJson([missImage]) } }],
        usage: { prompt_tokens: 16, completion_tokens: 28 },
        model: 'grok-4.5',
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const cacheMiss = await runGrokbotSeoBatch({
    admin: missAdmin,
    page: page(),
    images: [missImage],
    settings: settings(),
    primaryKeyword: '香港辦公室設計',
    baseKeywordCandidates: [],
    siteVocabulary: [],
    existingAlts: [],
    fetchFn: globalThis.fetch,
  });
  assert.equal(cacheMiss.externalSeo.cacheHits, 0);
  assert.equal(cacheMiss.externalSeo.liveSearches, 1);
  assert.equal(missCounts.suggest, 1);
  assert.equal(missCounts.responses, 1);
  assert.equal(missCounts.grok, 2);
  assert.equal(missAdmin.upserts.length, 1);
  const missTerms = storedTerms(missAdmin.upserts[0]?.related_keywords);
  assert.ok(missTerms.includes('開放式辦公室佈局'));
  assert.equal(missTerms.includes('腦補詞'), false);
  assert.equal(cacheMiss.items.length, 1);
  assert.equal(cacheMiss.items[0]?.provider, 'grokbot');
  const hardIssues = (cacheMiss.items[0]?.issues || []).filter((issue) => issue.severity === 'hard');
  assert.deepEqual(
    hardIssues.map((issue) => issue.id),
    [],
  );
  assert.equal(
    cacheMiss.items[0]?.draft.alt,
    '香港辦公室設計的白色桌椅與落地玻璃窗',
  );

  // -------------------------------------------------------------------------
  // 重疊外部詞不誤判堆砌；三個真正不同的詞仍判堆砌
  // -------------------------------------------------------------------------
  const overlap = evaluateAlt({
    alt: '香港辦公室設計的白色桌椅與落地玻璃窗',
    page: page(),
    image: image(),
    keyword: '香港辦公室設計',
    keywordCandidates: ['辦公室設計', '香港辦公室設計'],
  });
  assert.equal(overlap.issues.some((issue) => issue.id === 'keyword_stuffing'), false);

  const stuffed = evaluateAlt({
    alt: '開放式辦公室採用白色桌椅、玻璃隔間與綠植牆，適合商業空間規劃、裝修報價與辦公室設計',
    page: page(),
    image: image(),
    keywordCandidates: ['商業空間規劃', '裝修報價', '辦公室設計'],
  });
  assert.equal(stuffed.issues.some((issue) => issue.id === 'keyword_stuffing'), true);

  // -------------------------------------------------------------------------
  // 填入路由：Framer、Shopify、Bridge 在線、離線 OAuth、非 API 降級
  // -------------------------------------------------------------------------
  assert.equal(
    resolveGrokbotFillRoute({
      platform: 'framer',
      framerProjectConfigured: true,
      framerConnected: true,
      shopifyShopConfigured: false,
      shopifyCredentialConnected: false,
      workerOnline: false,
    }).route,
    'chrome_login_bridge',
  );
  assert.equal(
    resolveGrokbotFillRoute({
      platform: 'shopify',
      framerProjectConfigured: false,
      framerConnected: false,
      shopifyShopConfigured: true,
      shopifyCredentialConnected: true,
      workerOnline: true,
    }).route,
    'chrome_login_bridge',
  );
  const loginProfile = selectChromeProfile({
    profile: {
      info_cache: {
        'Profile 1': { name: 'Shannon Mung', user_name: 'other@example.com' },
        'Profile 2': { name: 'Login', user_name: 'login@example.com', gaia_name: 'Login Chi Fung Asia' },
      },
    },
  }, 'Login');
  assert.equal(loginProfile.directory, 'Profile 2');
  assert.equal(loginProfile.userName, 'login@example.com');
  assert.equal(
    decideChromeAttach({ portOpen: false, chromeRunning: true, profile: loginProfile }).action,
    'fail',
  );
  assert.equal(
    decideChromeAttach({ portOpen: false, chromeRunning: false, profile: loginProfile }).action,
    'launch',
  );
  assert.equal(
    resolveGrokbotFillRoute({
      platform: 'wordpress',
      framerProjectConfigured: false,
      framerConnected: false,
      shopifyShopConfigured: false,
      shopifyCredentialConnected: false,
      workerOnline: true,
    }).route,
    'chrome_login_bridge',
  );
  const queuedOffline = resolveGrokbotFillRoute({
    platform: 'framer',
    framerProjectConfigured: false,
    framerConnected: false,
    shopifyShopConfigured: false,
    shopifyCredentialConnected: false,
    workerOnline: false,
  });
  assert.equal(queuedOffline.route, 'chrome_login_bridge');
  assert.equal(queuedOffline.oauthProvider, null);
  const offlineApi = resolveGrokbotFillRoute({
    platform: 'wordpress',
    framerProjectConfigured: false,
    framerConnected: false,
    shopifyShopConfigured: false,
    shopifyCredentialConnected: false,
    workerOnline: false,
  });
  assert.equal(offlineApi.route, 'handoff_fallback');
  assert.equal(offlineApi.oauthProvider, null);

  // -------------------------------------------------------------------------
  // Bridge DOM：寫入前核對 before_alt
  // -------------------------------------------------------------------------
  const writable = documentOf([
    element('div', {
      children: [
        element('img', { src: 'https://cdn.example.com/office.jpg' }),
        element('textarea', { id: 'attachment-details-alt-text', value: '舊 ALT' }),
      ],
    }),
  ]);
  const filled = fillAltItems(writable, [
    {
      suggestion_id: 's1',
      image_key: 'ik1',
      filename: 'office.jpg',
      image_url: 'https://cdn.example.com/office.jpg',
      before_alt: '舊 ALT',
      after_alt: '新 ALT',
      decorative: false,
    },
  ]);
  assert.equal(filled[0]?.status, 'synced');
  assert.equal(writable.querySelector('#attachment-details-alt-text')?.value, '新 ALT');

  const conflicted = documentOf([
    element('div', {
      children: [
        element('img', { src: 'https://cdn.example.com/office.jpg' }),
        element('textarea', { id: 'attachment-details-alt-text', value: '被人改過' }),
      ],
    }),
  ]);
  const conflict = fillAltItems(conflicted, [
    {
      suggestion_id: 's2',
      image_key: 'ik2',
      filename: 'office.jpg',
      before_alt: '舊 ALT',
      after_alt: '新 ALT',
    },
  ]);
  assert.equal(conflict[0]?.status, 'conflict');
  assert.equal(conflicted.querySelector('textarea')?.value, '被人改過');

  const missing = fillAltItems(documentOf([element('img', { src: 'https://cdn.example.com/none.jpg' })]), [
    { suggestion_id: 's3', image_key: 'ik3', filename: 'office.jpg', before_alt: '', after_alt: '新 ALT' },
  ]);
  assert.equal(missing[0]?.status, 'failed');

  const detailAlt = element('textarea', { id: 'attachment-details-two-column-alt-text', value: '舊 ALT' });
  const save = element('button', { text: 'Save' });
  let saved = false;
  Object.assign(save, { click() { saved = true; } });
  const thumb = element('button', { text: 'office.jpg' });
  const modalDoc = documentOf([thumb]);
  Object.assign(thumb, {
    click() {
      modalDoc.body.children.push(detailAlt, save);
      detailAlt.parentElement = modalDoc.body;
      save.parentElement = modalDoc.body;
    },
  });
  const opened = fillAltItems(modalDoc, [
    {
      suggestion_id: 's4',
      image_key: 'ik4',
      filename: 'office.jpg',
      before_alt: '舊 ALT',
      after_alt: '新 ALT',
    },
  ]);
  assert.equal(opened[0]?.status, 'synced');
  assert.equal(detailAlt.value, '新 ALT');
  assert.equal(saved, true);

  const shopifyAlt = element('textarea', { name: 'alt', value: '舊 ALT' });
  const shopifySave = element('button', { text: '儲存' });
  let shopifySaved = false;
  Object.assign(shopifySave, { click() { shopifySaved = true; } });
  const shopifyThumb = element('img', { src: 'https://cdn.shopify.com/office.jpg' });
  const shopifyDoc = documentOf([shopifyThumb]);
  Object.assign(shopifyThumb, {
    click() {
      shopifyDoc.body.children.push(shopifyAlt, shopifySave);
      shopifyAlt.parentElement = shopifyDoc.body;
      shopifySave.parentElement = shopifyDoc.body;
    },
  });
  const shopifyFilled = fillAltItems(shopifyDoc, [
    {
      suggestion_id: 's5',
      image_key: 'ik5',
      filename: 'office.jpg',
      before_alt: '舊 ALT',
      after_alt: '抽屜 ALT',
    },
  ]);
  assert.equal(shopifyFilled[0]?.status, 'synced');
  assert.equal(shopifyAlt.value, '抽屜 ALT');
  assert.equal(shopifySaved, true);

  // -------------------------------------------------------------------------
  // Google SERP / 圖片搜尋 HTML
  // -------------------------------------------------------------------------
  const serpHtml = `
    <h2>其他人也搜尋了以下項目</h2>
    <div class="y6Uyqe">
      <a href="/search?q=%E4%BC%81%E6%A5%AD%E9%85%92%E6%9C%83%E5%A0%B4%E5%9C%B0"><span>企業酒會場地</span></a>
      <a href="/search?q=%E9%A6%99%E6%AA%B3%E7%A5%9D%E9%85%92%E5%84%80%E5%BC%8F"><span>香檳祝酒儀式</span></a>
    </div>`;
  assert.deepEqual(parseGoogleSerpRelatedHtml(serpHtml, '企業酒會'), ['企業酒會場地', '香檳祝酒儀式']);
  const chromeHtml = `
    <a href="/search?q=%E4%BC%81%E6%A5%AD%E9%85%92%E6%9C%83&udm=39">短片</a>
    <a href="/search?q=%E4%BC%81%E6%A5%AD%E9%85%92%E6%9C%83">登入</a>
    <a href="/search?q=%E4%BC%81%E6%A5%AD%E9%85%92%E6%9C%83%E5%A0%B4%E5%9C%B0">企業酒會場地</a>`;
  assert.deepEqual(parseGoogleSerpRelatedHtml(chromeHtml, '企業酒會'), ['企業酒會場地']);

  const imageHtml = `
    <div>類似圖片</div>
    <a class="NZmxZe" href="/search?q=%E7%B6%AD%E6%B8%AF%E6%B4%BE%E5%B0%8D%E5%A0%B4%E5%9C%B0&udm=2"><span>維港派對場地</span></a>
    <a class="NZmxZe" href="/search?q=%E9%A6%99%E6%AA%B3%E5%A1%94%E4%BD%88%E7%BD%AE&udm=2"><span>香檳塔佈置</span></a>`;
  const imageTerms = parseGoogleImagesRelatedHtml(imageHtml, '企業酒會');
  assert.ok(imageTerms.includes('維港派對場地'));
  assert.ok(imageTerms.includes('香檳塔佈置'));

  // -------------------------------------------------------------------------
  // 外部通道皆空時，模型自造詞不得入快取
  // -------------------------------------------------------------------------
  const inventedImage = image({
    imageKey: 'ik_invented',
    filename: 'party.jpg',
    url: 'https://cdn.example.com/party.jpg',
    nearbyHeading: '',
    nearbyCaption: '',
    nearbyParagraph: '',
  });
  const inventedAdmin = memoryCache();
  installFetch((url, init) => {
    if (url.includes('suggestqueries.google.com')) return jsonResponse(['企業酒會', []]);
    if (url.includes('/v1/responses')) {
      return jsonResponse({
        output: [{ type: 'message', content: [{ type: 'output_text', text: '{"terms":["腦補詞"]}' }] }],
      });
    }
    if (url.includes('api.x.ai')) {
      assertGrokbotRequest(init);
      if (isVisualSeedRequest(init)) {
        return jsonResponse({
          choices: [{
            message: {
              content: JSON.stringify({
                items: [{ image_key: inventedImage.imageKey, visual: '維港舉杯', seed: '企業酒會', decorative: false }],
              }),
            },
          }],
          model: 'grok-4.5',
        });
      }
      return jsonResponse({
        choices: [{
          message: {
            content: JSON.stringify({
              discovered_keywords: { 企業酒會: ['腦補詞'] },
              items: [{
                image_key: inventedImage.imageKey,
                picked_keywords: [],
                alt: '維港夜色中的香檳舉杯',
                short_alt: '維港香檳舉杯',
                alternatives: ['夜色裡的舉杯'],
                decorative: false,
                confidence: 0.9,
                rationale: '寫出維港與香檳',
              }],
            }),
          },
        }],
        model: 'grok-4.5',
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  const invented = await runGrokbotSeoBatch({
    admin: inventedAdmin,
    page: page(),
    images: [inventedImage],
    settings: settings(),
    primaryKeyword: 'b2b hosted event services',
    baseKeywordCandidates: [],
    siteVocabulary: [],
    existingAlts: [],
    fetchFn: globalThis.fetch,
  });
  assert.equal(invented.items.length, 1);
  assert.equal(inventedAdmin.upserts.length, 0);
  assert.equal(
    invented.items[0]?.keywordCandidates.some((candidate) => candidate.keyword === '腦補詞'),
    false,
  );

  // -------------------------------------------------------------------------
  // 貼跨站 URL 不帶舊站關鍵詞；切站後改用新站預設詞
  // -------------------------------------------------------------------------
  assert.equal(
    keywordPayloadForAnalyze({
      keyword: 'b2b hosted event services',
      selectedSiteId: 'event-site',
      matchedSiteId: 'furniture-site',
    }),
    undefined,
  );
  assert.equal(
    keywordPayloadForAnalyze({
      keyword: '訂造辦公桌',
      selectedSiteId: 'furniture-site',
      matchedSiteId: 'furniture-site',
    }),
    '訂造辦公桌',
  );
  assert.equal(
    nextKeywordForSite({
      previousKeyword: 'b2b hosted event services',
      previousSiteId: 'event-site',
      nextSiteId: 'furniture-site',
      siteKeywords: [{ keyword: '訂造辦公桌', level: 'level_1' }],
    }),
    '訂造辦公桌',
  );
  assert.equal(
    nextKeywordForSite({
      previousKeyword: '訂造辦公桌',
      previousSiteId: 'furniture-site',
      nextSiteId: 'furniture-site',
      siteKeywords: [{ keyword: '寫字樓傢俬', level: 'level_1' }],
    }),
    '訂造辦公桌',
  );

  // -------------------------------------------------------------------------
  // 全部生成 / 填入選取：未生成不可批准，生成成功後保留可批准勾選
  // -------------------------------------------------------------------------
  const emptyRow = {
    image: image({ imageKey: 'ik_empty', url: 'https://cdn.example.com/empty.jpg' }),
    suggestion: null,
  };
  const readyRow = {
    image: image({ imageKey: 'ik_ready', url: 'https://cdn.example.com/ready.jpg' }),
    suggestion: {
      image_key: 'ik_ready',
      image_url: 'https://cdn.example.com/ready.jpg',
      status: 'pending',
      decorative: false,
      suggested_alt: '香港辦公室設計的白色桌椅與落地玻璃窗',
      final_alt: '',
      provider: 'grokbot',
      issues: [],
    },
  };
  const failedRow = {
    image: image({ imageKey: 'ik_failed', url: 'https://cdn.example.com/failed.jpg' }),
    suggestion: {
      image_key: 'ik_failed',
      status: 'failed',
      decorative: false,
      suggested_alt: '',
      final_alt: '',
      provider: '',
      issues: [],
    },
  };
  const selectedEmpty = new Set(['ik_empty']);
  assert.equal(isRowUngenerated(emptyRow), true);
  assert.equal(isRowUngenerated(failedRow), true);
  assert.equal(isRowSelectedToGenerate(emptyRow, selectedEmpty), true);
  assert.equal(isRowSelectedApprovable(emptyRow, selectedEmpty), false);
  assert.equal(isRowUngenerated(readyRow), false);
  assert.equal(isRowSelectedApprovable(readyRow, new Set(['ik_ready'])), true);
  assert.deepEqual(
    approvableIdentitiesAfterGenerate([readyRow.suggestion, failedRow.suggestion]),
    ['ik_ready'],
  );

  console.log('alt grokbot tests passed');
} finally {
  globalThis.fetch = realFetch;
}
