import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesWorkflowView } from '../src/components/talent/kolWorkflow.ts';
import {
  DEFAULT_KOL_PILL_FILTERS,
  matchesKolPillFilters,
  MODERN_ALL_VIEW_DESCRIPTION,
  type KolPillFilters,
} from '../src/components/talent/kolWorkflow.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const newBeauty = {
  primary_category: 'both',
  lifecycle_status: 'unprocessed',
  source_system: 'beauty18',
};
assert.equal(matchesWorkflowView(newBeauty, 'all'), false);
assert.equal(matchesWorkflowView(newBeauty, 'food'), false);
assert.equal(matchesWorkflowView(newBeauty, 'beauty'), false);
assert.equal(matchesWorkflowView(newBeauty, 'new-beauty'), true);
assert.equal(
  matchesWorkflowView({ ...newBeauty, lifecycle_status: 'shortlist' }, 'new-beauty'),
  false
);
assert.equal(
  matchesWorkflowView({ ...newBeauty, lifecycle_status: 'shortlist' }, 'shortlist'),
  true
);
assert.equal(
  matchesWorkflowView({ ...newBeauty, lifecycle_status: 'meeting' }, 'meeting'),
  true
);
assert.equal(
  matchesWorkflowView({ ...newBeauty, lifecycle_status: 'star' }, 'star'),
  true
);

const olderBeauty = {
  primary_category: 'beauty',
  lifecycle_status: 'unprocessed',
  source_system: 'excel',
};
assert.equal(matchesWorkflowView(olderBeauty, 'beauty'), true);
assert.equal(matchesWorkflowView(olderBeauty, 'new-beauty'), false);
assert.equal(matchesWorkflowView(olderBeauty, 'all'), true);
assert.equal(matchesWorkflowView(olderBeauty, 'food'), false);

const food = {
  primary_category: 'food',
  lifecycle_status: 'unprocessed',
  source_system: 'emailmeform',
};
assert.equal(matchesWorkflowView(food, 'food'), true);
assert.equal(matchesWorkflowView(food, 'all'), true);
assert.equal(matchesWorkflowView(food, 'new-beauty'), false);
assert.equal(matchesWorkflowView({ ...food, lifecycle_status: 'shortlist' }, 'food'), false);

// ---------------------------------------------------------------------
// 現代版面的藥丸篩選：三個維度各自獨立，且「全部」真的含新美容。
// ---------------------------------------------------------------------

const pillBase = (
  overrides: Partial<KolPillFilters> = {}
): KolPillFilters => ({ ...DEFAULT_KOL_PILL_FILTERS, ...overrides });

// 預設：只看未處理，但新美容的人也必須在裡面（舊 all 視圖排除了它們）。
assert.equal(matchesKolPillFilters(newBeauty, DEFAULT_KOL_PILL_FILTERS), true);
assert.equal(matchesKolPillFilters(food, DEFAULT_KOL_PILL_FILTERS), true);
assert.equal(
  matchesKolPillFilters({ ...food, lifecycle_status: 'shortlist' }, DEFAULT_KOL_PILL_FILTERS),
  false,
  '預設只顯示未處理'
);
assert.equal(MODERN_ALL_VIEW_DESCRIPTION.includes('新美容'), true);

// 類型藥丸：多選=OR；「美食+美容」的人同時算美食也算美容。
assert.equal(matchesKolPillFilters(newBeauty, pillBase({ categories: ['beauty'] })), true);
assert.equal(matchesKolPillFilters(newBeauty, pillBase({ categories: ['food'] })), true);
assert.equal(matchesKolPillFilters(food, pillBase({ categories: ['beauty'] })), false);
assert.equal(
  matchesKolPillFilters(food, pillBase({ categories: ['beauty', 'food'] })),
  true,
  '類型多選是 OR'
);
assert.equal(
  matchesKolPillFilters(
    { ...food, primary_category: 'other' },
    pillBase({ categories: ['food', 'beauty'] })
  ),
  false,
  '其他類別不應被美食/美容帶進來'
);
assert.equal(
  matchesKolPillFilters(
    { ...food, primary_category: 'other' },
    pillBase({ categories: ['other'] })
  ),
  true
);

// 來源藥丸：只看新美容時，非 beauty18 的人全部排除。
assert.equal(matchesKolPillFilters(food, pillBase({ newBeautyOnly: true })), false);
assert.equal(matchesKolPillFilters(newBeauty, pillBase({ newBeautyOnly: true })), true);
assert.equal(
  matchesKolPillFilters(
    { ...olderBeauty, lifecycle_status: 'cooperated' },
    pillBase({ newBeautyOnly: true, statuses: [] })
  ),
  false
);

// 狀態藥丸：空選=不限；多選=OR。
assert.equal(
  matchesKolPillFilters({ ...food, lifecycle_status: 'cooperated' }, pillBase({ statuses: [] })),
  true,
  '狀態全部未點亮 = 不限狀態'
);
assert.equal(
  matchesKolPillFilters(
    { ...food, lifecycle_status: 'cooperated' },
    pillBase({ statuses: ['unprocessed', 'cooperated'] })
  ),
  true
);
assert.equal(
  matchesKolPillFilters({ ...food, lifecycle_status: 'star' }, pillBase({ statuses: ['cooperated'] })),
  false
);

// 跨維度是 AND。
assert.equal(
  matchesKolPillFilters(
    { ...newBeauty, lifecycle_status: 'cooperated' },
    pillBase({ newBeautyOnly: true, categories: ['beauty'], statuses: ['cooperated'] })
  ),
  true
);
assert.equal(
  matchesKolPillFilters(
    { ...newBeauty, lifecycle_status: 'unprocessed' },
    pillBase({ newBeautyOnly: true, statuses: ['cooperated'] })
  ),
  false
);

// 回歸保護：經典版面的 all 視圖仍然排除新美容（行為不變）。
assert.equal(matchesWorkflowView(newBeauty, 'all'), false);

const srcDir = join(root, 'src');
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}
const appSources = walk(srcDir).filter((path) => /\.(ts|tsx)$/.test(path));
for (const path of appSources) {
  const text = readFileSync(path, 'utf8');
  assert.equal(text.includes('kol_new_beauty'), false, path);
}

console.log('kol workflow view tests passed');
