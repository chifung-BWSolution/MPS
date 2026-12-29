import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROJECT_PROGRESS_DIGEST_BCC,
  PROJECT_PROGRESS_DIGEST_TO,
  buildProjectProgressDigestEmail,
  isDigestProject,
  formatDigestHelp,
  formatDigestHours,
  nextIsoDate,
  previousHongKongIsoDate,
  projectProgressDigestIdempotencyKey,
  selectDigestAddresses,
  toProjectProgressDigestRows,
  type ProjectProgressDigestSource,
} from '../src/lib/projectProgressDigest.ts';

assert.equal(previousHongKongIsoDate(new Date('2026-03-01T00:30:00+08:00')), '2026-02-28');
assert.equal(nextIsoDate('2026-01-01'), '2026-01-02');
assert.equal(nextIsoDate('2025-12-31'), '2026-01-01');
assert.equal(formatDigestHours(3.5), '3.5');
assert.equal(formatDigestHours(2), '2');
assert.equal(formatDigestHelp(''), '—');
assert.equal(formatDigestHelp('不需要'), '—');
assert.equal(formatDigestHelp('Franco傾下'), 'Franco傾下');
assert.deepEqual(selectDigestAddresses('', PROJECT_PROGRESS_DIGEST_TO), [...PROJECT_PROGRESS_DIGEST_TO]);
assert.deepEqual(selectDigestAddresses(undefined, PROJECT_PROGRESS_DIGEST_BCC), [...PROJECT_PROGRESS_DIGEST_BCC]);
assert.equal(projectProgressDigestIdempotencyKey('2026-11-22'), 'project-progress-digest/2026-11-22');

const pitching: ProjectProgressDigestSource = {
  progressLevel: 1,
  hours: 2,
  workLabel: '提案',
  description: '初步報價',
  reporterName: '甲',
  hubId: 'pitch',
  hubName: '提案項目',
  relatedType: 'quotation_client',
  relatedRecordId: 'pitch-id',
  clientStatus: 'following_up',
};
assert.equal(isDigestProject(pitching), false);

const anyProject: ProjectProgressDigestSource = {
  ...pitching,
  hubId: 'site-any',
  hubName: '範例網站',
  relatedType: 'webandsystem',
  clientStatus: null,
  relatedRecordId: 'site-any',
  progressLevel: 2,
};
assert.equal(isDigestProject(anyProject), true);

const website: ProjectProgressDigestSource = {
  progressLevel: 2,
  hours: 1.5,
  workLabel: '改版',
  description: '首頁',
  reporterName: '乙',
  hubId: 'site',
  hubName: 'BW Design Office 香港辦公室設計裝修工程',
  relatedType: 'webandsystem',
  relatedRecordId: 'site-bwa',
  profileType: 'website',
};
const levelFour: ProjectProgressDigestSource = { ...website, progressLevel: 4, hubId: 'site' };
const unlinked: ProjectProgressDigestSource = { ...website, hubId: '' };

const rows = toProjectProgressDigestRows([pitching, anyProject, website, levelFour, unlinked], 'https://bwteam-marketing.com');
assert.equal(rows.length, 2);
assert.equal(rows[0].label, '範例網站');
assert.equal(rows[1].url, 'https://bwteam-marketing.com/#website/list?id=site-bwa');

const client: ProjectProgressDigestSource = {
  progressLevel: 1,
  hours: 3.5,
  workLabel: '現場跟進',
  description: '物料未到，不能開工',
  reporterName: '李小明',
  helpNeeded: 'Franco傾下',
  hubId: 'client-1',
  hubName: '範例店鋪',
  relatedType: 'quotation_client',
  relatedRecordId: 'q-1',
  clientStatus: 'confirmed',
  clientName: '範例店鋪',
  mainPmName: '陳大文',
};
const sameLater: ProjectProgressDigestSource = {
  ...client,
  progressLevel: 3,
  hours: 2,
  workLabel: '平面圖',
  description: '平面已出',
  reporterName: '王設計師',
  helpNeeded: '',
};
const email = buildProjectProgressDigestEmail({
  reportDate: '2026-11-23',
  coveredDate: '2026-11-22',
  rows: toProjectProgressDigestRows([client, sameLater, website], 'https://bwteam-marketing.com'),
});
assert.equal(email.projectCount, 2);
assert.equal(email.counts.blocked, 1);
assert.equal(email.counts.problem, 1);
assert.equal(email.counts.steady, 0);
assert.equal(email.subject, 'MPS 項目進度（2026-11-22）阻滯 1 · 有問題 1 · 一般 0');
assert.match(email.html, /MPS 項目進度/);
assert.doesNotMatch(email.html, /PMS/);
assert.doesNotMatch(email.html, /品牌 /);
assert.match(email.html, /1 分 — 有明顯阻滯（1 個項目）/);
assert.match(email.html, /2 分 — 有問題,有機會解決（1 個項目）/);
assert.doesNotMatch(email.html, /3 分 —/);
assert.match(email.html, /平面已出/);
assert.match(email.html, /當日最差 1 分/);
assert.match(email.html, /#quotation\/projects\?id=q-1/);
assert.match(email.text, /李小明/);

const empty = buildProjectProgressDigestEmail({ reportDate: '2026-11-23', coveredDate: '2026-11-22', rows: [] });
assert.equal(empty.projectCount, 0);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const fn = read('supabase/functions/project-progress-digest/index.ts');
const migration = read('supabase/migrations/20261215043325_project_progress_digest_weekday_cron.sql');
const config = read('supabase/config.toml');
assert.match(fn, /sendResendEmail/);
assert.match(fn, /service_role/);
assert.match(fn, /PROJECT_PROGRESS_DIGEST_TO/);
assert.match(fn, /PROJECT_PROGRESS_DIGEST_BCC/);
assert.match(fn, /projectCount === 0/);
assert.match(fn, /system-notification-settings/);
assert.match(config, /\[functions\.project-progress-digest\]/);
assert.match(migration, /project-progress-digest/);
assert.match(migration, /0 0 \* \* 1-5/);
assert.match(migration, /functions\/v1\/project-progress-digest/);
assert.match(migration, /cron\.schedule/);

console.log('project progress digest: ok');
