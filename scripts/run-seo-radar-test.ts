/**
 * SEO 雷達 · 純函式與接線自測
 *
 * 用法：node scripts/run-seo-radar-test.ts（或 npm run radar:test）
 * 不引入測試框架，與 scripts/run-seo-keywords-page-test.ts 同一風格。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  aggregateGscRows,
  buildSuggestIdeas,
  buildSuggestSeeds,
  clampLimit,
  cleanSeedPhrase,
  dedupeKey,
  domainSeedPhrase,
  isAcronymSeed,
  isUsableKeywordPhrase,
  mergeScanResults,
  normalizeKeywordPhrase,
  parseSuggestPayload,
  passesSeedGate,
  radarWindowStart,
  scoreGscIdea,
  scoreSuggestIdea,
  selectGscIdeas,
  SuggestFormatError,
  attachSuggestChildren,
  canEnqueueRadarIdea,
  classifyRadarRows,
  isEnglishParent,
  isSiteImpressionDrop,
  type RadarIdeaDraft,
} from '../src/lib/seoRadar.ts';
import {
  buildRadarPageRows,
  chooseRadarResource,
  formatRadarCtr,
  judgeRadarCoverage,
  metricsFromTotals,
  radarPeriodsFromEnd,
  nextProbeKeywords,
  selectProbeKeywords,
  shouldShowAfterReview,
  siteTrendFromTotals,
  summarizePageHits,
  type RadarKeywordEvidence,
} from '../src/lib/seoRadarScope.ts';
import {
  MARKET_OPTIONS,
  detectMarket,
  isRadarMarketCode,
} from '../src/lib/seoRadarMarket.ts';
import { buildSeoRadarHash, parseSeoRadarRoute } from '../src/lib/seoRadarRoute.ts';
import {
  filterKeywordsBySource,
  formatKeywordsForCopy,
  keywordsToCsv,
} from '../src/lib/seoKeywordCopy.ts';
import type { ContentKeyword } from '../src/lib/contentTypes.ts';

let passed = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.log(`  ✗ ${name}`);
    throw error;
  }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ============================================================
// 1. 市場判定
// ============================================================
console.log('\n市場判定');

check('香港 .com.hk → zh-HK', () => {
  const market = detectMarket('https://www.bwdesign.com.hk/');
  assert.equal(market.code, 'hk');
  assert.equal(market.hl, 'zh-HK');
  assert.equal(market.gl, 'hk');
});

check('台灣 .tw → zh-TW', () => {
  const market = detectMarket('shop.example.com.tw');
  assert.equal(market.code, 'tw');
  assert.equal(market.hl, 'zh-TW');
});

check('新加坡 .com.sg → en-SG', () => {
  assert.equal(detectMarket('https://brand.com.sg/path?x=1').code, 'sg');
});

check('馬來西亞 .my 與美國 .us', () => {
  assert.equal(detectMarket('https://example.my').code, 'my');
  assert.equal(detectMarket('https://example.us').code, 'us');
});

check('泛用域名／空值／帶 port 一律回香港', () => {
  assert.equal(detectMarket('https://example.com:8443/x').code, 'hk');
  assert.equal(detectMarket('example.io').code, 'hk');
  assert.equal(detectMarket(null).code, 'hk');
  assert.equal(detectMarket('').code, 'hk');
});

check('大寫域名也認得', () => {
  assert.equal(detectMarket('WWW.EXAMPLE.COM.HK').code, 'hk');
});

check('MARKET_OPTIONS 與 isRadarMarketCode 一致', () => {
  assert.equal(MARKET_OPTIONS.length, 5);
  for (const market of MARKET_OPTIONS) {
    assert.ok(isRadarMarketCode(market.code));
  }
  assert.equal(isRadarMarketCode('jp'), false);
  assert.equal(isRadarMarketCode(123), false);
});

// ============================================================
// 2. 字串正規化
// ============================================================
console.log('\n字串正規化');

check('多空白／大小寫／全形空白', () => {
  assert.equal(normalizeKeywordPhrase('  Office   Design '), 'office design');
  assert.equal(normalizeKeywordPhrase('網頁\u3000設計'), '網頁 設計');
  assert.equal(normalizeKeywordPhrase('ＡＢＣ 設計'), 'abc 設計');
  assert.equal(normalizeKeywordPhrase(null), '');
});

check('可用關鍵字長度邊界 2–80', () => {
  assert.equal(isUsableKeywordPhrase('a'), false);
  assert.equal(isUsableKeywordPhrase('ab'), true);
  assert.equal(isUsableKeywordPhrase('a'.repeat(80)), true);
  assert.equal(isUsableKeywordPhrase('a'.repeat(81)), false);
  assert.equal(isUsableKeywordPhrase('  '), false);
  assert.equal(isUsableKeywordPhrase('！！？'), false);
});

console.log('\nGSC 聚合');

check('同詞合併：曝光加總、曝光加權排名、顯示詞取最近日期', () => {
  const rows = aggregateGscRows([
    { query: 'office design', impressions: 3, clicks: 1, position: 8, metric_date: '2026-09-01' },
    { query: 'Office Design', impressions: 2, clicks: 0, position: 6, metric_date: '2026-09-02' },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].impressions, 5);
  assert.equal(rows[0].clicks, 1);
  assert.equal(rows[0].avg_position, 7.2);
  assert.equal(rows[0].ctr, 0.2);
  assert.equal(rows[0].display, 'Office Design');
});

check('曝光 0 的詞不影響平均排名', () => {
  const rows = aggregateGscRows([
    { query: 'seo hk', impressions: 10, clicks: 2, position: 5, metric_date: '2026-09-01' },
    { query: 'seo hk', impressions: 0, clicks: 0, position: 90, metric_date: '2026-09-02' },
  ]);
  assert.equal(rows[0].avg_position, 5);
});

check('零曝光＋不可用詞會被 selectGscIdeas 剔除', () => {
  const ideas = selectGscIdeas([
    { query: 'zero', impressions: 0, clicks: 0, position: 5 },
    { query: 'a', impressions: 100, clicks: 1, position: 3 },
    { query: 'ok word', impressions: 10, clicks: 0, position: 9 },
  ]);
  assert.deepEqual(ideas.map((idea) => idea.keyword), ['ok word']);
  assert.equal(ideas[0].source, 'gsc');
});

check('排序：曝光 → 點擊 → 排名；並受 budget 限制', () => {
  const ideas = selectGscIdeas(
    [
      { query: 'low', impressions: 10, clicks: 0, position: 3 },
      { query: 'same volume more clicks', impressions: 50, clicks: 9, position: 12 },
      { query: 'same volume fewer clicks', impressions: 50, clicks: 1, position: 2 },
      { query: 'top', impressions: 900, clicks: 1, position: 30 },
    ],
    3,
  );
  assert.deepEqual(ideas.map((idea) => idea.keyword), [
    'top',
    'same volume more clicks',
    'same volume fewer clicks',
  ]);
  assert.equal(selectGscIdeas([{ query: 'zz', impressions: 1 }], 0).length, 0);
});

// ============================================================
// 4. 建議詞種子
// ============================================================
console.log('\n建議詞種子');

check('種子分級與順序：GSC 前 5 → 域名 → 站名 → 品牌', () => {
  const seeds = buildSuggestSeeds({
    gscTop: ['kw one', 'kw two', 'kw three', 'kw four', 'kw five', 'kw six', 'kw seven'],
    websiteName: 'BW Design Centre | 網頁設計公司',
    brand: 'BW',
    domainUrl: 'https://bwdesign.com.hk/',
  });
  assert.deepEqual(
    seeds.map((seed) => seed.phrase),
    ['kw one', 'kw two', 'kw three', 'kw four', 'kw five', 'bwdesign', 'BW Design Centre', 'BW'],
  );
  assert.deepEqual(
    seeds.map((seed) => seed.source),
    ['gsc', 'gsc', 'gsc', 'gsc', 'gsc', 'domain', 'site', 'brand'],
  );
});

check('去重、排除單字元、最多 8 個', () => {
  const seeds = buildSuggestSeeds({
    gscTop: ['dup', 'dup', 'a', 'keep me'],
    websiteName: 'dup',
    brand: null,
  });
  assert.deepEqual(seeds.map((seed) => seed.phrase), ['dup', 'keep me']);
  assert.ok(seeds.length <= 8);
});

check('域名種子：food-channels.com → food channels', () => {
  assert.equal(domainSeedPhrase('https://www.food-channels.com/'), 'food channels');
  assert.equal(domainSeedPhrase('foodchannels-catering.com'), 'foodchannels catering');
  assert.equal(domainSeedPhrase('https://example.co.uk'), 'example');
  assert.equal(domainSeedPhrase(''), '');
  assert.equal(domainSeedPhrase(null), '');
});

check('縮寫判定（2–4 個純英文字母）', () => {
  assert.equal(isAcronymSeed('FCC'), true);
  assert.equal(isAcronymSeed('bwa'), true);
  assert.equal(isAcronymSeed('attitude'), false);
  assert.equal(isAcronymSeed('Tea Mikoo'), false);
  assert.equal(isAcronymSeed('開餐廳'), false);
});

check('預篩：縮寫種子只收完整包含縮寫的建議（擋掉復仇者聯盟）', () => {
  assert.equal(passesSeedGate('fcc hk', 'FCC'), true);
  assert.equal(passesSeedGate('fcc analytics', 'FCC'), true);
  assert.equal(passesSeedGate('復仇者聯盟', 'FCC'), false);
  assert.equal(passesSeedGate('復仇者聯盟5', 'FCC'), false);
  assert.equal(passesSeedGate('番茄炒蛋', 'FCC'), false);
  assert.equal(passesSeedGate('FCC', 'FCC'), false); // 等於種子，沒有新資訊
});

check('預篩：中文容許換序、英文不容許拼寫相近', () => {
  assert.equal(passesSeedGate('生暗瘡成因', '暗瘡 成因'), true);
  assert.equal(passesSeedGate('魚尾紋 形成 原因', '魚尾紋 原因'), true);
  assert.equal(passesSeedGate('food channels catering', 'food channels'), true);
  assert.equal(passesSeedGate('mikoolab tea', 'Tea Mikoo'), true);
  assert.equal(passesSeedGate('aptitude test', 'attitude'), false);
  assert.equal(passesSeedGate('beacon', 'BWA'), false);
});

check('判重鍵：忽略空白與標點', () => {
  assert.equal(dedupeKey('fcc hk'), dedupeKey('fcchk'));
  assert.equal(dedupeKey('補肺 保健品'), dedupeKey('補肺保健品'));
  assert.notEqual(dedupeKey('寫字樓設計'), dedupeKey('寫字樓裝修'));
});

check('cleanSeedPhrase 只切常見分隔符', () => {
  assert.equal(cleanSeedPhrase('Foo - Bar'), 'Foo');
  assert.equal(cleanSeedPhrase('Foo｜Bar'), 'Foo');
  assert.equal(cleanSeedPhrase('  Foo  Bar  '), 'Foo Bar');
  assert.equal(cleanSeedPhrase(null), '');
});

// ============================================================
// 5. 建議詞回應解析
// ============================================================
console.log('\n建議詞回應解析');

check('firefox 格式與舊格式', () => {
  assert.deepEqual(parseSuggestPayload(['q', ['a thing', 'b thing']]), ['a thing', 'b thing']);
  assert.deepEqual(parseSuggestPayload(['q', [['a thing', 0], ['b thing', 0]]]), [
    'a thing',
    'b thing',
  ]);
});

check('空建議清單是合法回應', () => {
  assert.deepEqual(parseSuggestPayload(['q', []]), []);
});

check('非陣列／長度不足／第二項非陣列 → SuggestFormatError', () => {
  assert.throws(() => parseSuggestPayload('nope'), SuggestFormatError);
  assert.throws(() => parseSuggestPayload(['q']), SuggestFormatError);
  assert.throws(() => parseSuggestPayload(['q', 'nope']), SuggestFormatError);
  assert.throws(() => parseSuggestPayload(null), SuggestFormatError);
});

check('建議詞轉候選：先預篩、再判重、按種子分級計分', () => {
  const seeds = [
    { phrase: 'kw one', source: 'gsc' as const },
    { phrase: 'fcc', source: 'brand' as const },
  ];
  const seedImpressions = new Map([
    ['kw one', 1000],
    ['fcc', 1000],
  ]);
  const ideas = buildSuggestIdeas({
    suggestions: [
      { seed: 'kw one', keyword: 'kw one 推薦' },
      { seed: 'kw one', keyword: 'kw one 推薦' }, // 重複，判重後只留一個
      { seed: 'kw one', keyword: 'zzz 無關' }, // 與種子零交集 → 預篩丟棄
      { seed: 'fcc', keyword: 'fcc hk' }, // 通過
      { seed: 'fcc', keyword: '復仇者聯盟' }, // 雜訊 → 預篩丟棄
    ],
    seeds,
    seedImpressions,
  });
  assert.deepEqual(
    ideas.map((idea) => idea.keyword),
    ['kw one 推薦', 'fcc hk'],
  );
  assert.equal(ideas[0].source, 'suggest');
  assert.equal(ideas[0].impressions, 0);
  assert.equal(ideas[0].seed_keyword, 'kw one');
  assert.equal(ideas[0].score, 355); // gsc 級別全額
  assert.equal(ideas[1].score, 177.5); // brand 級別 ×0.5
});

// ============================================================
// 6. 評分
// ============================================================
console.log('\n評分');

check('曝光／點擊單調遞增、排名前 10 有加成', () => {
  const base = scoreGscIdea({ impressions: 100, clicks: 0, avg_position: 30 });
  const moreClicks = scoreGscIdea({ impressions: 100, clicks: 4, avg_position: 30 });
  const betterRank = scoreGscIdea({ impressions: 100, clicks: 0, avg_position: 8 });
  assert.ok(moreClicks > base);
  assert.ok(betterRank > base);
  assert.equal(betterRank - base, 25);
});

check('同曝光下 GSC 詞分數高於建議詞', () => {
  const gsc = scoreGscIdea({ impressions: 1000, clicks: 0, avg_position: 40 });
  const suggest = scoreSuggestIdea(1000);
  assert.ok(gsc > suggest);
  assert.equal(scoreSuggestIdea(0), 5);
});

// ============================================================
// 7. 合併與上限
// ============================================================
console.log('\n合併與上限');

function draft(keyword: string, source: 'gsc' | 'suggest', score: number): RadarIdeaDraft {
  return {
    keyword,
    normalized_keyword: normalizeKeywordPhrase(keyword),
    source,
    impressions: source === 'gsc' ? score : 0,
    clicks: 0,
    ctr: null,
    avg_position: null,
    seed_keyword: source === 'gsc' ? null : 'seed',
    score,
  };
}

check('GSC 優先、建議詞去重補位、總數 ≤ 100', () => {
  const gscIdeas = Array.from({ length: 60 }, (_, index) => draft(`gsc phrase ${index}`, 'gsc', 1000 - index));
  const suggestIdeas = Array.from({ length: 50 }, (_, index) => draft(`suggest phrase ${index}`, 'suggest', 10));
  // 前 10 個建議詞與 GSC 詞撞名
  for (let index = 0; index < 10; index += 1) {
    suggestIdeas[index] = draft(`gsc phrase ${index}`, 'suggest', 10);
  }

  const merged = mergeScanResults({ gscIdeas, suggestIdeas });
  assert.equal(merged.length, 100);
  assert.equal(merged[0].source, 'gsc');
  assert.equal(merged.filter((idea) => idea.source === 'suggest').length, 40);
  assert.equal(new Set(merged.map((idea) => idea.normalized_keyword)).size, 100);
});

check('limit 會被收斂到 10–300', () => {
  assert.equal(clampLimit(undefined), 100);
  assert.equal(clampLimit(5), 10);
  assert.equal(clampLimit(999), 300);
  assert.equal(clampLimit('abc'), 100);
  assert.equal(clampLimit(0), 100);

  const merged = mergeScanResults({
    gscIdeas: Array.from({ length: 20 }, (_, index) => draft(`p ${index}`, 'gsc', 20 - index)),
    suggestIdeas: [],
    limit: 3,
  });
  assert.equal(merged.length, 10);
});

check('回看窗口為 28 天（含今天）', () => {
  const now = new Date('2026-11-25T10:00:00.000Z');
  assert.equal(radarWindowStart(28, now), '2026-10-29');
  assert.equal(radarWindowStart(1, now), '2026-11-25');
});

// ============================================================
// 8. 接線契約（防止有人把功能接錯位置／改壞安全規則）
// ============================================================
console.log('\n接線契約');

const appContext = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const toolsCenter = readFileSync(
  join(root, 'src/components/tools-center/ToolsCenterModule.tsx'),
  'utf8',
);
const functionSource = readFileSync(join(root, 'supabase/functions/seo-radar/index.ts'), 'utf8');
const migrationSql = readFileSync(
  join(root, 'supabase/migrations/20261127090000_seo_radar.sql'),
  'utf8',
);
const cronSql = readFileSync(
  join(root, 'supabase/migrations/20261127091000_seo_radar_daily_cron.sql'),
  'utf8',
);

check('菜單：seo-radar 在 ai-keyword 之前、readdy-framer 之後', () => {
  const radar = appContext.indexOf("id: 'seo-radar'");
  const keyword = appContext.indexOf("id: 'ai-keyword'");
  const readdy = appContext.indexOf("id: 'readdy-framer'");
  assert.ok(radar > 0, '找不到 seo-radar 菜單項');
  assert.ok(readdy < radar, 'seo-radar 應在 readdy-framer 之後');
  assert.ok(radar < keyword, 'seo-radar 應在 ai-keyword 之前');
});

check('ToolsCenterModule 有 seo-radar 早退分支', () => {
  assert.match(toolsCenter, /subModule === 'seo-radar'[\s\S]{0,120}<SeoRadarTool \/>/);
});

check('函數入口：write 權限檢查 + cron 只限 service_role', () => {
  // set_daily 走 manage_settings，其餘走 write
  assert.match(
    functionSource,
    /const permission = ADMIN_ONLY_ACTIONS\.has\(action\) \? "manage_settings" : "write"/,
  );
  assert.match(functionSource, /requireAction\(actor, permission\)/);
  assert.match(functionSource, /requireServiceRole\(req\)/);
});

check('H2：backlog 更新帶 pipeline_status 條件', () => {
  assert.match(functionSource, /pipeline_status\.is\.null/);
  assert.match(functionSource, /pipeline_status\.eq\.backlog/);
});

check('migration 只新增：兩張表 + RLS，且不含破壞性語句', () => {
  // 註解會提到「不寫 delete / truncate」，審查只看實際 SQL
  const sql = migrationSql.replace(/--[^\n]*/g, '');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.seo_keyword_ideas/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.seo_radar_runs/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /alter\s+table\s+public\.seo_keywords/i);
  assert.doesNotMatch(
    sql,
    /\bdrop\s+(table|column|policy)\b|\btruncate\b|\bdelete\s+from\b|\balter\s+column\b[\s\S]{0,40}\btype\b|cron\.unschedule/i,
  );
});

