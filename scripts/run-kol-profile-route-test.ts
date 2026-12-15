import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  kolProfileBackTarget,
  kolProfileQuery,
  legacyKolListProfileRedirectHash,
  readKolProfileFrom,
  readKolProfileId,
} from '../src/lib/kolProfileNavigation.ts';
import { mergeKolInterviewRecords } from '../src/components/talent/kolInterviewRecords.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const id = '11111111-2222-4333-8444-555555555555';

assert.equal(kolProfileQuery(id), `id=${id}`);
assert.equal(kolProfileQuery(id, 'food'), `id=${id}&from=food`);
assert.equal(kolProfileQuery(id, 'all'), `id=${id}`);
assert.equal(kolProfileQuery(id, 'shortlist'), `id=${id}`);

assert.equal(readKolProfileId(`#talent/kol-profile?id=${id}`), id);
assert.equal(readKolProfileId(`#talent/kol-profile?id=${id}&from=beauty`), id);
assert.equal(readKolProfileId('#talent/kol-profile'), null);
assert.equal(readKolProfileId(`#talent/kol-list?id=${id}`), null);
assert.equal(readKolProfileFrom(`#talent/kol-profile?id=${id}&from=new-beauty`), 'new-beauty');
assert.equal(readKolProfileFrom(`#talent/kol-profile?id=${id}&from=star`), null);

assert.equal(kolProfileBackTarget('food').subModule, 'kol-food');
assert.equal(kolProfileBackTarget('beauty').label, '返回美容KOL');
assert.equal(kolProfileBackTarget(null).subModule, 'kol-list');

assert.equal(
  legacyKolListProfileRedirectHash(`#talent/kol-list?id=${id}`),
  `talent/kol-profile?id=${id}`,
);
assert.equal(legacyKolListProfileRedirectHash('#talent/kol-list'), null);
assert.equal(legacyKolListProfileRedirectHash('#talent/kol-profile?id=' + id), null);

const applyInterview = {
  id: 'apply-1',
  interviewed: true,
  interview_scheduled_at: '2026-12-01T10:00:00.000Z',
  interview_overall: 8,
  interview_rating: { appearance: 8, speaking: 7, posture: 8, personality: 9, oncamera: 8 },
  interview_notes: '態度積極',
  audition_media_urls: ['https://example.com/clip'],
  source: 'artist_form',
};
const ratingMirror = {
  id: 'rating-1',
  overall_score: 4,
  notes: 'mirror',
  created_at: '2026-12-01T10:05:00.000Z',
  rating_kind: 'interview',
};

const merged = mergeKolInterviewRecords([applyInterview], [ratingMirror]);
assert.equal(merged.length, 1);
assert.equal(merged[0].originLabel, '藝人面試');
assert.equal(merged[0].overall, 8);
assert.equal(merged[0].overallScale, 10);
assert.equal(merged[0].scores.length, 5);
assert.deepEqual(merged[0].mediaUrls, ['https://example.com/clip']);

const ratingOnly = mergeKolInterviewRecords(
  [{ id: 'apply-empty', interviewed: false }],
  [ratingMirror],
);
assert.equal(ratingOnly.length, 1);
assert.equal(ratingOnly[0].originLabel, '面試評分');
assert.equal(ratingOnly[0].overallScale, 5);

const appContext = read('src/context/AppContext.tsx');
assert.match(appContext, /id: 'kol-profile', label: 'KOL 檔案', hidden: true/);
assert.match(appContext, /redirectLegacyKolListProfileHash/);
assert.match(appContext, /beginPageNavigation\(readAppNavigationPath\(\)/);

const talent = read('src/components/talent/TalentModule.tsx');
assert.match(talent, /case 'kol-profile':/);
assert.match(talent, /<KolProfilePage \/>/);

const list = read('src/components/talent/KolListModule.tsx');
assert.match(list, /navigateTo\('talent', 'kol-profile'/);
assert.doesNotMatch(list, /setDetail\(/);
assert.doesNotMatch(list, /KolCooperationHistory/);

const panel = read('src/components/workspace/NewlyApprovedKolPanel.tsx');
assert.match(panel, /subModule="kol-profile"/);

const page = read('src/components/talent/KolProfilePage.tsx');
assert.match(page, /面試記錄/);
assert.match(page, /KolCooperationHistory/);
assert.match(page, /mergeKolInterviewRecords/);

console.log('kol profile route tests passed');
