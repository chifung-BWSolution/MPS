import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appContext = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const sidebar = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');

const start = appContext.indexOf("id: 'tools-center'");
assert.ok(start > 0, 'tools-center menu missing');

const finance = appContext.indexOf("id: 'finance'", start);
assert.ok(finance > start, 'tools-center block end not found');
const block = appContext.slice(start, finance);

assert.match(block, /collapsibleSections:\s*true/, 'tools-center must enable collapsibleSections');
assert.match(block, /defaultSub:\s*'social-automation'/, 'tools-center must keep social-automation as default');

const itemPattern = /id: '([^']+)',\s*label: '([^']+)',\s*section: '([^']+)'([^}]*)\}/g;
const items = [...block.matchAll(itemPattern)].map((match) => ({
  id: match[1],
  label: match[2],
  section: match[3],
  extra: match[4],
}));

const expected = [
  ['readdy-framer', '網站營運'],
  ['alt-pilot', '網站營運'],
  ['social-automation', '市場營銷'],
  ['hotspot-radar', '市場營銷'],
  ['crosspost', '市場營銷'],
  ['tone-rewrite', '市場營銷'],
  ['templates', '市場營銷'],
  ['quote-event', '活動策劃'],
  ['quote-web', '活動策劃'],
  ['ai-caption', '媒體設計'],
  ['prompt-library', '媒體設計'],
  ['ai-video-prompt', '影片製作'],
  ['cantonese-vo-prompt', '影片製作'],
  ['seo-radar', '廣告助手'],
  ['ai-title', '廣告助手'],
  ['ai-keyword', '廣告助手'],
  ['training-modules', '學習培訓'],
  ['training-progress', '學習培訓'],
];

assert.equal(items.length, expected.length, `expected ${expected.length} tools, got ${items.length}`);
assert.equal(new Set(items.map((item) => item.id)).size, expected.length, 'tool ids must be unique');

assert.deepEqual(
  items.map(({ id, section }) => [id, section]),
  expected,
  'tools-center grouping/order mismatch',
);

assert.deepEqual(
  [...new Set(items.map((item) => item.section))],
  ['網站營運', '市場營銷', '活動策劃', '媒體設計', '影片製作', '廣告助手', '學習培訓'],
  'first-level menu order mismatch',
);

const social = items.find((item) => item.id === 'social-automation');
assert.ok(social, 'social-automation missing');
assert.match(social.extra, /badge:\s*'Demo'/, 'social-automation must show a Demo pill');
assert.match(social.extra, /caption:\s*'（非公開）'/, 'social-automation must be marked 非公開');
assert.match(social.extra, /adminOnly:\s*true/, 'social-automation must be admin only');

assert.match(sidebar, /collapsibleSections/, 'Sidebar must handle collapsible sections');
assert.match(sidebar, /aria-expanded=/, 'section toggle must expose aria-expanded');
assert.match(sidebar, /collapsedSections/, 'Sidebar must track collapsed sections');
assert.match(sidebar, /groupBySection/, 'Sidebar must group items by section');
assert.match(sidebar, /subItem\.badge/, 'Sidebar must render the Demo pill');
assert.match(sidebar, /subItem\.caption/, 'Sidebar must render the 非公開 note');
assert.match(sidebar, /subItem\.adminOnly/, 'Sidebar must hide admin-only tools');
assert.match(sidebar, /subItem\.section/, 'flat modules must keep section headings');

console.log('tools-center groups: ok');