check('cron：job 名與 URL 斷言存在，且不 unschedule 既有 job', () => {
  assert.match(cronSql, /seo-radar-daily/);
  assert.match(cronSql, /IF new_cmd NOT LIKE '%\/functions\/v1\/seo-radar%'/);
  assert.doesNotMatch(cronSql, /cron\.unschedule/i);
});

const hookSource = readFileSync(join(root, 'src/hooks/useSeoRadar.ts'), 'utf8');

/** 從 migration 抽出某張表的欄位名（只看 2 空格縮排的欄位定義行，跳過 UNIQUE/CHECK/REFERENCES 續行） */
function tableColumns(table: string): Set<string> {
  const pattern = new RegExp(
    `CREATE TABLE IF NOT EXISTS public\\.${table} \\(([\\s\\S]*?)\\n\\);`,
  );
  const match = pattern.exec(migrationSql);
  assert.ok(match, `migration 找不到 ${table} 的建表語句`);
  const columns = new Set<string>();
  for (const line of match![1].split('\n')) {
    const column = /^ {2}([a-z][a-z0-9_]*)\s+(uuid|text|integer|numeric|timestamptz|jsonb|boolean|date)\b/.exec(line);
    if (column) columns.add(column[1]);
  }
  return columns;
}

/** 抽出 hook 裡的 'a,b,c' 欄位清單常數 */
function stringListConst(source: string, name: string): string[] {
  const match = new RegExp(`const ${name} =\\s*\\n?\\s*'([^']+)';`).exec(source);
  assert.ok(match, `找不到 ${name}`);
  return match![1]
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 抽出 persistIdeas 的 upsert payload 鍵名 */
function ideaPayloadKeys(source: string): string[] {
  const match = /const payload = ideas\.map\(\(idea\) => \(\{([\s\S]*?)\}\)\);/.exec(source);
  assert.ok(match, '找不到 persistIdeas 的 payload');
  return [...match![1].matchAll(/^ {4}([a-z_]+):/gm)].map((item) => item[1]);
}

console.log('\nDB 契約（前端欄位 ↔ migration ↔ 寫庫 payload）');

function addedColumns(sql: string): string[] {
  return [...sql.matchAll(/ADD COLUMN IF NOT EXISTS ([a-z][a-z0-9_]*)/g)].map((match) => match[1]);
}

check('IDEA_COLUMNS 全部存在於 seo_keyword_ideas', () => {
  const columns = tableColumns('seo_keyword_ideas');
  const actionSql = readFileSync(
    join(root, 'supabase/migrations/20261201180000_seo_radar_period_actions.sql'),
    'utf8',
  );
  for (const column of addedColumns(actionSql)) columns.add(column);
  const wanted = stringListConst(hookSource, 'IDEA_COLUMNS');
  assert.ok(wanted.length >= 15, `IDEA_COLUMNS 只解析到 ${wanted.length} 個`);
  for (const column of wanted) {
    assert.ok(columns.has(column), `seo_keyword_ideas 缺欄位 ${column}`);
  }
});

check('RUN_COLUMNS 全部存在於 seo_radar_runs', () => {
  const columns = tableColumns('seo_radar_runs');
  const wanted = stringListConst(hookSource, 'RUN_COLUMNS');
  assert.ok(wanted.length >= 10, `RUN_COLUMNS 只解析到 ${wanted.length} 個`);
  for (const column of wanted) {
    assert.ok(columns.has(column), `seo_radar_runs 缺欄位 ${column}`);
  }
});

check('寫庫 payload 不含不存在的欄位，且不得帶 status', () => {
  const columns = tableColumns('seo_keyword_ideas');
  const actionSql = readFileSync(
    join(root, 'supabase/migrations/20261201180000_seo_radar_period_actions.sql'),
    'utf8',
  );
  for (const column of addedColumns(actionSql)) columns.add(column);
  const keys = ideaPayloadKeys(functionSource);
  assert.ok(keys.length >= 12, `payload 只解析到 ${keys.length} 個鍵`);
  for (const key of keys) {
    assert.ok(columns.has(key), `payload 寫了 migration 沒有的欄位：${key}`);
  }
  // 安全不變量：payload 帶 status 會把既有 adopted / ignored 覆蓋回 new
  assert.equal(keys.includes('status'), false, 'payload 不可包含 status');
});

console.log('\nBug 修正回歸');

check('cron 候選站點包含只有 webandsystem_list.gsc_site_url 的站點', () => {
  assert.match(functionSource, /Boolean\(\(site\.gsc_site_url \?\? ""\)\.trim\(\)\)/);
});

check('delete 會限定站點、只刪 new/ignored，且前端有帶 website_profile_id', () => {
  assert.match(
    functionSource,
    /async function handleDelete[\s\S]{0,900}\.delete\(\)[\s\S]{0,200}eq\("website_profile_id", siteId\)[\s\S]{0,220}in\("status", \["new", "ignored"\]\)/,
  );
  assert.match(hookSource, /action: 'delete'[\s\S]{0,160}website_profile_id: siteId/);
});

check('已忽略的候選詞仍可勾選（否則永遠刪不掉）', () => {
  const tableSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTable.tsx'),
    'utf8',
  );
  assert.match(tableSource, /function isSelectable[\s\S]{0,200}status === 'ignored'/);
  assert.doesNotMatch(tableSource, /canWrite && idea\.status === 'new'/);
});

