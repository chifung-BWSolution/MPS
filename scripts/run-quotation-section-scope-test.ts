import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildQuotationProjectHash,
  openQuotationProjectDetail,
  quotationSectionModuleFromHash,
} from '../src/lib/quotationProjectNavigation';
import {
  allowedProjectTypesForSection,
  asanaProjectTypesMatchSection,
  filterBySectionProjectTypes,
  isQuotationSectionModule,
  MARKET_PROJECT_TYPES,
  matchesSectionProjectTypes,
  projectTypeOptionsForSection,
  SYSTEM_DEV_PROJECT_TYPES,
} from '../src/lib/quotationSectionScope';

assert.equal(isQuotationSectionModule('quotation'), true);
assert.equal(isQuotationSectionModule('system-dev'), true);
assert.equal(isQuotationSectionModule('website'), false);

assert.deepEqual([...allowedProjectTypesForSection('quotation')], ['bwl_event', 'bwg_gift']);
assert.deepEqual([...allowedProjectTypesForSection('system-dev')], ['bwt_system', 'bwt_web']);
assert.deepEqual(
  projectTypeOptionsForSection('quotation').map((opt) => opt.id),
  [...MARKET_PROJECT_TYPES],
);
assert.deepEqual(
  projectTypeOptionsForSection('system-dev').map((opt) => opt.id),
  ['bwt_web', 'bwt_system'],
);

assert.equal(matchesSectionProjectTypes(['bwl_event'], MARKET_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes(['bwg_gift'], MARKET_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes(['bwt_web'], MARKET_PROJECT_TYPES), false);
assert.equal(matchesSectionProjectTypes(['bwt_system'], MARKET_PROJECT_TYPES), false);
assert.equal(matchesSectionProjectTypes('bwl_event', MARKET_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes(['bwl_event', 'bwt_web'], MARKET_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes([], MARKET_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes('', MARKET_PROJECT_TYPES), true);

assert.equal(matchesSectionProjectTypes(['bwt_web'], SYSTEM_DEV_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes(['bwt_system'], SYSTEM_DEV_PROJECT_TYPES), true);
assert.equal(matchesSectionProjectTypes(['bwl_event'], SYSTEM_DEV_PROJECT_TYPES), false);
assert.equal(matchesSectionProjectTypes(['bwg_gift'], SYSTEM_DEV_PROJECT_TYPES), false);

assert.equal(asanaProjectTypesMatchSection(['bwt_web', 'bwt_system'], SYSTEM_DEV_PROJECT_TYPES), true);
assert.equal(asanaProjectTypesMatchSection(['bwt_web', 'bwt_system'], MARKET_PROJECT_TYPES), false);
assert.equal(asanaProjectTypesMatchSection(['bwl_event'], MARKET_PROJECT_TYPES), true);
assert.equal(asanaProjectTypesMatchSection(['bwg_gift'], MARKET_PROJECT_TYPES), true);
assert.equal(asanaProjectTypesMatchSection(['bwl_event'], SYSTEM_DEV_PROJECT_TYPES), false);
assert.equal(asanaProjectTypesMatchSection(['bwg_gift'], SYSTEM_DEV_PROJECT_TYPES), false);
assert.equal(asanaProjectTypesMatchSection(['bwl_event', 'bwt_web'], MARKET_PROJECT_TYPES), true);
assert.equal(asanaProjectTypesMatchSection(['bwl_event', 'bwt_web'], SYSTEM_DEV_PROJECT_TYPES), true);
assert.equal(asanaProjectTypesMatchSection([], MARKET_PROJECT_TYPES), false);
assert.equal(asanaProjectTypesMatchSection(null, SYSTEM_DEV_PROJECT_TYPES), false);

const rows = [
  { id: '1', projectTypes: ['bwl_event'] as const },
  { id: '2', projectTypes: ['bwt_web'] as const },
  { id: '3', projectTypes: ['bwg_gift'] as const },
  { id: '4', projectTypes: ['bwt_system'] as const },
  { id: '5', projectTypes: [] as const },
];
assert.deepEqual(
  filterBySectionProjectTypes(rows, MARKET_PROJECT_TYPES).map((row) => row.id),
  ['1', '3', '5'],
);
assert.deepEqual(
  filterBySectionProjectTypes(rows, SYSTEM_DEV_PROJECT_TYPES).map((row) => row.id),
  ['2', '4', '5'],
);

assert.deepEqual(
  filterBySectionProjectTypes(
    [
      { id: 'a', projectTypeId: 'bwl_event' },
      { id: 'b', projectTypeId: 'bwt_web' },
      { id: 'c', projectTypeId: '' },
    ],
    MARKET_PROJECT_TYPES,
  ).map((row) => row.id),
  ['a', 'c'],
);

assert.equal(quotationSectionModuleFromHash('#quotation/pitching'), 'quotation');
assert.equal(quotationSectionModuleFromHash('#system-dev/projects?id=abc'), 'system-dev');
assert.equal(quotationSectionModuleFromHash('#dashboard/overview'), 'quotation');

const location = { pathname: '/app', search: '', hash: '' };
Object.defineProperty(globalThis, 'window', {
  value: { location, history: { replaceState() {} } },
  configurable: true,
});
Object.defineProperty(globalThis, 'sessionStorage', {
  value: {
    getItem() { return null; },
    setItem() {},
    removeItem() {},
  },
  configurable: true,
});

openQuotationProjectDetail('proj-1', 'confirmed');
assert.equal(location.hash, '#quotation/projects?id=proj-1');
assert.equal(buildQuotationProjectHash('proj-2', 'initial'), 'quotation/pitching?id=proj-2');

location.hash = '#system-dev/pitching';
openQuotationProjectDetail('proj-sys', 'confirmed');
assert.equal(location.hash, '#system-dev/projects?id=proj-sys');
assert.equal(buildQuotationProjectHash('proj-sys', 'initial'), 'system-dev/pitching?id=proj-sys');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const menu = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
assert.match(menu, /id: 'quotation'/);
assert.match(menu, /label: '市場項目'/);
assert.match(menu, /id: 'system-dev'/);
assert.match(menu, /label: '開發項目'/);
// 項目類型已集中到左下角「設置」（#settings/project-types）。
const settingsCatalog = readFileSync(join(root, 'src/lib/settingsCatalog.ts'), 'utf8');
assert.match(settingsCatalog, /id: 'project-types'/);
assert.match(settingsCatalog, /label: '項目類型'/);
assert.match(menu, /id: 'important-dates'/);
assert.match(menu, /label: '重要日子'/);
assert.match(menu, /label: '項目AR收款'/);
assert.match(menu, /linkTo: \{ module: 'finance', subModule: 'receivables' \}/);
assert.doesNotMatch(menu, /label: '項目管理'/);

const home = readFileSync(join(root, 'src/components/home.tsx'), 'utf8');
assert.match(home, /case 'system-dev'/);
assert.match(home, /sectionModule="system-dev"/);

const quotationModule = readFileSync(join(root, 'src/components/quotation/QuotationModule.tsx'), 'utf8');
assert.match(quotationModule, /QuotationSectionProvider/);
assert.match(quotationModule, /ImportantDatesModule/);

console.log('quotation section scope: ok');
