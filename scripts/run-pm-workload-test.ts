import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

await register('./node-src-alias.mjs', import.meta.url);
const { calendarDaysBetween } = await import('../src/data/pitchingData.ts');
const {
  LINE_LOAD_HEAVY_MAX,
  LINE_LOAD_LIGHT_MAX,
  LINE_LOAD_MEDIUM_MAX,
  PERSON_LOAD_HEAVY_MAX,
  PERSON_LOAD_LIGHT_MAX,
  PERSON_LOAD_MEDIUM_MAX,
  PM_WORKLOAD_WINDOW_DAYS,
  buildPmWorkload,
  lineLoadBand,
  personLoadBand,
  projectScheduleState,
  schedulePercent,
  workloadMultiplier,
  workloadWindowStart,
} = await import('../src/lib/pmWorkload.ts');

const AS_OF = '2026-12-15';

function project(overrides: Partial<import('../src/lib/pmWorkload.ts').PmWorkloadProjectInput> & Pick<import('../src/lib/pmWorkload.ts').PmWorkloadProjectInput, 'id'>) {
  return {
    aliasIds: [`hub-${overrides.id}`],
    status: 'confirmed',
    trackSchedule: true,
    detail: 'quotation' as const,
    name: overrides.id,
    clientName: '',
    pitchingCode: '',
    projectTypeCode: 'bwl_event',
    kindLabel: '',
    signedDate: '2026-06-01',
    handoverDate: '2026-06-21',
    ...overrides,
  };
}

function entry(overrides: Partial<import('../src/lib/pmWorkload.ts').PmWorkloadEntryInput> & Pick<import('../src/lib/pmWorkload.ts').PmWorkloadEntryInput, 'relatedId'>) {
  return {
    relatedName: '',
    staffId: 'pm-a',
    hours: 0,
    urgencyMultiplier: 1,
    progressLevel: null,
    ...overrides,
  };
}

const STAFF = [
  { id: 'pm-a', name: '陳大文', position: '項目經理' },
  { id: 'pm-b', name: '李小美', position: '專案經理' },
  { id: 'designer', name: '設計同事', position: '設計師' },
];

assert.equal(workloadWindowStart(AS_OF), '2026-11-16');
assert.equal(calendarDaysBetween('2026-11-16', AS_OF), PM_WORKLOAD_WINDOW_DAYS - 1);
assert.equal(workloadWindowStart('not-a-date'), 'not-a-date');

assert.equal(workloadMultiplier(null), 1);
assert.equal(workloadMultiplier(''), 1);
assert.equal(workloadMultiplier(0), 1);
assert.equal(workloadMultiplier('2.5'), 2.5);

assert.equal(lineLoadBand(0), 'none');
assert.equal(lineLoadBand(LINE_LOAD_LIGHT_MAX - 0.1), 'light');
assert.equal(lineLoadBand(LINE_LOAD_LIGHT_MAX), 'medium');
assert.equal(lineLoadBand(LINE_LOAD_MEDIUM_MAX - 0.1), 'medium');
assert.equal(lineLoadBand(LINE_LOAD_MEDIUM_MAX), 'heavy');
assert.equal(lineLoadBand(LINE_LOAD_HEAVY_MAX - 0.1), 'heavy');
assert.equal(lineLoadBand(LINE_LOAD_HEAVY_MAX), 'severe');

assert.equal(personLoadBand(PERSON_LOAD_LIGHT_MAX - 0.1), 'light');
assert.equal(personLoadBand(PERSON_LOAD_LIGHT_MAX), 'medium');
assert.equal(personLoadBand(PERSON_LOAD_MEDIUM_MAX - 0.1), 'medium');
assert.equal(personLoadBand(PERSON_LOAD_MEDIUM_MAX), 'heavy');
assert.equal(personLoadBand(PERSON_LOAD_HEAVY_MAX - 0.1), 'heavy');
assert.equal(personLoadBand(PERSON_LOAD_HEAVY_MAX), 'severe');

assert.equal(schedulePercent('2026-06-01', '2026-06-21', '2026-05-31'), 0);
assert.equal(projectScheduleState('2026-06-01', '2026-06-21', '2026-05-31'), 'pending');
assert.equal(schedulePercent('2026-06-01', '2026-06-21', '2026-06-11'), 50);
assert.equal(projectScheduleState('2026-06-01', '2026-06-21', '2026-06-11'), 'in_progress');
assert.equal(schedulePercent('2026-06-01', '2026-06-21', '2026-06-21'), 100);
assert.equal(projectScheduleState('2026-06-01', '2026-06-21', '2026-06-21'), 'in_progress');
assert.equal(schedulePercent('2026-06-01', '2026-06-21', '2026-06-22'), 100);
assert.equal(projectScheduleState('2026-06-01', '2026-06-21', '2026-06-22'), 'overdue');
assert.equal(schedulePercent(null, '2026-06-21', '2026-06-11'), null);
assert.equal(projectScheduleState(null, null, '2026-06-11'), 'missing_dates');

