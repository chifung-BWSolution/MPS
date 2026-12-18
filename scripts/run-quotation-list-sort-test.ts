import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PitchingStatus } from '../src/data/pitchingData';
import {
  defaultQuotationListSortDir,
  nextQuotationListSort,
  sortQuotationListRecords,
} from '../src/lib/quotationListSort';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pitchingSrc = readFileSync(join(root, 'src/components/quotation/PitchingModule.tsx'), 'utf8');
const projectSrc = readFileSync(join(root, 'src/components/quotation/ProjectModule.tsx'), 'utf8');
const headerSrc = readFileSync(
  join(root, 'src/components/quotation/QuotationListSortHeader.tsx'),
  'utf8',
);

assert.match(pitchingSrc, /useQuotationListSort/);
assert.match(pitchingSrc, /useQuotationListQuery\('pitching'\)/);
assert.match(pitchingSrc, /QuotationClientProjectTableHeaders/);
assert.match(projectSrc, /useQuotationListSort/);
assert.match(projectSrc, /useQuotationListQuery\('projects'\)/);
assert.match(projectSrc, /QuotationClientProjectTableHeaders/);
assert.match(headerSrc, /依\$\{label\}排序/);
assert.match(headerSrc, /aria-sort/);
assert.match(headerSrc, /查詢日期/);
assert.match(headerSrc, /剩餘天數/);
assert.match(headerSrc, /remainingDaysLabel/);
assert.match(projectSrc, /remainingDaysLabel="項目進度"/);
assert.doesNotMatch(pitchingSrc, /remainingDaysLabel="項目進度"/);
assert.match(pitchingSrc, /clientProjectColumnProgress/);
assert.match(pitchingSrc, /signedDate=\{record\.signedDate\}/);
assert.match(projectSrc, /signedDate=\{record\.signedDate\}/);
assert.match(headerSrc, /項目類型/);
assert.match(headerSrc, /提案顯示名稱/);
assert.match(headerSrc, /相關客戶/);
assert.match(headerSrc, /負責 PM/);
assert.match(headerSrc, /開發者/);
assert.match(headerSrc, /showDeveloper &&/);
assert.ok(headerSrc.indexOf('負責 PM') < headerSrc.indexOf('開發者'));
assert.ok(headerSrc.indexOf('開發者') < headerSrc.indexOf('{labels.income}'));
assert.match(pitchingSrc, /useClientProjectTopDevelopers/);
assert.match(projectSrc, /useClientProjectTopDevelopers/);
assert.match(pitchingSrc, /moduleId === 'system-dev'/);
assert.match(projectSrc, /moduleId === 'system-dev'/);
assert.match(pitchingSrc, /showDeveloper=\{showDeveloper\}/);
assert.match(projectSrc, /showDeveloper=\{showDeveloper\}/);
assert.match(headerSrc, /狀態/);
assert.match(headerSrc, /預計收入/);
assert.match(headerSrc, /總收入/);
assert.ok(headerSrc.indexOf('提案顯示名稱') < headerSrc.indexOf('相關客戶'));
assert.ok(headerSrc.indexOf('相關客戶') < headerSrc.indexOf('負責 PM'));
assert.match(pitchingSrc, /formatRelatedClientName\(record\)/);
assert.match(projectSrc, /formatRelatedClientName\(record\)/);
assert.match(pitchingSrc, /moneyColumns="estimated"/);
assert.match(projectSrc, /moneyColumns="actual"/);
assert.match(pitchingSrc, /estimatedMoneyFor/);
assert.match(projectSrc, /useQuotationProjectActuals/);
assert.match(projectSrc, /projectActualsFor/);
assert.doesNotMatch(pitchingSrc, /useQuotationProjectActuals/);
assert.match(pitchingSrc, /colSpan=\{QUOTATION_LIST_COLUMN_COUNT \+ \(showDeveloper \? 1 : 0\)\}/);
assert.match(projectSrc, /colSpan=\{QUOTATION_PROJECT_LIST_COLUMN_COUNT \+ \(showDeveloper \? 1 : 0\)\}/);
assert.match(headerSrc, /人工成本/);
assert.match(headerSrc, /項目收益/);
assert.equal(defaultQuotationListSortDir('labourCost'), 'desc');
assert.equal(defaultQuotationListSortDir('projectReturn'), 'desc');

assert.equal(defaultQuotationListSortDir('inquiryDate'), 'desc');
assert.equal(defaultQuotationListSortDir('remainingDays'), 'desc');
assert.equal(defaultQuotationListSortDir('income'), 'desc');
assert.equal(defaultQuotationListSortDir('expense'), 'desc');
assert.equal(defaultQuotationListSortDir('gp'), 'desc');
assert.equal(defaultQuotationListSortDir('displayName'), 'asc');