check('採納範圍與可勾選範圍一致（new + ignored）', () => {
  // 表格讓 ignored 可勾選，後端就不能再把它濾掉（否則勾了卻靜默不採納）
  assert.doesNotMatch(functionSource, /status !== "ignored"/);

  const tableSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTable.tsx'),
    'utf8',
  );
  assert.match(tableSource, /status === 'new' \|\| idea\.status === 'ignored'/);
});

check('UI 不再有「忽略」：改為「刪除」且要二次確認', () => {
  const toolSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTool.tsx'),
    'utf8',
  );
  assert.doesNotMatch(toolSource, /已忽略/);
  assert.match(toolSource, /<DeleteDialog/);

  const dialogSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/DeleteDialog.tsx'),
    'utf8',
  );
  assert.match(dialogSource, /確認刪除/);
  assert.match(dialogSource, /無法復原/);
});

check('候選詞頁碼在篩選後會回夾，不會停在空頁', () => {
  const tableSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTable.tsx'),
    'utf8',
  );
  assert.match(tableSource, /setPage\(\(value\) => Math\.min\(Math\.max\(1, value\), totalPages\)\)/);
});

check('「來源」欄可排序（表頭帶排序按鈕與箭頭）', () => {
  const tableSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTable.tsx'),
    'utf8',
  );
  // 表頭必須走 header() 產生（才會帶排序 icon），不能是純文字 <th>
  assert.match(tableSource, /header\('source', '來源'\)/);
  // 排序鍵要能取到來源值
  assert.match(tableSource, /case 'source':\s*\n\s*return idea\.source;/);
  assert.doesNotMatch(tableSource, /<th[^>]*>\s*來源\s*<\/th>/);
});

