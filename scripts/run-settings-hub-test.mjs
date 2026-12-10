import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEGACY_MODULE_SETTINGS_ROUTES,
  SETTINGS_CATALOG,
  SETTINGS_CATALOG_IDS,
  SETTINGS_HOME_ID,
  SETTINGS_NAV_ITEMS,
  CLASSIC_MODULE_SETTINGS_ROUTES,
  isSettingsContextSubModule,
  settingsCatalogItemById,
} from '../src/lib/settingsCatalog.ts';
import {
  DEFAULT_LAYOUT_THEME,
  LAYOUT_THEME_LABELS,
  LAYOUT_THEME_STORAGE_KEY,
  LAYOUT_THEME_SWITCH_ENABLED,
  isLayoutTheme,
  resolveInitialLayoutTheme,
} from '../src/lib/layoutTheme.ts';

/**
 * 「設置」集中化契約：
 * 1. 11 個原本散落在模組二級菜單的設定頁，全部住在 #settings/<id>。
 * 2. 舊網址（#video/channels 等）都有轉址對照。
 * 3. 側欄左下角在賬號分割線上方有「設置」入口；進入設置情境時側欄改列設置清單。
 * 4. 設置總覽是仿工具中心的卡片牆，卡片一律 module="settings"。
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const EXPECTED_SETTINGS_IDS = [
  'work-categories',
  'doc-types',
  'project-types',
  'channels',
  'accounts',
  'login-methods',
  'ads-data-sync',
  'ads-tags',
  'ads-email-alert',
  'form-settings',
  'analytics-connections',
];

const EXPECTED_LEGACY_ROUTES = [
  'day-report/work-categories',
  'quotation/doc-types',
  'system-dev/doc-types',
  'quotation/project-types',
  'system-dev/project-types',
  'video/channels',
  'video/accounts',
  'video/login-methods',
  'marketing/ads-data-sync',
  'marketing/google-ads-sync',
  'marketing/facebook-ads-sync',
  'marketing/ads-tags',
  'marketing/ads-email-alert',
  'website/form-settings',
  'website/analytics-connections',
];

// 1. 目錄本身
assert.deepEqual([...SETTINGS_CATALOG_IDS], EXPECTED_SETTINGS_IDS, '設置目錄必須剛好 11 項');
assert.equal(new Set(SETTINGS_CATALOG_IDS).size, SETTINGS_CATALOG_IDS.length, '設置 id 不可重複');
for (const item of SETTINGS_CATALOG) {
  assert.ok(item.label && item.description, `${item.id} 需要 label 與說明`);
  assert.ok(item.categoryId, `${item.id} 需要分類`);
}
assert.equal(SETTINGS_NAV_ITEMS[0]?.id, SETTINGS_HOME_ID, '側欄第一項必須是設置總覽');
assert.equal(SETTINGS_NAV_ITEMS.length, EXPECTED_SETTINGS_IDS.length + 1);
assert.equal(isSettingsContextSubModule(''), false);
assert.equal(isSettingsContextSubModule('profile'), false);
assert.equal(isSettingsContextSubModule(SETTINGS_HOME_ID), true);
assert.equal(isSettingsContextSubModule('channels'), true);
assert.equal(settingsCatalogItemById('channels')?.label, '頻道設定');

// 2. 舊網址對照
assert.deepEqual(
  Object.keys(LEGACY_MODULE_SETTINGS_ROUTES).sort(),
  [...EXPECTED_LEGACY_ROUTES].sort(),
  '舊網址轉址表必須完整',
);
for (const [legacyRoute, targetId] of Object.entries(LEGACY_MODULE_SETTINGS_ROUTES)) {
  assert.ok(SETTINGS_CATALOG_IDS.includes(targetId), `${legacyRoute} 轉向未知的 ${targetId}`);
}
// 經典主題：#settings/<id> 要退回原本模組
for (const id of EXPECTED_SETTINGS_IDS) {
  const target = CLASSIC_MODULE_SETTINGS_ROUTES[id];
  assert.ok(target?.module && target?.subModule, `${id} 缺少經典主題退回路由`);
  assert.equal(
    LEGACY_MODULE_SETTINGS_ROUTES[`${target.module}/${target.subModule}`],
    id,
    `${id} 的經典退回路由要對應回自己的舊網址`,
  );
}

// 3. 模組二級菜單保留經典主題的設置項（classicOnly），現代主題不顯示
const appContext = read('src/context/AppContext.tsx');
const menuStart = appContext.indexOf('export const mainMenuItems');
const menuEnd = appContext.indexOf('interface AppContextType');
assert.ok(menuStart > 0 && menuEnd > menuStart, 'mainMenuItems not found');
const menuSource = appContext.slice(menuStart, menuEnd);
const settingsModuleIndex = menuSource.indexOf("id: 'settings'");
assert.ok(settingsModuleIndex > 0, 'settings module block not found');
const menuWithoutSettings = menuSource.slice(0, settingsModuleIndex);
const settingsBlock = menuSource.slice(settingsModuleIndex);
for (const id of EXPECTED_SETTINGS_IDS) {
  assert.ok(
    new RegExp(`id: '${id}'[^}]*classicOnly: true`).test(appContext),
    `${id} 應以 classicOnly 保留在原本模組（經典主題用）`,
  );
}
assert.match(appContext, /const moduleSettingsSubMenus[\s\S]{0,160}SETTINGS_CATALOG\.map/, '設置清單要由目錄產生');
assert.match(settingsBlock, /defaultSub: 'profile'/, '系統設定維持個人設定為預設頁');
assert.match(settingsBlock, /id: SETTINGS_HOME_ID/, '系統設定模組要保留設置總覽路由');
assert.match(settingsBlock, /\.\.\.moduleSettingsSubMenus/, '系統設定模組要掛上集中過來的設定頁');
assert.match(appContext, /LEGACY_MODULE_SETTINGS_ROUTES\[/, 'resolveRoute 要處理舊網址轉址');
assert.match(appContext, /CLASSIC_MODULE_SETTINGS_ROUTES\[/, 'resolveRoute 要處理經典主題的 #settings/* 退回');
assert.match(appContext, /module: 'settings', subModule: legacySettingsSub/, '現代主題舊網址要轉到 #settings/*');
assert.match(appContext, /layoutTheme/, 'AppContext 要提供版面主題');
assert.match(appContext, /themeIntroVisible/, 'AppContext 要提供首次提示狀態');
assert.match(appContext, /setActiveLayoutTheme/, '主題切換要同步給 resolveRoute');
assert.match(appContext, /resolveRoute/, 'resolveRoute 仍是唯一路由入口');

// 4. 側欄：賬號分割線上方有「設置」，設置情境改列設置清單
const sidebar = read('src/components/layout/Sidebar.tsx');
const shortcutIndex = sidebar.indexOf('Settings shortcut');
const accountIndex = sidebar.indexOf('User Profile Section');
assert.ok(shortcutIndex > 0, '側欄要有設置入口');
assert.ok(accountIndex > shortcutIndex, '設置入口必須在賬號區塊之前（分割線上方）');
assert.match(
  sidebar,
  /module="settings"[\s\S]{0,120}subModule=\{SETTINGS_HOME_ID\}/,
  '設置入口要指向 #settings/home',
);
assert.match(sidebar, /isSettingsContextSubModule/, '側欄要辨識設置情境');
assert.match(sidebar, /visibleSubItems\.map/, '側欄仍直接列出可點頁面');
assert.match(sidebar, /classicOnly && isModernTheme/, '現代主題要隱藏 classicOnly 設置項');
assert.match(sidebar, /\{isModernTheme && \(/, '左下角「設置」入口只在現代主題出現');
assert.match(sidebar, /isModernTheme && currentModule === 'settings'/, '設置情境只在現代主題生效');

// 5. 設置頁由 SettingsModule 渲染，總覽為卡片牆
const settingsModule = read('src/components/settings/SettingsModule.tsx');
const hub = read('src/components/settings/SettingsHub.tsx');
assert.match(settingsModule, /SettingsHub/, 'SettingsModule 要渲染設置總覽');
for (const id of EXPECTED_SETTINGS_IDS) {
  assert.ok(settingsModule.includes(id), `SettingsModule 缺少 ${id} 的頁面渲染`);
}
assert.match(hub, /SETTINGS_CATALOG/, '卡片牆要由目錄產生');
assert.match(hub, /module="settings"/, '卡片要導向 #settings/<id>');
assert.match(hub, /!item\.adminOnly \|\| canSeeAdmin/, '卡片要按權限過濾');

// 6. 版面主題：預設現代、可切換回經典，且首次進入有提示
assert.equal(DEFAULT_LAYOUT_THEME, 'modern', '第一次進入預設現代版面');
assert.equal(isLayoutTheme('modern'), true);
assert.equal(isLayoutTheme(''), false);
assert.equal(LAYOUT_THEME_LABELS.modern, '現代');
assert.equal(LAYOUT_THEME_LABELS.classic, '經典');
assert.equal(LAYOUT_THEME_STORAGE_KEY.includes('theme'), true);
assert.equal(LAYOUT_THEME_SWITCH_ENABLED, true, '主題切換入口要開放');
assert.equal(resolveInitialLayoutTheme(), 'modern', '未儲存過主題時初始版面是現代');
const topNav = read('src/components/layout/TopNav.tsx');
assert.match(topNav, /LAYOUT_THEME_SWITCH_ENABLED && \(/, '切換按鈕要受旗標控制');
assert.match(topNav, /setLayoutTheme/, '頂部導覽保留主題切換實作');
assert.match(topNav, /LAYOUT_THEME_LABELS\[layoutTheme\]/, '切換按鈕要顯示目前主題');
assert.match(topNav, /themeIntroVisible/, '第一次進入要顯示浮窗');
assert.match(topNav, /已套用現代版面/, '浮窗要說明目前已套用現代版面');
assert.match(topNav, /切換到\{LAYOUT_THEME_LABELS/, '浮窗要提供切換到另一個主題');
assert.match(topNav, /保留\{LAYOUT_THEME_LABELS/, '浮窗要提供保留目前主題');
assert.match(topNav, /左下角「設置」/, '浮窗要說明現代版面的設置入口');
assert.match(topNav, /右上角搜尋框右邊/, '浮窗要指出主題切換按鈕位置');
const themeLib = read('src/lib/layoutTheme.ts');
assert.match(themeLib, /DEFAULT_LAYOUT_THEME: LayoutTheme = 'modern'/, '預設主題必須是現代');
assert.match(themeLib, /LAYOUT_THEME_SWITCH_ENABLED = true/, '切換入口旗標預設開放');
assert.match(themeLib, /applyLayoutThemeToDocument/, '主題要同步到 <html> 的 class');
assert.match(themeLib, /localStorage/, '主題選擇要記住');
assert.match(appContext, /if \(!LAYOUT_THEME_SWITCH_ENABLED\) return;/, '關閉時不接受主題切換');
assert.match(
  appContext,
  /LAYOUT_THEME_SWITCH_ENABLED && readStoredLayoutTheme\(\) === null/,
  '首次進入才顯示提示',
);

// 7. 全站現代皮膚：模組內容要掛 .m-page，classic 不掛
const home = read('src/components/home.tsx');
assert.match(home, /layoutTheme === 'modern' \? 'm-page/, '模組內容要在 modern 下掛 m-page');
const css = read('src/index.css');
assert.match(css, /\.theme-modern \.m-page h1/, '現代皮膚要覆寫頁面標題');
assert.match(css, /\[class~='shadow-card'\]/, '現代皮膚要覆寫 shadow-card 卡片');
assert.match(css, /\.theme-modern \.m-page table/, '現代皮膚要覆寫資料表');

console.log('settings hub: ok');
