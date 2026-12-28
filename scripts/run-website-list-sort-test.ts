/**
 * 網站列表欄位排序：點欄標題切換升冪／降冪。
 * 執行：npx tsx scripts/run-website-list-sort-test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WebsiteProfileFull } from '../src/types/app';
import {
  defaultWebsiteListSortDir,
  nextWebsiteListSort,
  sortWebsiteList,
  type WebsiteListSortContext,
} from '../src/lib/websiteListSort';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const listSrc = readFileSync(join(root, 'src/components/website/WebsiteModule.tsx'), 'utf8');

assert.match(listSrc, /WebsiteListSortableTh/);
assert.match(listSrc, /sortWebsiteList/);
assert.match(listSrc, /nextWebsiteListSort/);
assert.match(listSrc, /useState<WebsiteListSortKey>\('hours'\)/);
assert.match(listSrc, /useState<WebsiteListSortDir>\('desc'\)/);
assert.match(listSrc, /label="名稱"/);
assert.match(listSrc, /label="類型"/);
assert.match(listSrc, /label="項目類型"/);
assert.match(listSrc, /label="LEVEL"/);
assert.match(listSrc, /label="平台"/);
assert.match(listSrc, /label="公司"/);
assert.match(listSrc, /label="品牌"/);
assert.match(listSrc, /label="狀態"/);
assert.match(listSrc, /label="最近14天流量"/);
assert.match(listSrc, /label="最近14天流量趨勢"/);
assert.match(listSrc, /label="近30天費用"/);
assert.match(listSrc, /label="工時"/);
assert.match(listSrc, />操作<\/th>/);
assert.doesNotMatch(listSrc, /\.sort\(\(a, b\) => b\.totalHours - a\.totalHours\)/);

assert.equal(defaultWebsiteListSortDir('hours'), 'desc');
assert.equal(defaultWebsiteListSortDir('traffic'), 'desc');
assert.equal(defaultWebsiteListSortDir('cost'), 'desc');
assert.equal(defaultWebsiteListSortDir('name'), 'asc');
assert.deepEqual(nextWebsiteListSort('hours', 'desc', 'hours'), { key: 'hours', dir: 'asc' });
assert.deepEqual(nextWebsiteListSort('hours', 'desc', 'name'), { key: 'name', dir: 'asc' });
assert.deepEqual(nextWebsiteListSort('name', 'asc', 'traffic'), { key: 'traffic', dir: 'desc' });

function site(partial: Partial<WebsiteProfileFull> & Pick<WebsiteProfileFull, 'id' | 'websiteName'>): WebsiteProfileFull {
  return {
    companyId: 'c1',
    brandId: 'b1',
    platform: 'wordpress',
    level: 3,
    status: 'live',
    pagesCount: 0,
    articlesCount: 0,
    videosCount: 0,
    socialPostsCount: 0,
    keywordsCount: 0,
    pluginsCount: 0,
    totalHours: 0,
    ...partial,
  };
}

const rows = [
  site({ id: 'a', websiteName: 'Beta', totalHours: 4, company: 'BW', brand: 'BWA', level: 2, status: 'live', profileType: 'website' }),
  site({ id: 'b', websiteName: 'Alpha', totalHours: 12, company: 'CFB', brand: 'FCC', level: 1, status: 'development', profileType: 'system' }),
  site({ id: 'c', websiteName: 'Gamma', totalHours: 8, company: '', brand: '', level: 4, status: 'archived', profileType: 'website' }),
];

const context: WebsiteListSortContext = {
  trafficByWebsiteId: new Map([
    ['a', { currentUsers: 40, dailyUsers: [1, 2, 3, 8] }],
    ['b', { currentUsers: 90, dailyUsers: [9, 6, 3, 1] }],
  ]),
  hostingCostByWebsiteId: new Map([
    ['a', { costUsd: 12, linkedCount: 1 }],
    ['c', { costUsd: 3, linkedCount: 1 }],
  ]),
  projectCategoryOf: (row) => {
    if (row.id === 'a') return { category: 'client', clientName: 'Zed' };
    if (row.id === 'b') return { category: 'internal' };
    return { category: 'unknown' };
  },
};

assert.deepEqual(
  sortWebsiteList(rows, 'hours', 'desc', context).map((row) => row.id),
  ['b', 'c', 'a'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'name', 'asc', context).map((row) => row.id),
  ['b', 'a', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'type', 'asc', context).map((row) => row.id),
  ['b', 'a', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'level', 'asc', context).map((row) => row.id),
  ['b', 'a', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'status', 'asc', context).map((row) => row.id),
  ['a', 'c', 'b'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'company', 'asc', context).map((row) => row.id),
  ['a', 'b', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'traffic', 'desc', context).map((row) => row.id),
  ['b', 'a', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'trend', 'desc', context).map((row) => row.id),
  ['a', 'b', 'c'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'cost', 'desc', context).map((row) => row.id),
  ['a', 'c', 'b'],
);
assert.deepEqual(
  sortWebsiteList(rows, 'category', 'asc', context).map((row) => row.id),
  ['b', 'c', 'a'],
);

console.log('website list sort: ok');