console.log('\n全站／每日自動抓取');

const toolSource = readFileSync(
  join(root, 'src/components/tools-center/seo-radar/SeoRadarTool.tsx'),
  'utf8',
);
const hookSrc = readFileSync(join(root, 'src/hooks/useSeoRadar.ts'), 'utf8');

check('右上角：全站抓取是白底一次性按鈕（無播放圖示）', () => {
  assert.match(toolSource, /全站抓取/);
  assert.doesNotMatch(toolSource, /全站自動抓取/);

  const blocks = [
    ...toolSource.matchAll(/<Button[\s\S]{0,900}?全站抓取[\s\S]{0,80}?<\/Button>/g),
  ].map((m) => m[0]);
  assert.equal(blocks.length, 1, `找到 ${blocks.length} 個全站抓取按鈕`);
  assert.match(blocks[0], /variant="outline"/, '應為白底 outline 樣式');
  assert.doesNotMatch(blocks[0], /<Play|<Pause/, '一次性動作不應有播放／暫停圖示');
});

check('每日自動抓取排程是香港時間 08:00', () => {
  const cadence = readFileSync(
    join(root, 'supabase/migrations/20261127190000_seo_radar_cron_0800.sql'),
    'utf8',
  );
  assert.match(cadence, /seo-radar-daily/);
  assert.match(cadence, /'0 0 \* \* \*'/);
  assert.doesNotMatch(cadence, /cron\.unschedule/i);
  assert.match(toolSource, /每天香港時間 08:00/);
  assert.doesNotMatch(toolSource, /每天深夜/);
});

check('每日自動抓取是開關：綠底＋暫停圖示／白底＋播放圖示', () => {
  assert.match(toolSource, /每日自動抓取/);
  assert.match(toolSource, /<Pause size=\{13\}/);
  assert.match(toolSource, /<Play size=\{13\}/);
  assert.match(toolSource, /bg-teal-600 text-white hover:bg-teal-700/);
  assert.match(toolSource, /dailyStatus\?\.enabled \? 'default' : 'outline'/);
});

check('點擊後有二次確認浮層，且說明文字不含技術詞', () => {
  assert.match(toolSource, /<ConfirmActionDialog/);
  const dialogs = [
    ...toolSource.matchAll(/<ConfirmActionDialog[\s\S]*?<\/ConfirmActionDialog>/g),
  ].map((m) => m[0]);
  assert.equal(dialogs.length, 2, `找到 ${dialogs.length} 個確認浮層`);
  for (const dialog of dialogs) {
    assert.doesNotMatch(dialog, /GSC|cron|API|Edge Function|SQL|RPC/i);
  }
});

check('全站抓取開工後可關浮層，每日開關仍要等做完才能關', () => {
  const dialogSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/ConfirmActionDialog.tsx'),
    'utf8',
  );
  assert.match(dialogSource, /dismissWhileBusy/);
  assert.match(dialogSource, /const canDismiss = !busy \|\| dismissWhileBusy/);
  assert.match(dialogSource, /busy && dismissWhileBusy \? '關閉' : '取消'/);
  const dialogs = [
    ...toolSource.matchAll(/<ConfirmActionDialog[\s\S]*?<\/ConfirmActionDialog>/g),
  ].map((m) => m[0]);
  const scanAllDialog = dialogs.find((dialog) => dialog.includes('scanAllOpen'));
  const dailyDialog = dialogs.find((dialog) => dialog.includes('dailyOpen'));
  assert.ok(scanAllDialog, '找不到全站抓取確認框');
  assert.match(scanAllDialog!, /dismissWhileBusy/);
  assert.match(scanAllDialog!, /抓取會繼續/);
  assert.ok(dailyDialog, '找不到每日自動抓取確認框');
  assert.doesNotMatch(dailyDialog!, /dismissWhileBusy/);
  assert.match(toolSource, /if \(!scanAllMountedRef\.current\) return/);
  assert.match(hookSrc, /refreshRef\.current\(\)/);
});

