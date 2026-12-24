import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isActiveStaffEmployment,
  sortActiveStaffByName,
  sortStaffByActiveThenName,
} from '../src/lib/staffSelectOptions.ts';
import { uniqueBvStaffOptions, type BvAllocationGroup } from '../src/lib/financeBvAllocation.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

assert.equal(isActiveStaffEmployment({ status: 'active' }), true);
assert.equal(isActiveStaffEmployment({ status: 'Active' }), true);
assert.equal(isActiveStaffEmployment({ status: 'inactive' }), false);
assert.equal(isActiveStaffEmployment({ status: 'active', termination_date: '2026-01-01' }), false);
assert.equal(isActiveStaffEmployment({ inactive: true }), false);
assert.equal(isActiveStaffEmployment({ inactive: false }), true);

const mixed = [
  { name: 'Zoe', inactive: false },
  { name: 'amy', inactive: true },
  { name: 'Ben', inactive: false },
  { name: 'Cara', inactive: true },
  { name: 'Dan', inactive: false },
];

assert.deepEqual(
  sortStaffByActiveThenName(mixed, (row) => row.name, (row) => !row.inactive).map((row) => row.name),
  ['Ben', 'Dan', 'Zoe', 'amy', 'Cara'],
);

assert.deepEqual(
  sortActiveStaffByName(
    mixed.filter((row) => !row.inactive),
    (row) => row.name,
  ).map((row) => row.name),
  ['Ben', 'Dan', 'Zoe'],
);

const groups = [
  {
    staff: [
      { id: '1', projectId: 'p', staffId: 's-cara', staffName: 'Cara', staffStatus: 'inactive', bvRatio: 10 },
      { id: '2', projectId: 'p', staffId: 's-ben', staffName: 'Ben', staffStatus: 'active', bvRatio: 10 },
      { id: '3', projectId: 'p', staffId: 's-amy', staffName: 'Amy', staffStatus: 'inactive', bvRatio: 10 },
      { id: '4', projectId: 'p', staffId: 's-dan', staffName: 'Dan', staffStatus: 'active', bvRatio: 10 },
    ],
  },
] as BvAllocationGroup[];

assert.deepEqual(
  uniqueBvStaffOptions(groups).map((row) => `${row.name}:${row.inactive ? 'inactive' : 'active'}`),
  ['Ben:active', 'Dan:active', 'Amy:inactive', 'Cara:inactive'],
);

const hook = read('src/hooks/useActiveStaffOptions.ts');
assert.match(hook, /sortStaffByActiveThenName/);
assert.match(hook, /termination_date/);
assert.match(hook, /inactive: !isActiveStaffEmployment/);

const directory = read('src/services/staffDirectoryService.ts');
assert.match(directory, /sortStaffByActiveThenName/);
assert.match(directory, /status, termination_date/);

const search = read('src/components/ui/searchable-select.tsx');
assert.match(search, /option\.inactive \? 'line-through'/);
assert.match(search, /selected\?\.inactive \? 'line-through'/);

const assignment = read('src/components/video/workflow/StaffAssignmentField.tsx');
assert.match(assignment, /s\.inactive \? 'line-through'/);

const team = read('src/components/day-report/TeamDashboard.tsx');
assert.match(team, /sortStaffByActiveThenName/);
assert.match(team, /inactive: !isActiveStaffEmployment/);

const ads = read('src/components/marketing/AdsChangeHistoryModule.tsx');
assert.match(ads, /sortStaffByActiveThenName/);
assert.match(ads, /inactive/);

const facebook = read('src/components/marketing/campaign-detail/FacebookAdsChangeHistory.tsx');
assert.match(facebook, /sortStaffByActiveThenName/);

const bvPage = read('src/components/finance/BvAllocationPage.tsx');
assert.match(bvPage, /inactive: staff\.inactive/);

console.log('staff select options: ok');
