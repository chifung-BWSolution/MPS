/**
 * 列表控制列：方案 C，底列固定「重置」與「n 項搜尋結果 / n 項資料」。
 * 執行：npx tsx scripts/run-page-controls-test.ts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path, { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

const controls = read('src/components/layout/PageControls.tsx');
assert.match(controls, /重置/);
assert.match(controls, /項搜尋結果/);
assert.match(controls, /項資料/);
assert.match(controls, /更多篩選/);
assert.match(controls, /PAGE_SELECT_TRIGGER_CLASS/);
assert.match(controls, /w-\[156px\]/);
assert.match(controls, /page-filter-controls/);
assert.match(controls, /placeholder:text-\[#0d1a2d\]/);
assert.match(controls, /data-\[placeholder\]:text-\[#0d1a2d\]/);
assert.match(controls, /PAGE_PILL_GROUP_CLASS/);
assert.match(controls, /PAGE_PILL_ROW_CLASS/);
assert.match(controls, /flex flex-wrap items-center gap-2/);
assert.match(controls, /inline-flex w-fit max-w-full/);
assert.match(controls, /bg-white p-1/);
assert.match(controls, /px-3 py-1.5 text-\[12px\]/);
assert.match(controls, /bg-teal-600 text-white/);
assert.match(controls, /grid grid-cols-2 gap-3 xl:grid-cols-4/);
assert.match(controls, /px-4 py-3 text-left shadow-card/);
assert.match(controls, /text-\[22px\] font-bold tabular-nums/);
const resultBarSource = controls.slice(controls.indexOf('export function PageFilterResultBar'));
assert.ok(resultBarSource.indexOf('項搜尋結果') > -1, '底列要有搜尋結果筆數');
assert.ok(
  resultBarSource.indexOf('項搜尋結果') < resultBarSource.indexOf('重置'),
  '所有列表底列的筆數與「重置」並排在右側，重置在最右',
);
assert.match(resultBarSource, /flex items-center justify-end gap-3/, '筆數與重置整組靠右對齊');
assert.match(resultBarSource, /shrink-0 text-\[12px\] text-rose-600/, '重置是最右一項');
assert.match(
  read('src/components/website/WebsiteModule.tsx'),
  /className=\{`ml-auto \$\{pagePillClass\(false, 'bg-rose-50 text-rose-600'\)\}`\}/,
  '重點網站的自訂重置篩選亦靠右',
);
assert.match(read('src/components/layout/PageHeader.tsx'), /PageMetricCard/);
assert.match(read('src/components/quotation/PitchingModule.tsx'), /PageMetricGrid/);
assert.match(read('src/components/marketing/AdsClickTrendModule.tsx'), /PageMetricCard/);
assert.match(read('src/components/video/VideoListModule.tsx'), /PageMetricCard/);
assert.match(read('src/components/talent/KolApplyModule.tsx'), /PageMetricCard/);
assert.doesNotMatch(read('src/components/marketing/AdsClickTrendModule.tsx'), /text-\[18px\] font-bold/);
assert.doesNotMatch(read('src/components/talent/KolApplyModule.tsx'), /text-\[28px\] font-bold tracking-tight/);
assert.match(read('src/components/marketing/AdsClickTrendModule.tsx'), /PagePillGroup/);
assert.match(read('src/components/website/WebsiteListFilterBar.tsx'), /PagePillGroup/);
assert.match(
  read('src/components/website/WebsiteListFilterBar.tsx'),
  /flex flex-wrap items-center gap-2[\s\S]*aria-label="類型"[\s\S]*aria-label="項目分類"/,
  '網站列表類型與項目分類兩組藥丸之間要有間距',
);
assert.match(
  read('src/components/quotation/DevRulesPage.tsx'),
  /<PagePillRow>[\s\S]*aria-label="規則與 Skills"[\s\S]*aria-label="開發類型"[\s\S]*<\/PagePillRow>/,
  '志豐開發規則的規則／Skills 與開發類型兩組藥丸之間要有間距',
);
assert.match(
  read('src/components/day-report/SearchableProjectSelect.tsx'),
  /<PagePillRow[\s\S]*aria-label="項目類型"[\s\S]*aria-label="Asana 項目"/,
  '項目選擇下拉裡多組藥丸之間要有間距',
);
assert.match(read('src/components/talent/KolListModule.tsx'), /PagePillGroup/);
assert.match(read('src/components/talent/TalentModule.tsx'), /bg-purple-100 text-purple-800/);
assert.match(read('src/components/website/InquiryAdsStatsPage.tsx'), /bg-amber-600 text-white/);
assert.match(
  read('src/components/website/InquiryAdsStatsPage.tsx'),
  /<PagePillRow[\s\S]*aria-label="日期快選"[\s\S]*aria-label="品牌分類"[\s\S]*<\/PagePillRow>/,
  '查詢統計的日子快選與品牌分類要同一列',
);
assert.doesNotMatch(read('src/components/talent/KolListModule.tsx'), /m-chip/);
assert.doesNotMatch(read('src/components/settings/ScheduledTasksPage.tsx'), /m-chip/);
assert.match(read('src/index.css'), /page-filter-controls input::placeholder/);
assert.match(read('src/components/talent/KolListModule.tsx'), /text-\[#0d1a2d\]/);

const required = [
  'src/components/website/WebsiteListFilterBar.tsx',
  'src/components/talent/KolListModule.tsx',
  'src/components/talent/TalentModule.tsx',
  'src/components/quotation/PitchingModule.tsx',
  'src/components/quotation/ProjectModule.tsx',
  'src/components/crm/CRMModule.tsx',
  'src/components/marketing/GoogleAdsModule.tsx',
  'src/components/finance/ReceivablesPage.tsx',
];

for (const rel of required) {
  const src = read(rel);
  assert.match(src, /PageFilterResultBar/, `${rel} 要有重置與筆數列`);
}

const talentRows = [
  'src/components/talent/KolListModule.tsx',
  'src/components/talent/TalentModule.tsx',
  'src/components/talent/KolApplyModule.tsx',
  'src/components/talent/KolCooperatedModule.tsx',
  'src/components/finance/supplier/WebPageSupplierModule.tsx',
  'src/components/finance/supplier/SupplierTypesSettings.tsx',
];

for (const rel of talentRows) {
  const src = read(rel);
  assert.match(src, /PageControlRow/, `${rel} 常用篩選要排成一列`);
}

const kolList = read('src/components/talent/KolListModule.tsx');
const filterSelect = kolList.slice(kolList.indexOf('function FilterSelect'), kolList.indexOf('function FilterInput'));
assert.match(filterSelect, /w-\[156px\]/, 'KOL 常用下拉要固定寬，不能撐滿整列');
assert.doesNotMatch(filterSelect, /w-full/, 'KOL 常用下拉不能用 w-full，否則會拆成多列');
assert.match(kolList, /<FilterSelect className="w-full"/, '更多篩選格線裡的下拉才用 w-full');

const lastUpdatePages = [
  'src/components/quotation/PitchingModule.tsx',
  'src/components/quotation/ProjectModule.tsx',
  'src/components/finance/FinanceListChrome.tsx',
  'src/components/finance/AnnualFeesPage.tsx',
  'src/components/finance/RecurringExpensesPage.tsx',
  'src/components/quotation/QuotationBvAllocationPage.tsx',
];

for (const rel of lastUpdatePages) {
  const src = read(rel);
  assert.doesNotMatch(src, /最後更新/, `${rel} 不應再顯示最後更新`);
}

function walkTsx(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkTsx(full, files);
    else if (name.endsWith('.tsx')) files.push(full);
  }
  return files;
}

const consecutivePillGroups = /<\/PagePillGroup>\s*<PagePillGroup\b/g;
for (const full of walkTsx(join(root, 'src'))) {
  const src = readFileSync(full, 'utf8');
  consecutivePillGroups.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = consecutivePillGroups.exec(src))) {
    const firstGroupStart = src.lastIndexOf('<PagePillGroup', match.index);
    const before = src.slice(Math.max(0, firstGroupStart - 1200), firstGroupStart);
    const wrapped = /PagePillRow|gap-2|gap-3|gap-x-/.test(before);
    assert.ok(
      wrapped,
      `${full.slice(root.length + 1).replaceAll('\\', '/')} 同一列的多組選項藥丸之間要有間距`,
    );
  }
}

console.log('page controls checks passed');