check('每日自動抓取只有管理層可切換（前端與後端一致）', () => {
  assert.match(toolSource, /canManageDaily = can\(\{ role: systemUser\?\.role \?\? null \}, 'manage_settings'\)/);
  assert.match(functionSource, /ADMIN_ONLY_ACTIONS = new Set\(\["set_daily"\]\)/);
  assert.match(functionSource, /"manage_settings"/);
});

check('後端有三個新 action，前端有對應呼叫', () => {
  assert.match(functionSource, /scan_all: handleScanAll/);
  assert.match(functionSource, /cron_status: handleCronStatus/);
  assert.match(functionSource, /set_daily: handleSetDaily/);
  // cron 操作只能經 RPC（cron schema 不對外）
  assert.match(functionSource, /db\.rpc\("seo_radar_set_daily"/);
  assert.match(functionSource, /db\.rpc\("seo_radar_daily_status"\)/);
  assert.match(hookSrc, /action: 'scan_all'/);
  assert.match(hookSrc, /action: 'cron_status'/);
  assert.match(hookSrc, /action: 'set_daily'/);
});

check('cron 開關 RPC 的 migration 只授權 service_role', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261127120000_seo_radar_controls.sql'),
    'utf8',
  );
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.seo_radar_daily_status/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.seo_radar_set_daily/i);
  assert.match(sql, /cron\.alter_job\(job_id := v_jobid, active := p_enabled\)/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.seo_radar_set_daily\(boolean\) FROM PUBLIC, anon, authenticated/i,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.seo_radar_set_daily\(boolean\) TO service_role/i,
  );
});

check('建議詞的來源標籤用「來源」，不再用「種子」', () => {
  const tableSource = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/SeoRadarTable.tsx'),
    'utf8',
  );
  assert.match(tableSource, /來源：\{idea\.seed_keyword\}/);
  assert.doesNotMatch(tableSource, /種子：/);
});

check('全站抓取有併發保護（同時間只跑一個）', () => {
  assert.match(functionSource, /async function assertNoRunningFullScan/);
  assert.match(functionSource, /scan_in_progress/);
  assert.match(functionSource, /meta->>scope/);
  assert.match(functionSource, /await assertNoRunningFullScan\(db\)/);
});

check('切站時會丟棄過期回應（避免顯示別站的詞）', () => {
  assert.match(hookSrc, /const siteIdRef = useRef/);
  assert.match(hookSrc, /siteIdRef\.current !== requestedSite/);
  assert.match(hookSrc, /seq !== refreshSeq\.current/);
});

console.log('\n跳轉與匯入安全');

check('按鈕順序：關鍵字庫 → 採納 → 刪除，且關鍵字庫沒有箭頭圖示', () => {
  assert.match(
    toolSource,
    /onClick=\{\(\) => switchTab\('library'\)\}[\s\S]{0,400}?關鍵字庫[\s\S]{0,400}?採納到關鍵字庫（[\s\S]{0,400}?刪除/,
  );
  assert.doesNotMatch(toolSource, /ArrowUpRight/);
  assert.match(toolSource, /title="會前往「網站內容自動化 → 關鍵字庫」/);
});

check('舊關鍵字庫頁已標記 deprecated，且資料安全提醒已移除', () => {
  const library = readFileSync(
    join(root, 'src/components/tools-center/content/seo/KeywordLibraryView.tsx'),
    'utf8',
  );
  assert.match(library, /@deprecated/);
  assert.doesNotMatch(library, /資料安全提醒/);
  assert.doesNotMatch(library, /返回 SEO 雷達/);
});

check('CSV 匯入預設改為「暫緩」，不再給 backlog 選項', () => {
  const dialog = readFileSync(
    join(root, 'src/components/tools-center/content/seo/KeywordImportDialog.tsx'),
    'utf8',
  );
  assert.match(
    dialog,
    /DEFAULT_IMPORT_PIPELINE_STATUS: ContentKeywordPipelineStatus = 'parked'/,
  );
  assert.doesNotMatch(dialog, /value="backlog"/);
  assert.match(dialog, /會先標為「暫緩」，不會自動生成文章/);
});

console.log('\n關鍵字庫遷移（路由／複製／CSV）');

function makeKeyword(patch: Partial<ContentKeyword> & { keyword: string }): ContentKeyword {
  return {
    id: patch.id ?? patch.keyword,
    website_profile_id: 'ws2',
    normalized_keyword: patch.keyword.trim().toLowerCase(),
    level: 'level_3',
    search_volume: null,
    current_ranking: null,
    target_ranking: null,
    target_page: null,
    difficulty_score: null,
    status: 'monitoring',
    ai_generated: false,
    source: 'import',
    gsc_site_url: null,
    last_gsc_sync_at: null,
    intent: null,
    priority: null,
    cluster: null,
    pipeline_status: null,
    last_used_at: null,
    created_at: '2026-11-26T00:00:00.000Z',
    updated_at: '2026-11-26T00:00:00.000Z',
    ...patch,
  };
}

check('路由：無 query／空字串 → 候選詞', () => {
  assert.deepEqual(parseSeoRadarRoute('#tools-center/seo-radar'), {
    tab: 'candidates',
    site: null,
  });
  assert.deepEqual(parseSeoRadarRoute(''), { tab: 'candidates', site: null });
});

check('路由：tab=library&site=ws58 正確解析', () => {
  assert.deepEqual(parseSeoRadarRoute('#tools-center/seo-radar?tab=library&site=ws58'), {
    tab: 'library',
    site: 'ws58',
  });
});

check('路由：非法 tab／空白 site 安全回落', () => {
  assert.deepEqual(parseSeoRadarRoute('#tools-center/seo-radar?tab=bogus&site=%20'), {
    tab: 'candidates',
    site: null,
  });
});

check('組裝 hash：帶 site 與不帶 site', () => {
  assert.equal(
    buildSeoRadarHash('library', 'ws58'),
    '#tools-center/seo-radar?tab=library&site=ws58',
  );
  assert.equal(buildSeoRadarHash('candidates'), '#tools-center/seo-radar?tab=candidates');
});

check('來源篩選：all／gsc／import', () => {
  const rows = [
    makeKeyword({ keyword: 'a', source: 'gsc' }),
    makeKeyword({ keyword: 'b', source: 'import' }),
    makeKeyword({ keyword: 'c', source: 'manual' }),
  ];
  assert.equal(filterKeywordsBySource(rows, 'all').length, 3);
  assert.deepEqual(
    filterKeywordsBySource(rows, 'gsc').map((row) => row.keyword),
    ['a'],
  );
  assert.deepEqual(
    filterKeywordsBySource(rows, 'import').map((row) => row.keyword),
    ['b'],
  );
});

check('複製文字：去重、保序、略過空白', () => {
  const rows = [
    makeKeyword({ keyword: '寫字樓設計', normalized_keyword: '寫字樓設計' }),
    makeKeyword({ id: 'dup', keyword: '寫字樓設計', normalized_keyword: '寫字樓設計' }),
    makeKeyword({ keyword: '   ' }),
    makeKeyword({ keyword: 'Office 裝修', normalized_keyword: 'office 裝修' }),
  ];
  assert.equal(formatKeywordsForCopy(rows), '寫字樓設計\nOffice 裝修');
});

check('CSV：BOM、表頭、CRLF、逗號跳脫', () => {
  const csv = keywordsToCsv(
    [makeKeyword({ keyword: 'a,b', source: 'gsc', search_volume: 909, current_ranking: 12.9 })],
    (source) => (source === 'gsc' ? 'GSC' : String(source ?? '')),
  );
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('關鍵字,來源,搜尋量,目前排名,建立日期\r\n'));
  assert.ok(csv.includes('"a,b",GSC,909,12.9,'));
  assert.ok(csv.endsWith('\r\n'));
});