assert.deepEqual(nextQuotationListSort('inquiryDate', 'desc', 'inquiryDate'), {
  key: 'inquiryDate',
  dir: 'asc',
});
assert.deepEqual(nextQuotationListSort('inquiryDate', 'asc', 'inquiryDate'), {
  key: 'inquiryDate',
  dir: 'desc',
});
assert.deepEqual(nextQuotationListSort('inquiryDate', 'desc', 'displayName'), {
  key: 'displayName',
  dir: 'asc',
});
assert.deepEqual(nextQuotationListSort('inquiryDate', 'desc', 'income'), {
  key: 'income',
  dir: 'desc',
});

function row(partial: {
  id: string;
  inquiryDate?: string;
  status?: PitchingStatus;
  projectTypeId?: string;
  displayName?: string;
  clientName?: string;
  mainPmName?: string;
  income?: number | null;
  expense?: number | null;
  gp?: number | null;
}) {
  return {
    inquiryDate: '',
    status: 'initial' as PitchingStatus,
    projectTypeId: '',
    displayName: '',
    clientName: '',
    mainPmName: '',
    ...partial,
  };
}

const rows = [
  row({
    id: 'a',
    inquiryDate: '2026-08-01',
    status: 'closed',
    projectTypeId: 'bwt_web',
    displayName: 'Zeta',
    clientName: 'Zeta Bank',
    mainPmName: 'Chris',
  }),
  row({
    id: 'b',
    inquiryDate: '2026-08-20',
    status: 'initial',
    projectTypeId: 'bwl_event',
    displayName: 'Alpha',
    clientName: 'Alpha Air',
    mainPmName: 'Ada',
  }),
  row({
    id: 'c',
    inquiryDate: '',
    status: 'following_up',
    displayName: 'Missing date',
    clientName: '—',
    mainPmName: '',
  }),
];

const byDateDesc = sortQuotationListRecords(rows, 'inquiryDate', 'desc', '2026-08-25');
assert.deepEqual(
  byDateDesc.map((r) => r.id),
  ['b', 'a', 'c'],
);

const byDateAsc = sortQuotationListRecords(rows, 'inquiryDate', 'asc', '2026-08-25');
assert.deepEqual(
  byDateAsc.map((r) => r.id),
  ['a', 'b', 'c'],
);

const byNameAsc = sortQuotationListRecords(rows, 'displayName', 'asc', '2026-08-25');
assert.deepEqual(
  byNameAsc.map((r) => r.id),
  ['b', 'c', 'a'],
);

const byPmAsc = sortQuotationListRecords(rows, 'mainPm', 'asc', '2026-08-25');
assert.deepEqual(
  byPmAsc.map((r) => r.id),
  ['b', 'a', 'c'],
);

const byDeveloperAsc = sortQuotationListRecords(
  [
    { ...rows[0], developerName: 'Zoe' },
    { ...rows[1], developerName: 'Ada' },
    { ...rows[2], developerName: '' },
  ],
  'developer',
  'asc',
);
assert.deepEqual(
  byDeveloperAsc.map((r) => r.id),
  ['b', 'a', 'c'],
);
assert.equal(defaultQuotationListSortDir('developer'), 'asc');

const byStatusAsc = sortQuotationListRecords(rows, 'status', 'asc', '2026-08-25');
assert.deepEqual(
  byStatusAsc.map((r) => r.id),
  ['b', 'c', 'a'],
);

const byDaysDesc = sortQuotationListRecords(rows, 'remainingDays', 'desc', '2026-08-25');
assert.deepEqual(
  byDaysDesc.map((r) => r.id),
  ['b', 'a', 'c'],
);

const byTypeAsc = sortQuotationListRecords(rows, 'projectTypes', 'asc', '2026-08-25');
assert.deepEqual(
  byTypeAsc.map((r) => r.id),
  ['b', 'a', 'c'],
);

const byClientAsc = sortQuotationListRecords(rows, 'clientName', 'asc', '2026-08-25');
assert.deepEqual(
  byClientAsc.map((r) => r.id),
  ['b', 'a', 'c'],
);

const moneyRows = [
  row({ id: 'high', income: 20000, expense: 4000, gp: 16000 }),
  row({ id: 'low', income: 5000, expense: 8000, gp: -3000 }),
  row({ id: 'empty', income: null, expense: null, gp: null }),
];
assert.deepEqual(
  sortQuotationListRecords(moneyRows, 'income', 'desc').map((r) => r.id),
  ['high', 'low', 'empty'],
);
assert.deepEqual(
  sortQuotationListRecords(moneyRows, 'gp', 'asc').map((r) => r.id),
  ['low', 'high', 'empty'],
);

console.log('quotation list sort: ok');