const weighted = buildPmWorkload({
  asOfDate: AS_OF,
  staff: STAFF,
  projects: [project({ id: 'owned', name: '自有項目', aliasIds: ['hub-owned', 'source-owned'] })],
  entries: [
    entry({ relatedId: 'source-owned', staffId: 'pm-a', hours: 4, urgencyMultiplier: 2.5, progressLevel: 5 }),
    entry({ relatedId: 'hub-owned', staffId: 'pm-a', hours: '6', urgencyMultiplier: null, progressLevel: 2 }),
    entry({ relatedId: 'hub-owned', staffId: 'pm-a', hours: 1, urgencyMultiplier: 3, progressLevel: 9 }),
    entry({ relatedId: 'hub-owned', staffId: 'designer', hours: 10, urgencyMultiplier: 3, progressLevel: 4 }),
    entry({ relatedId: 'hub-owned', staffId: 'pm-a', hours: 0, urgencyMultiplier: 1, progressLevel: 1 }),
  ],
});

assert.deepEqual(weighted.people.map((person) => person.staffId), ['designer', 'pm-a']);
const chanWeighted = weighted.people[1];
assert.equal(chanWeighted.name, '陳大文');
assert.equal(chanWeighted.position, '項目經理');
assert.equal(chanWeighted.projects.length, 1);
assert.equal(chanWeighted.pitching.length, 0);
const owned = chanWeighted.projects[0];
assert.equal(owned.pmHours, 11);
assert.equal(owned.totalHours, 21);
assert.equal(owned.load, 19);
assert.equal(owned.band, 'medium');
assert.equal(owned.worstProgressLevel, 1);
assert.equal(owned.schedulePercent, 100);
assert.equal(owned.scheduleState, 'overdue');
assert.equal(chanWeighted.totalLoad, 19);
assert.equal(chanWeighted.band, 'light');
assert.equal(weighted.people[0].projects[0].pmHours, 10);
assert.equal(weighted.people[0].projects[0].totalHours, 21);
assert.equal(weighted.people[0].projects[0].load, 30);
assert.equal(weighted.projectScheduleCounts.overdue, 2);

const mixed = buildPmWorkload({
  asOfDate: AS_OF,
  staff: STAFF,
  projects: [
    project({
      id: 'closed',
      status: 'closed',
      trackSchedule: false,
      name: '已結案',
      aliasIds: ['hub-closed'],
    }),
    project({
      id: 'live',
      name: '進行中項目',
      signedDate: '2026-12-01',
      handoverDate: '2026-12-31',
      projectTypeCode: 'bwt_web',
      aliasIds: ['hub-live'],
    }),
    project({
      id: 'pitch',
      status: 'following_up',
      trackSchedule: false,
      name: '跟進提案',
      clientName: '客戶甲',
      pitchingCode: 'P-1',
      projectTypeCode: 'bwg_gift',
      signedDate: null,
      handoverDate: null,
      aliasIds: ['hub-pitch'],
    }),
    project({
      id: 'early',
      status: 'initial',
      trackSchedule: false,
      name: '初步提案',
      projectTypeCode: 'bwl_event',
      aliasIds: ['hub-early'],
    }),
    project({
      id: 'site',
      status: '',
      trackSchedule: false,
      detail: 'hub',
      name: '客戶網站',
      projectTypeCode: null,
      kindLabel: '網站',
      signedDate: null,
      handoverDate: null,
      aliasIds: ['hub-site'],
    }),
    project({
      id: 'quiet',
      name: '零工時',
      signedDate: null,
      handoverDate: null,
      aliasIds: ['hub-quiet'],
    }),
  ],
  entries: [
    entry({ relatedId: 'hub-closed', staffId: 'pm-a', hours: 40, urgencyMultiplier: 3 }),
    entry({ relatedId: 'live', staffId: 'pm-a', hours: 8, urgencyMultiplier: 1, progressLevel: 3 }),
    entry({ relatedId: 'hub-pitch', staffId: 'pm-a', hours: 20, urgencyMultiplier: 2, progressLevel: 2 }),
    entry({ relatedId: 'hub-early', staffId: 'pm-b', hours: 80, urgencyMultiplier: 1 }),
    entry({ relatedId: 'hub-live', staffId: 'pm-b', hours: 15, urgencyMultiplier: 3, progressLevel: 4 }),
    entry({ relatedId: 'hub-site', staffId: 'pm-a', hours: 2, urgencyMultiplier: 1 }),
    entry({ relatedId: 'asana-9', relatedName: 'Asana 任務', staffId: 'pm-a', hours: 3, urgencyMultiplier: 1 }),
  ],
});

assert.equal(mixed.people.map((person) => person.staffId).join(','), 'pm-a,pm-b');
const li = mixed.people.find((person) => person.staffId === 'pm-b');
assert.ok(li);
assert.equal(li.totalLoad, 125);
assert.equal(li.band, 'severe');
assert.deepEqual(li.pitching.map((item) => item.name), ['初步提案']);
assert.deepEqual(li.projects.map((item) => item.name), ['進行中項目']);
assert.equal(li.projects[0].pmHours, 15);
assert.equal(li.projects[0].totalHours, 23);
assert.equal(li.projects[0].load, 45);
assert.equal(li.position, '專案經理');
assert.equal(li.projects.some((item) => item.name === '零工時'), false);