check('CSV：引號與換行跳脫', () => {
  const csv = keywordsToCsv([makeKeyword({ keyword: 'he said "hi"\nnext' })], () => '匯入');
  assert.ok(csv.includes('"he said ""hi""\nnext"'));
});

console.log('\n關鍵字庫遷移（接線）');

const panelSource = readFileSync(
  join(root, 'src/components/tools-center/seo-radar/KeywordLibraryPanel.tsx'),
  'utf8',
);
const tabsSource = readFileSync(
  join(root, 'src/components/tools-center/seo-radar/SeoRadarTabs.tsx'),
  'utf8',
);
const contentCenterSource = readFileSync(
  join(root, 'src/components/tools-center/content/ContentAutomationCenter.tsx'),
  'utf8',
);

check('SEO 雷達改用 tab 路由，不再跳 social-automation', () => {
  assert.match(toolSource, /<SeoRadarTabs/);
  assert.match(toolSource, /parseSeoRadarRoute\(/);
  assert.match(toolSource, /buildSeoRadarHash\(/);
  assert.doesNotMatch(toolSource, /tools-center\/social-automation/);
});

check('舊關鍵字庫路由會導向 SEO 雷達', () => {
  assert.match(contentCenterSource, /buildSeoRadarHash\('library', route\.id\)/);
  assert.match(contentCenterSource, /window\.location\.replace/);
  assert.match(contentCenterSource, /if \(isLegacyKeywordsPage\) return null;/);
});

check('新分頁沒有 pipeline／自動生成 UI，也不直接碰 supabase', () => {
  assert.doesNotMatch(panelSource, /pipeline_status/);
  assert.doesNotMatch(panelSource, /啟用生成/);
  assert.doesNotMatch(panelSource, /@\/lib\/supabase/);
  assert.match(tabsSource, /role="tablist"/);
});

check('關鍵字庫分頁可直接換站點，換站會清空選取', () => {
  assert.match(panelSource, /onChangeSite/);
  assert.match(panelSource, /sites: \{ id: string; websiteName: string \}\[\]/);
  assert.match(panelSource, /useEffect\(\(\) => \{[\s\S]{0,80}?setSelectedIds\(new Set\(\)\)[\s\S]{0,40}?\}, \[siteId\]\)/);
  assert.match(toolSource, /sites=\{sites\}/);
  assert.match(toolSource, /onChangeSite=\{changeSite\}/);
});

console.log('\n前後 14 天比較');

const periodNow = new Date('2026-12-01T00:00:00Z');
function periodRow(
  query: string,
  date: string,
  position: number,
  impressions: number,
): RadarIdeaDraft['source'] extends string ? {
  query: string;
  metric_date: string;
  position: number;
  impressions: number;
  clicks: number;
} : never {
  return { query, metric_date: date, position, impressions, clicks: 0 };
}

check('兩期都在第 6 名的高曝光詞是 page1', () => {
  const { ideas } = classifyRadarRows([
    periodRow('生日祝福語', '2026-11-05', 6, 10000),
    periodRow('生日祝福語', '2026-11-20', 6.2, 10000),
  ], { now: periodNow });
  assert.equal(ideas[0]?.action, 'page1');
  assert.equal(ideas.some((idea) => idea.score_reason?.includes('預測')), false);
});

check('11.4 退到 33 且全站沒有腰斬時是 recover', () => {
  const { ideas, siteDrop } = classifyRadarRows([
    periodRow('辦公室裝修', '2026-11-05', 11.4, 1000),
    periodRow('辦公室裝修', '2026-11-20', 33, 994),
  ], { now: periodNow });
  assert.equal(siteDrop, false);
  assert.equal(ideas[0]?.action, 'recover');
  assert.equal(ideas[0]?.score, 1994);
});

check('11.8 到 19.9 是 hold', () => {
  const { ideas } = classifyRadarRows([
    periodRow('屯門到會', '2026-11-05', 11.8, 80),
    periodRow('屯門到會', '2026-11-20', 19.9, 94),
  ], { now: periodNow });
  assert.equal(ideas[0]?.action, 'hold');
});

check('全站曝光跌超過 40% 時不標 recover', () => {
  const rows = [
    periodRow('辦公室裝修', '2026-11-05', 11.4, 1000),
    periodRow('辦公室裝修', '2026-11-20', 33, 100),
    periodRow('其他', '2026-11-05', 5, 5000),
    periodRow('其他', '2026-11-20', 5, 100),
  ];
  const { ideas, siteDrop } = classifyRadarRows(rows, { now: periodNow });
  assert.equal(siteDrop, true);
  assert.equal(isSiteImpressionDrop(6000, 200), true);
  assert.equal(ideas.some((idea) => idea.action === 'recover'), false);
});

check('sauvignon blan 不是 sauvignon blanc 的父詞，辦公室設計公司是子詞', () => {
  assert.equal(isEnglishParent('sauvignon blan', 'sauvignon blanc'), false);
  const { ideas } = classifyRadarRows([
    periodRow('辦公室設計', '2026-11-05', 12, 400),
    periodRow('辦公室設計', '2026-11-20', 28, 400),
    periodRow('辦公室設計公司', '2026-11-05', 14, 200),
    periodRow('辦公室設計公司', '2026-11-20', 30, 200),
  ], { now: periodNow });
  const child = ideas.find((idea) => idea.keyword === '辦公室設計公司');
  assert.equal(child?.parent_keyword, '辦公室設計');
  assert.equal(child?.is_primary, false);
});

check('外地城市建議詞不掛上，hold 主詞才可在沒有落地頁時進 blog', () => {
  const parents = classifyRadarRows([
    periodRow('office interior design', '2026-11-05', 12, 200),
    periodRow('office interior design', '2026-11-20', 16, 200),
  ], { now: periodNow }).ideas;
  const children = attachSuggestChildren([
    { seed: 'office interior design', keyword: 'office interior designers in delhi' },
    { seed: 'office interior design', keyword: 'office interior design hk' },
  ], parents);
  assert.equal(children.some((idea) => /delhi/i.test(idea.keyword)), false);
  assert.equal(children[0]?.is_primary, false);
  assert.equal(children[0]?.score, 0);
  assert.equal(canEnqueueRadarIdea({ ...parents[0], landing_checked: true, target_url: null, page_query_status: 'empty' }), false);
  assert.equal(canEnqueueRadarIdea({ ...parents[0], landing_checked: true, target_url: 'https://example.com', page_kind: 'page', page_query_status: 'ok' }), false);
  assert.equal(canEnqueueRadarIdea({ action: 'hold', is_primary: true, landing_checked: true, page_kind: 'review', target_url: 'https://example.com/a' }), false);
  assert.equal(canEnqueueRadarIdea({ action: 'recover', is_primary: true, landing_checked: true }), false);
  assert.equal(canEnqueueRadarIdea({ action: 'hold', is_primary: true, landing_checked: false, page_query_status: 'unchecked' }), false);
  assert.equal(canEnqueueRadarIdea({ action: 'hold', is_primary: true, landing_checked: true, page_query_status: 'failed' }), false);
});

console.log('\n頁面比較（v2）');

function evidence(patch: Partial<RadarKeywordEvidence> & Pick<RadarKeywordEvidence, 'keyword' | 'action'>): RadarKeywordEvidence {
  const early = patch.early ?? metricsFromTotals(240, 20, 12.1);
  const late = patch.late ?? metricsFromTotals(260, 8, 21);
  return {
    keyword: patch.keyword,
    action: 'recover',
    normalized: patch.keyword,
    isPrimary: true,
    early,
    late,
    earlyObserved: true,
    lateObserved: true,
    reason: '平均排名由 12.1 降至 21.0；曝光由 240 增至 260',
    queryStatus: 'ok',
    earlyPages: [{ url: 'https://example.com/a', impressions: 200 }],
    latePages: [{ url: 'https://example.com/a', impressions: 180 }],
    earlyTied: false,
    lateTied: false,
    ...patch,
  };
}

const readyCoverage = {
  siteUrl: 'sc-domain:example.com',
  report: 'query' as const,
  requestedStart: '2026-11-02',
  requestedEnd: '2026-11-29',
  observedStart: '2026-11-02',
  observedEnd: '2026-11-29',
  dataState: 'final' as const,
  writeState: 'complete' as const,
  truncated: false,
};

check('資料延遲時，截止日用最後定稿日，窗口仍是完整 28 日', () => {
  const verdict = judgeRadarCoverage({
    choice: { status: 'ready', siteUrl: 'sc-domain:example.com', options: [] },
    query: readyCoverage,
  });
  assert.equal(verdict.comparable, true);
  assert.equal(verdict.dataThrough, '2026-11-29');
  assert.deepEqual(verdict.window, radarPeriodsFromEnd('2026-11-29'));
  assert.equal(verdict.window?.start, '2026-11-02');
  assert.equal(verdict.window?.earlyEnd, '2026-11-15');
  assert.equal(verdict.window?.lateStart, '2026-11-16');
  assert.notEqual(verdict.window?.end, '2026-12-02');
});

check('低流量某日沒有詞列，只要同步範圍已完成，仍可比較', () => {
  const verdict = judgeRadarCoverage({
    choice: { status: 'ready', siteUrl: 'sc-domain:example.com', options: [] },
    query: readyCoverage,
    detailTruncated: false,
  });
  assert.equal(verdict.comparable, true);
  assert.equal(verdict.code, 'ok');
});

check('暫定資料、部分寫入、截斷、缺期都不能比較', () => {
  const choice = { status: 'ready' as const, siteUrl: 'sc-domain:example.com', options: [] };
  assert.equal(judgeRadarCoverage({
    choice,
    query: { ...readyCoverage, dataState: 'all' },
  }).code, 'provisional');
  assert.equal(judgeRadarCoverage({
    choice,
    query: { ...readyCoverage, writeState: 'partial' },
  }).code, 'partial_write');
  assert.equal(judgeRadarCoverage({
    choice,
    query: { ...readyCoverage, truncated: true },
  }).code, 'truncated');
  assert.equal(judgeRadarCoverage({
    choice,
    query: readyCoverage,
    detailTruncated: true,
  }).code, 'truncated');
  assert.equal(judgeRadarCoverage({
    choice,
    query: { ...readyCoverage, requestedStart: '2026-11-10' },
  }).code, 'missing_period');
  assert.equal(judgeRadarCoverage({
    choice: { status: 'unbound', siteUrl: null, options: [] },
    query: null,
  }).code, 'no_resource');
});

check('多個資源未指定主資源時不合併；指定後只用那一個', () => {
  const many = chooseRadarResource({
    explicitUrl: null,
    mappedUrls: ['https://b.example/', 'https://a.example/'],
  });
  assert.equal(many.status, 'choose');
  assert.equal(many.siteUrl, null);
  const chosen = chooseRadarResource({
    explicitUrl: 'https://a.example/',
    mappedUrls: ['https://b.example/', 'https://a.example/'],
  });
  assert.equal(chosen.status, 'ready');
  assert.equal(chosen.siteUrl, 'https://a.example/');
  assert.equal(chooseRadarResource({ mappedUrls: ['https://only.example/'] }).siteUrl, 'https://only.example/');
});

check('沒有整站證據時不把查詢列的下跌當成站點下跌', () => {
  assert.equal(siteTrendFromTotals(false, { early: 1000, late: 100 }, isSiteImpressionDrop), 'unverified');
  const { ideas, siteDrop } = classifyRadarRows([
    periodRow('辦公室裝修', '2026-11-05', 11.4, 1000),
    periodRow('辦公室裝修', '2026-11-20', 33, 100),
  ], { splitDate: '2026-11-16', siteDrop: false });
  assert.equal(siteDrop, false);
  assert.equal(ideas[0]?.action, 'recover');
});

check('排名下跌且曝光上升時，理由引用這兩個數字', () => {
  const { ideas } = classifyRadarRows([
    { query: '生日蛋糕', metric_date: '2026-11-05', position: 12.1, impressions: 240, clicks: 10 },
    { query: '生日蛋糕', metric_date: '2026-11-20', position: 21, impressions: 260, clicks: 8 },
  ], { splitDate: '2026-11-16', siteDrop: false });
  assert.equal(ideas[0]?.action, 'recover');
  assert.match(ideas[0]?.score_reason ?? '', /平均排名由 12\.1 降至 21\.0/);
  assert.match(ideas[0]?.score_reason ?? '', /曝光由 240 增至 260/);
  assert.doesNotMatch(ideas[0]?.score_reason ?? '', /曝光下降/);
  assert.equal(formatRadarCtr(10, 240), '4.2%');
  assert.equal(formatRadarCtr(8, 260), '3.1%');
  assert.equal(formatRadarCtr(0, 0), '—');
});

check('兩期都在前十的理由直接寫明', () => {
  const { ideas } = classifyRadarRows([
    periodRow('生日祝福語', '2026-11-05', 6, 10000),
    periodRow('生日祝福語', '2026-11-20', 6.2, 10000),
  ], { splitDate: '2026-11-16' });
  assert.match(ideas[0]?.score_reason ?? '', /兩期平均排名均在前十（前期 6\.0、本期 6\.2）/);
});

check('同頁、更替、並列、單期、無列會分成不同列', () => {
  const same = evidence({ keyword: '詞甲', normalized: '詞甲' });
  const sameAgain = evidence({
    keyword: '詞乙',
    normalized: '詞乙',
    action: 'hold',
    early: metricsFromTotals(80, 4, 12),
    late: metricsFromTotals(90, 5, 14),
    reason: 'hold',
  });
  const third = evidence({
    keyword: '詞丙',
    normalized: '詞丙',
    action: 'hold',
    early: metricsFromTotals(30, 1, 9),
    late: metricsFromTotals(40, 1, 11),
    reason: 'hold',
  });
  const replaced = evidence({
    keyword: '詞丁',
    normalized: '詞丁',
    latePages: [{ url: 'https://example.com/b', impressions: 90 }],
  });
  const tied = summarizePageHits([
    { url: 'https://example.com/a', impressions: 50 },
    { url: 'https://example.com/b', impressions: 50 },
  ]);
  assert.equal(tied.tied, true);
  const tieKeyword = evidence({
    keyword: '詞戊',
    normalized: '詞戊',
    earlyPages: tied.pages,
    earlyTied: true,
  });
  const onePeriod = evidence({
    keyword: '詞己',
    normalized: '詞己',
    latePages: [],
  });
  const empty = evidence({
    keyword: '詞庚',
    normalized: '詞庚',
    queryStatus: 'empty',
    earlyPages: [],
    latePages: [],
  });
  const rows = buildRadarPageRows({
    keywords: [same, sameAgain, third, replaced, tieKeyword, onePeriod, empty],
    suggestions: [{ keyword: '延伸甲', parentKeyword: '詞甲' }],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  });
  const page = rows.find((row) => row.pageKey === 'page:https://example.com/a');
  assert.equal(page?.evidence.keywords.length, 3);
  assert.equal(page?.evidence.suggestions.length, 1);
  assert.equal(page?.evidence.suggestions[0]?.keyword, '延伸甲');
  assert.equal(rows.filter((row) => row.kind === 'page').length, 1);
  assert.equal(rows.find((row) => row.representativeKeyword === '詞丁')?.reviewReason, 'replaced');
  assert.deepEqual(rows.find((row) => row.representativeKeyword === '詞丁')?.urls, [
    'https://example.com/a',
    'https://example.com/b',
  ]);
  assert.equal(rows.find((row) => row.representativeKeyword === '詞戊')?.reviewReason, 'tie');
  assert.equal(rows.find((row) => row.representativeKeyword === '詞己')?.reviewReason, 'one_period');
  assert.equal(rows.find((row) => row.representativeKeyword === '詞庚')?.reviewReason, 'empty');
  assert.equal(rows[0]?.bucket, 'recover_clicks');
  assert.deepEqual(buildRadarPageRows({
    keywords: [third, same, sameAgain],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  }).map((row) => row.pageKey), buildRadarPageRows({
    keywords: [sameAgain, third, same],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  }).map((row) => row.pageKey));
});

check('首批只查 12 個主詞，超出的留待下一批', () => {
  const ideas = Array.from({ length: 13 }, (_, index) => evidence({
    keyword: `詞${index}`,
    normalized: `詞${String(index).padStart(2, '0')}`,
    action: index % 2 === 0 ? 'hold' : 'recover',
  }));
  assert.equal(selectProbeKeywords(ideas).length, 12);
  assert.equal(selectProbeKeywords(ideas)[0]?.keyword, '詞0');
  assert.equal(selectProbeKeywords(ideas).some((idea) => idea.keyword === '詞12'), false);
});

check('相同指紋不再提醒；排名再跌且點擊減少才重新出現', () => {
  const keyword = evidence({ keyword: '詞甲', normalized: '詞甲' });
  const [row] = buildRadarPageRows({
    keywords: [keyword],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  });
  const review = {
    fingerprint: row.fingerprint,
    keywords: [{ normalized: '詞甲', latePosition: 21, lateClicks: 8 }],
  };
  assert.equal(shouldShowAfterReview(row, review), false);
  const changed = evidence({
    keyword: '詞甲',
    normalized: '詞甲',
    late: metricsFromTotals(300, 8, 21),
    reason: '曝光變了',
  });
  const [impressionOnly] = buildRadarPageRows({
    keywords: [changed],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  });
  assert.notEqual(impressionOnly.fingerprint, row.fingerprint);
  assert.equal(shouldShowAfterReview(impressionOnly, review), false);
  const worse = evidence({
    keyword: '詞甲',
    normalized: '詞甲',
    late: metricsFromTotals(260, 3, 28),
    reason: '再跌',
  });
  const [resurfaced] = buildRadarPageRows({
    keywords: [worse],
    periodStart: '2026-11-02',
    periodEnd: '2026-11-29',
  });
  assert.equal(shouldShowAfterReview(resurfaced, review), true);
});

check('待檢視頁面路由可解析，預設仍是候選詞', () => {
  assert.equal(parseSeoRadarRoute('#tools-center/seo-radar').tab, 'candidates');
  assert.deepEqual(parseSeoRadarRoute('#tools-center/seo-radar?tab=pages&site=ws2'), {
    tab: 'pages',
    site: 'ws2',
  });
});

check('定稿同步沒有詞列時，用請求截止日比較；範圍不夠則缺期', () => {
  const empty = judgeRadarCoverage({
    choice: { status: 'ready', siteUrl: 'sc-domain:example.com', options: [] },
    query: { ...readyCoverage, observedStart: null, observedEnd: null },
  });
  assert.equal(empty.comparable, true);
  assert.equal(empty.dataThrough, '2026-11-29');
  const short = judgeRadarCoverage({
    choice: { status: 'ready', siteUrl: 'sc-domain:example.com', options: [] },
    query: {
      ...readyCoverage,
      observedStart: null,
      observedEnd: null,
      requestedStart: '2026-11-20',
      requestedEnd: '2026-11-29',
    },
  });
  assert.equal(short.comparable, false);
  assert.equal(short.code, 'missing_period');
});

check('查頁先處理點擊減少的下滑詞', () => {
  const hold = evidence({
    keyword: '維持詞',
    normalized: '維持詞',
    action: 'hold',
    early: metricsFromTotals(5000, 100, 12),
    late: metricsFromTotals(8000, 120, 11),
    queryStatus: 'unchecked',
  });
  const recover = evidence({
    keyword: '下滑詞',
    normalized: '下滑詞',
    action: 'recover',
    early: metricsFromTotals(200, 30, 12),
    late: metricsFromTotals(180, 10, 22),
    queryStatus: 'unchecked',
  });
  assert.equal(nextProbeKeywords([hold, recover], 1)[0]?.keyword, '下滑詞');
  const afterFirst = [
    { ...recover, queryStatus: 'ok' as const },
    hold,
  ];
  assert.equal(nextProbeKeywords(afterFirst, 1)[0]?.keyword, '維持詞');
  assert.equal(nextProbeKeywords(afterFirst, 1, ['failed']).length, 0);
});

check('介面與後端都不把空結果或待核對送進自動寫稿，且掃描不呼叫模型', () => {
  const adoptDialog = readFileSync(
    join(root, 'src/components/tools-center/seo-radar/AdoptDialog.tsx'),
    'utf8',
  );
  const publishSource = readFileSync(
    join(root, 'supabase/functions/seo-radar/publish.ts'),
    'utf8',
  );
  assert.doesNotMatch(adoptDialog, /pipeline_status/);
  assert.doesNotMatch(adoptDialog, /加入自動生成佇列/);
  assert.match(functionSource, /canEnqueueRadarIdea\(idea\)/);
  assert.doesNotMatch(functionSource, /contentLlm|grok|gemini/i);
  assert.doesNotMatch(publishSource, /contentLlm|grok|gemini/i);
  assert.doesNotMatch(hookSrc, /from\('seo_radar_runs'\)/);
  assert.match(publishSource, /seo_radar_publish_scan/);
  assert.match(publishSource, /queryCoverage\?\.observedEnd/);
  assert.match(publishSource, /nextProbeKeywords\(bundle\.keywords/);
  const syncSource = readFileSync(join(root, 'supabase/functions/sync-gsc/index.ts'), 'utf8');
  assert.match(syncSource, /gsc_sync_coverage/);
  const migration = readFileSync(
    join(root, 'supabase/migrations/20261202140000_seo_radar_pages.sql'),
    'utf8',
  );
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.seo_radar_publish_scan\(uuid\) FROM PUBLIC, anon, authenticated/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.seo_radar_publish_scan\(uuid\) TO service_role/i);
});

console.log(`\nSEO 雷達自測：${passed} 項全部通過\n`);
