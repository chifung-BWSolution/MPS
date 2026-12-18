import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  artistFormDraftFromPayload,
  artistFormDraftName,
  artistFormDraftPercent,
  isMissingArtistFormDraftStore,
} from '../src/lib/artistFormDraft.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const parsed = artistFormDraftFromPayload({
  nameZh: '陳大文',
  nameEn: ' Chan ',
  categories: ['kol', 1],
  phone: 123,
  languages: ['cantonese', 'english'],
  extra: 'nope',
});
assert.equal(parsed?.nameZh, '陳大文');
assert.equal(parsed?.nameEn, ' Chan ');
assert.equal(parsed?.categories, undefined);
assert.equal(parsed?.phone, undefined);
assert.deepEqual(parsed?.languages, ['cantonese', 'english']);
assert.equal(parsed && 'extra' in parsed, false);
assert.equal(artistFormDraftFromPayload(null), null);
assert.equal(artistFormDraftFromPayload(['nope']), null);
assert.equal(artistFormDraftName({ displayName: '  Ada  ', nameZh: '  ' }), 'Ada');
assert.equal(artistFormDraftName({ nameZh: '陳大文', nameEn: 'Ada' }), '陳大文');
assert.equal(artistFormDraftName(null), '');
assert.equal(artistFormDraftPercent(null), 0);
assert.equal(artistFormDraftPercent({}), 0);
assert.equal(artistFormDraftPercent({ nameZh: '   ', categories: [] }), 0);
const oneField = artistFormDraftPercent({ nameZh: '陳大文' });
const twoFields = artistFormDraftPercent({ nameZh: '陳大文', phone: '90000000' });
const oneList = artistFormDraftPercent({ categories: ['kol'] });
assert.ok(oneField > 0 && oneField < 100);
assert.ok(twoFields > oneField);
assert.equal(oneList, oneField);
assert.equal(isMissingArtistFormDraftStore({ code: 'PGRST202', message: 'Could not find the function' }), true);
assert.equal(isMissingArtistFormDraftStore({ code: '42501', message: 'permission denied for function delete_artist_form_draft' }), false);
assert.equal(isMissingArtistFormDraftStore(null), false);

const migration = read('supabase/migrations/20261217043000_artist_form_draft.sql');
assert.match(migration, /CREATE TABLE public\.artist_form_draft/);
assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /REVOKE ALL ON TABLE public\.artist_form_draft FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.load_artist_form_draft\(text\) TO anon, authenticated, service_role/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.save_artist_form_draft\(text, jsonb\) TO anon, authenticated, service_role/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.delete_artist_form_draft\(text\) TO authenticated, service_role/);
assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.delete_artist_form_draft\(text\) TO anon/);

const form = read('src/components/settings/TalentApplicationFormV2.tsx');
assert.match(form, /saveArtistFormDraft/);
assert.match(form, /loadArtistFormDraft/);
assert.match(form, /liveDraft/);

const page = read('src/components/talent/TalentInvitePublicPage.tsx');
assert.match(page, /searchParams\.get\('view'\) === '1'/);
assert.match(page, /loadArtistFormDraft/);

const module = read('src/components/talent/TalentModule.tsx');
assert.match(module, /填表編號：\{t\.inviteToken\}/);
assert.match(module, /\/talent\/invite\/\$\{t\.inviteToken\}\?view=1/);
assert.match(module, /deleteArtistFormDraft/);
assert.match(module, /完成 \{percent\}%/);
assert.match(module, /artistFormDraftPercent/);

const api = read('src/lib/artist-apply-api.ts');
assert.match(api, /isMissingArtistFormDraftStore\(error\)/);
assert.match(api, /throw new Error\(error\.message \|\| '刪除同步內容失敗'\)/);

console.log('artist form draft checks passed');