const chan = mixed.people[0];
assert.equal(chan.staffId, 'pm-a');
assert.deepEqual(chan.projects.map((item) => item.name), ['已結案', '進行中項目', 'Asana 任務', '客戶網站']);
assert.deepEqual(chan.pitching.map((item) => item.name), ['跟進提案']);
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.pmHours, 8);
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.totalHours, 23);
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.load, 8);
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.schedulePercent, 47);
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.scheduleState, 'in_progress');
assert.equal(chan.projects.find((item) => item.name === '進行中項目')?.worstProgressLevel, 3);
assert.equal(chan.projects.find((item) => item.name === '客戶網站')?.scheduleState, null);
assert.equal(chan.projects.find((item) => item.name === '客戶網站')?.side, 'project');
assert.equal(chan.projects.find((item) => item.name === 'Asana 任務')?.detail, 'none');
assert.equal(chan.projects.find((item) => item.name === '已結案')?.side, 'project');
assert.equal(chan.projects.find((item) => item.name === '已結案')?.scheduleState, null);
assert.equal(chan.pitching[0].load, 40);
assert.equal(chan.pitching[0].band, 'severe');
assert.equal(chan.pitching[0].scheduleState, null);
assert.equal(chan.pitching[0].side, 'pitching');
assert.equal(chan.pitching[0].worstProgressLevel, 2);
assert.equal(chan.projectLoad, 120 + 8 + 3 + 2);
assert.equal(chan.pitchingLoad, 40);
assert.equal(mixed.projectScheduleCounts.in_progress, 2);
assert.equal(mixed.projectScheduleCounts.overdue, 0);
assert.equal(mixed.projectScheduleCounts.missing_dates, 0);
assert.equal(mixed.pitchingBandCounts.severe, 2);

const filtered = buildPmWorkload({
  asOfDate: AS_OF,
  staff: STAFF,
  typeFilter: 'bwl_event',
  search: '小美',
  projects: [
    project({ id: 'live', name: '進行中項目', projectTypeCode: 'bwt_web', clientName: '客戶乙', aliasIds: ['hub-live'] }),
    project({ id: 'pitch', status: 'initial', trackSchedule: false, name: '甲提案', projectTypeCode: 'bwl_event', clientName: '客戶甲', aliasIds: ['hub-pitch'] }),
    project({ id: 'early', status: 'initial', trackSchedule: false, name: '乙提案', projectTypeCode: 'bwl_event', aliasIds: ['hub-early'] }),
    project({ id: 'other', status: 'following_up', trackSchedule: false, name: '丙提案', projectTypeCode: 'bwg_gift', aliasIds: ['hub-other'] }),
  ],
  entries: [
    entry({ relatedId: 'hub-live', staffId: 'pm-a', hours: 4 }),
    entry({ relatedId: 'hub-pitch', staffId: 'pm-a', hours: 4 }),
    entry({ relatedId: 'hub-early', staffId: 'pm-b', hours: 4 }),
    entry({ relatedId: 'hub-other', staffId: 'pm-b', hours: 4 }),
  ],
});
assert.equal(filtered.people.length, 1);
assert.equal(filtered.people[0].staffId, 'pm-b');
assert.deepEqual(filtered.people[0].pitching.map((item) => item.name), ['乙提案']);

const byProjectName = buildPmWorkload({
  asOfDate: AS_OF,
  staff: STAFF,
  search: '甲提案',
  projects: [
    project({ id: 'live', name: '進行中項目', aliasIds: ['hub-live'] }),
    project({ id: 'pitch', status: 'initial', trackSchedule: false, name: '甲提案', clientName: '客戶甲', aliasIds: ['hub-pitch'] }),
  ],
  entries: [
    entry({ relatedId: 'hub-live', hours: 5 }),
    entry({ relatedId: 'hub-pitch', hours: 5 }),
  ],
});
assert.equal(byProjectName.people.length, 1);
assert.deepEqual(byProjectName.people[0].projects.map((item) => item.id), []);
assert.deepEqual(byProjectName.people[0].pitching.map((item) => item.name), ['甲提案']);

const ordered = buildPmWorkload({
  asOfDate: AS_OF,
  staff: STAFF,
  projects: [
    project({ id: 'low', name: '低負載', aliasIds: ['hub-low'] }),
    project({ id: 'high', name: '高負載', aliasIds: ['hub-high'] }),
  ],
  entries: [
    entry({ relatedId: 'hub-low', hours: 1, urgencyMultiplier: 1 }),
    entry({ relatedId: 'hub-high', hours: 10, urgencyMultiplier: 1 }),
  ],
});
assert.deepEqual(ordered.people[0].projects.map((item) => item.name), ['高負載', '低負載']);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appContext = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
assert.match(appContext, /id: 'pm-workload', label: '項目經理負載'/);
const dayReportModule = readFileSync(join(root, 'src/components/day-report/DayReportModule.tsx'), 'utf8');
assert.match(dayReportModule, /case 'pm-workload': return <PmWorkloadPage \/>/);

console.log('pm workload: ok');
