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

const itemPattern = /\{ id: '([^']+)', label: '([^']+)', section: '([^']+)'(?:, adminOnly: true)? \}/g;
const items = [...block.matchAll(itemPattern)].map((match) => ({
  id: match[1],
  label: match[2],
  section: match[3],
}));

assert.equal(items.length, 14, `expected 14 tools, got ${items.length}`);
assert.equal(new Set(items.map((item) => item.id)).size, 14, 'tool ids must be unique');

const expected = [
  ['readdy-framer', '網站營運'],
  ['alt-pilot', '網站營運'],
  ['social-automation', '市場營銷'],
  ['hotspot-radar', '市場營銷'],
  ['crosspost', '市場營銷'],
  ['tone-rewrite', '市場營銷'],
  ['templates', '市場營銷'],
  ['ai-caption', '媒體設計'],
  ['prompt-library', '媒體設計'],
  ['seo-radar', '廣告助手'],
  ['ai-title', '廣告助手'],
  ['ai-keyword', '廣告助手'],
  ['training-modules', '學習培訓'],
  ['training-progress', '學習培訓'],
];

assert.deepEqual(
  items.map(({ id, section }) => [id, section]),
  expected,
  'tools-center grouping/order mismatch',
);

assert.deepEqual(
  [...new Set(items.map((item) => item.section))],
  ['網站營運', '市場營銷', '媒體設計', '廣告助手', '學習培訓'],
  'first-level menu order mismatch',
);

assert.match(sidebar, /collapsibleSections/, 'Sidebar must handle collapsible sections');
assert.match(sidebar, /aria-expanded=/, 'section toggle must expose aria-expanded');
assert.match(sidebar, /collapsedSections/, 'Sidebar must track collapsed sections');
assert.match(sidebar, /groupBySection/, 'Sidebar must group items by section');
assert.match(sidebar, /subItem\.section/, 'flat modules must keep section headings');

console.log('tools-center groups: ok');
