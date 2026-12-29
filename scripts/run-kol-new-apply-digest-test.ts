import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KOL_NEW_APPLY_BCC,
  KOL_NEW_APPLY_TO,
  buildKolNewApplyEmail,
  formatKolApplyDateTime,
  formatKolApplyFollowers,
  kolApplyDigestWindow,
  kolApplySourceLabel,
  kolApplyStatusLabel,
  kolNewApplyIdempotencyKey,
  selectKolApplyAddresses,
  type KolApplyDigestRow,
} from '../src/lib/kolNewApplyDigest.ts';
import { scheduledTaskMeta } from '../src/lib/scheduledTaskMeta.ts';

assert.equal(kolApplySourceLabel('artist_form'), '藝人表單');
assert.equal(kolApplySourceLabel('手動新增'), '手動新增');
assert.equal(kolApplySourceLabel(''), '未填來源');
assert.equal(kolApplySourceLabel('IG 廣告'), 'IG 廣告');
assert.equal(kolApplyStatusLabel('pending_review'), '待審核');
assert.equal(kolApplyStatusLabel('added_to_db'), '已加入資料庫');
assert.equal(formatKolApplyFollowers(12800), '1.3萬');
assert.equal(formatKolApplyFollowers(900), '900');
assert.equal(formatKolApplyFollowers(null), '—');
assert.equal(formatKolApplyDateTime('2026-11-16T14:20:00.000Z'), '2026-11-16 22:20');
assert.deepEqual(selectKolApplyAddresses('', KOL_NEW_APPLY_TO), [...KOL_NEW_APPLY_TO]);
assert.deepEqual(selectKolApplyAddresses(undefined, KOL_NEW_APPLY_BCC), [...KOL_NEW_APPLY_BCC]);
assert.deepEqual(
  selectKolApplyAddresses('a@example.com, a@example.com not-an-email', KOL_NEW_APPLY_TO),
  ['a@example.com'],
);
assert.equal(kolNewApplyIdempotencyKey('2026-11-17'), 'kol-new-apply/2026-11-17');

const thursdayMorning = kolApplyDigestWindow(new Date('2026-12-17T00:00:00.000Z'));
assert.equal(thursdayMorning.reportDate, '2026-12-17');
assert.equal(thursdayMorning.startLabel, '2026-12-16 08:00');
assert.equal(thursdayMorning.endLabel, '2026-12-17 08:00');
assert.equal(thursdayMorning.startIso, '2026-12-16T00:00:00.000Z');
assert.equal(thursdayMorning.endIso, '2026-12-17T00:00:00.000Z');

const thursdayLater = kolApplyDigestWindow(new Date('2026-12-17T01:00:00.000Z'));
assert.equal(thursdayLater.reportDate, '2026-12-17');
assert.equal(thursdayLater.startLabel, '2026-12-16 08:00');

const beforeEight = kolApplyDigestWindow(new Date('2026-12-16T23:59:00.000Z'));
assert.equal(beforeEight.reportDate, '2026-12-16');
assert.equal(beforeEight.startLabel, '2026-12-15 08:00');
assert.equal(beforeEight.endLabel, '2026-12-16 08:00');

const mondayMorning = kolApplyDigestWindow(new Date('2026-12-14T00:00:00.000Z'));
assert.equal(mondayMorning.reportDate, '2026-12-14');
assert.equal(mondayMorning.startLabel, '2026-12-11 08:00');
assert.equal(mondayMorning.endLabel, '2026-12-14 08:00');

const manual: KolApplyDigestRow = {
  id: 'sample-manual',
  name: '陳小美<script>',
  nameEn: null,
  email: 'mei@example.com',
  phone: '91234567',
  instagramAccount: 'mei.eats',
  instagramFollowers: 12800,
  specialty: '食評',
  blogThemes: ['美食 Food'],
  talentCategories: [],
  auditStatus: 'pending_review',
  source: '手動新增',
  createdAt: '2026-11-16T14:20:00.000Z',
};
const artist: KolApplyDigestRow = {
  id: 'sample-artist',
  name: '林大文',
  nameEn: 'Lam Tai Man',
  email: 'taiman@example.com',
  phone: '61234567',
  instagramAccount: null,
  instagramFollowers: null,
  specialty: null,
  blogThemes: [],
  talentCategories: ['host', 'photo_model'],
  auditStatus: 'pending_review',
  source: 'artist_form',
  createdAt: '2026-11-16T02:05:00.000Z',
};
const blank: KolApplyDigestRow = {
  id: 'sample-blank',
  name: null,
  nameEn: null,
  email: null,
  phone: null,
  instagramAccount: null,
  instagramFollowers: null,
  specialty: null,
  blogThemes: [],
  talentCategories: [],
  auditStatus: 'approved',
  source: null,
  createdAt: '2026-11-16T08:00:00.000Z',
};
const custom: KolApplyDigestRow = {
  id: 'sample-custom',
  name: '黃小華',
  nameEn: null,
  email: 'wah@example.com',
  phone: '51112222',
  instagramAccount: 'wah.hk',
  instagramFollowers: 900,
  specialty: null,
  blogThemes: [],
  talentCategories: [],
  auditStatus: 'auto_passed',
  source: 'IG 廣告',
  createdAt: '2026-11-16T01:00:00.000Z',
};

