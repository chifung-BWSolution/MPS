import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLocationHash,
  buildSameOriginHref,
  handleAppHrefClick,
  isModifiedClick,
  shouldOpenHrefInNewTab,
} from '../src/lib/appNavigation.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

assert.equal(isModifiedClick(undefined), false);
assert.equal(isModifiedClick({}), false);
assert.equal(isModifiedClick({ ctrlKey: true }), true);
assert.equal(isModifiedClick({ metaKey: true }), true);
assert.equal(isModifiedClick({ shiftKey: true }), true);
assert.equal(isModifiedClick({ button: 1 }), true);
assert.equal(isModifiedClick({ button: 0 }), false);

Object.defineProperty(globalThis, 'window', {
  value: {
    location: { pathname: '/app', search: '', hash: '#dashboard/overview' },
    open(href: string, target: string, features: string) {
      opened.push({ href, target, features });
      return null;
    },
  },
  configurable: true,
});

const opened: { href: string; target: string; features: string }[] = [];

assert.equal(buildSameOriginHref('quotation/pitching'), '/app#quotation/pitching');
assert.equal(buildSameOriginHref('#website/list?id=ws-1'), '/app#website/list?id=ws-1');

assert.equal(applyLocationHash('quotation/projects?id=p1'), false);
assert.equal(window.location.hash, '#quotation/projects?id=p1');
assert.equal(opened.length, 0);

assert.equal(applyLocationHash('quotation/pitching?id=p2', { ctrlKey: true }), true);
assert.equal(window.location.hash, '#quotation/projects?id=p1');
assert.equal(opened.length, 1);
assert.equal(opened[0].href, '/app#quotation/pitching?id=p2');
assert.equal(opened[0].target, '_blank');

assert.equal(applyLocationHash('marketing/google-ads?campaign=1', { metaKey: true }), true);
assert.equal(opened.length, 2);
assert.equal(opened[1].href, '/app#marketing/google-ads?campaign=1');

assert.equal(shouldOpenHrefInNewTab({ ctrlKey: true }), true);
assert.equal(shouldOpenHrefInNewTab({ button: 0 }), false);

const sameTab: string[] = [];
const preventCalls: string[] = [];
handleAppHrefClick(
  { ctrlKey: true, preventDefault: () => preventCalls.push('p') },
  '/app#quotation/pitching?id=row-1',
  () => sameTab.push('same'),
);
assert.equal(sameTab.length, 0);
assert.equal(preventCalls.length, 1);
assert.equal(opened.at(-1)?.href, '/app#quotation/pitching?id=row-1');

handleAppHrefClick(
  { button: 0 },
  '/app#quotation/projects?id=row-2',
  () => sameTab.push('same'),
);
assert.equal(sameTab.join(','), 'same');

const topNav = read('src/components/layout/TopNav.tsx');
assert.match(topNav, /<AppLink/);
assert.doesNotMatch(topNav, /onClick=\{\(\) => navigateTo\(menuItem\.id\)\}/);

const sidebar = read('src/components/layout/Sidebar.tsx');
assert.match(sidebar, /<AppLink/);
assert.match(sidebar, /module=\{subItem\.linkTo\?\.module \?\? currentModule\}/);
assert.match(sidebar, /subModule=\{subItem\.linkTo\?\.subModule \?\? subItem\.id\}/);

const appContext = read('src/context/AppContext.tsx');
assert.match(appContext, /installAppNavGestureListener/);
assert.match(appContext, /applyLocationHash/);

const videoBlock = appContext.slice(appContext.indexOf("id: 'video'"), appContext.indexOf("id: 'talent'"));
const videoIds = [...videoBlock.matchAll(/id: '([^']+)'/g)].map((match) => match[1]);
assert.equal(new Set(videoIds).size, videoIds.length, '影片製作側欄 id 不可重複');
// 三個影片 AI 工具都是工具中心捷徑，側欄另成「工具中心」一組。
for (const id of ['link-script-storyboard', 'link-ai-video-prompt', 'link-cantonese-vo-prompt']) {
  assert.ok(videoIds.includes(id), id);
}
assert.match(videoBlock, /section: '工具中心'/);
assert.match(videoBlock, /linkTo: \{ module: 'tools-center', subModule: 'script-storyboard' \}/);
assert.match(videoBlock, /linkTo: \{ module: 'tools-center', subModule: 'ai-video-prompt' \}/);
assert.match(videoBlock, /linkTo: \{ module: 'tools-center', subModule: 'cantonese-vo-prompt' \}/);
assert.match(appContext, /module: 'tools-center',\s*subModule: sub === 'ai-video-prompt' \|\| sub === 'link-ai-video-prompt'/);

assert.match(sidebar, /currentModule === 'video'/);
assert.match(sidebar, /工具中心/);
assert.match(sidebar, /renderSection\('設定'/);
assert.match(videoBlock, /id: 'channels', label: '頻道設定', section: '設定'/);
assert.match(videoBlock, /id: 'accounts', label: '平台帳號', section: '設定'/);
assert.match(videoBlock, /id: 'login-methods', label: '登入方式', section: '設定'/);

const marketingBlock = appContext.slice(appContext.indexOf("id: 'marketing'"), appContext.indexOf("id: 'video'"));
assert.match(sidebar, /currentModule === 'marketing'/);
assert.match(sidebar, /SettingsGroupedSidebarNav/);
assert.match(marketingBlock, /id: 'ads-data-sync', label: '廣告數據同步', section: '設定'/);
assert.match(marketingBlock, /id: 'ads-tags', label: '廣告標籤', section: '設定'/);
assert.match(marketingBlock, /id: 'ads-email-alert', label: '電郵預警通知', section: '設定'/);

// 影片製作不再原地打開這兩個工具。
const videoModule = read('src/components/video/VideoModule.tsx');
assert.doesNotMatch(videoModule, /FilmPromptToolPage/);
assert.doesNotMatch(videoModule, /hostModule="video"/);

const toolsBlock = appContext.slice(appContext.indexOf("id: 'tools-center'"), appContext.indexOf("id: 'finance'"));
const toolIds = [...toolsBlock.matchAll(/id: '([^']+)'/g)].map((match) => match[1]);
assert.equal(new Set(toolIds).size, toolIds.length, '工具中心 id 不可重複');
assert.match(toolsBlock, /id: 'script-storyboard', label: '腳本分鏡生成', section: '媒體製作'/);
assert.ok(toolsBlock.indexOf("id: 'script-storyboard'") < toolsBlock.indexOf("id: 'ai-video-prompt'"));
assert.ok(toolsBlock.indexOf("id: 'ai-video-prompt'") < toolsBlock.indexOf("id: 'cantonese-vo-prompt'"));

const pitching = read('src/components/quotation/PitchingModule.tsx');
assert.match(pitching, /appHrefClickProps\(buildQuotationProjectHref/);
const projectList = read('src/components/quotation/ProjectModule.tsx');
assert.match(projectList, /appHrefClickProps\(buildQuotationProjectHref/);

console.log('app navigation: ok');