const email = buildKolNewApplyEmail({
  window: {
    startIso: '2026-11-16T00:00:00.000Z',
    endIso: '2026-11-17T00:00:00.000Z',
    startLabel: '2026-11-16 08:00',
    endLabel: '2026-11-17 08:00',
    reportDate: '2026-11-17',
  },
  rows: [manual, artist, blank, custom],
  siteOrigin: 'https://bwteam-marketing.com',
});

assert.equal(email.count, 4);
assert.equal(email.subject, 'KOL 新申請（2026-11-17）共 4 筆');
assert.deepEqual(email.sources.map((source) => source.label), ['藝人表單', '手動新增', 'IG 廣告', '未填來源']);
assert.match(email.html, /lang="zh-Hant"/);
assert.match(email.html, /dir="ltr"/);
assert.match(email.html, /<h1[^>]*>KOL 新申請<\/h1>/);
assert.match(email.html, /涵蓋：2026-11-16 08:00 至 2026-11-17 08:00/);
assert.match(email.html, /藝人表單（1 筆）/);
assert.match(email.html, /手動新增（1 筆）/);
assert.match(email.html, /IG 廣告（1 筆）/);
assert.match(email.html, /未填來源（1 筆）/);
assert.match(email.html, /林大文（Lam Tai Man）/);
assert.match(email.html, /陳小美&lt;script&gt;/);
assert.doesNotMatch(email.html, /<script>/);
assert.match(email.html, /主持人（上台型）、平面拍攝模特兒/);
assert.match(email.html, /美食 Food · 食評/);
assert.match(email.html, /https:\/\/www\.instagram\.com\/mei\.eats/);
assert.match(email.html, /粉絲 1\.3萬/);
assert.match(email.html, /待審核/);
assert.match(email.html, /自動通過/);
assert.match(email.html, /已批准/);
assert.match(email.html, /2026-11-16 22:20/);
assert.match(email.html, /#talent\/invite/);
assert.match(email.html, /#talent\/kol-apply/);
assert.match(email.html, /開啟新增與面試/);
assert.match(email.html, /開啟 KOL申請列表/);
assert.doesNotMatch(email.html, /登入碼/);
assert.match(email.text, /黃小華/);
assert.match(email.text, /未填姓名/);

const artistIndex = email.html.indexOf('藝人表單');
const manualIndex = email.html.indexOf('手動新增');
const customIndex = email.html.indexOf('IG 廣告');
const blankIndex = email.html.indexOf('未填來源');
assert.ok(artistIndex < manualIndex && manualIndex < customIndex && customIndex < blankIndex);

const empty = buildKolNewApplyEmail({
  window: mondayMorning,
  rows: [],
});
assert.equal(empty.count, 0);
assert.equal(empty.subject, 'KOL 新申請（2026-12-14）共 0 筆');
assert.match(empty.html, /這個時段沒有新申請/);

const meta = scheduledTaskMeta('kol-new-apply-digest');
assert.equal(meta.label, 'KOL 新申請');
assert.equal(meta.category, 'people');
assert.match(meta.description, /工作天/);
assert.match(meta.description, /來源/);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const fn = read('supabase/functions/kol-new-apply-digest/index.ts');
const migration = read('supabase/migrations/20261217032634_kol_new_apply_weekday_cron.sql');
const config = read('supabase/config.toml');
assert.match(fn, /sendResendEmail/);
assert.match(fn, /service_role/);
assert.match(fn, /KOL_NEW_APPLY_TO/);
assert.match(fn, /KOL_NEW_APPLY_BCC/);
assert.match(fn, /email\.count === 0/);
assert.match(fn, /created_at/);
assert.doesNotMatch(fn, /login_code/);
assert.match(fn, /system-notification-settings/);
assert.match(config, /\[functions\.kol-new-apply-digest\]/);
assert.match(migration, /kol-new-apply-digest/);
assert.match(migration, /0 0 \* \* 1-5/);
assert.match(migration, /functions\/v1\/kol-new-apply-digest/);
assert.match(migration, /cron\.schedule/);
assert.match(migration, /kol_apply_created_at_idx/);

console.log('kol new apply digest: ok');
