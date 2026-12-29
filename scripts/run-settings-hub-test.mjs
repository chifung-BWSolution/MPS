import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEGACY_MODULE_SETTINGS_ROUTES,
  SETTINGS_CATALOG,
  SETTINGS_CATALOG_IDS,
  SETTINGS_CATEGORIES,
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
import {
  SETTINGS_CATEGORY_SHORT_LABELS,
  SETTINGS_HUB_CARD_COPY,
  SETTINGS_HUB_CARD_ORDER,
} from '../src/lib/settingsHubConfig.ts';
import {
  SETTINGS_DOMAINS,
  SETTINGS_PAGE_TOTAL,
  SETTINGS_TOTAL_WITH_HOME,
  settingsDomainPageCount,
  settingsPageLocation,
} from '../src/lib/settingsDomains.ts';
import { resolveSidebarHomeTarget } from '../src/lib/sidebarHome.ts';
import {
  LEGACY_SETTINGS_CATEGORIES,
  LEGACY_SETTINGS_CATEGORY_BY_ITEM,
} from '../src/lib/settingsHubLegacy.ts';

/**
 * 「設置」改版契約（設計書 v1.0）：
 * 1. 11 個設定頁全部住在 #settings/<id>，舊網址有轉址對照。表格設定已搬回網站系統側欄。
 * 2. 設置總覽分成 4 大類型，每類 2–3 項，卡片是工具中心式（徽章＋說明＋狀態＋主按鈕）。
 * 3. 左下角不再有重複的「設置」入口；完整清單由頂部「系統設定」側欄提供。
 * 4. 側欄「返回」回到當前模組首頁（設置／系統設定分開文案）。
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const EXPECTED_SETTINGS_IDS = [
  'work-categories',
  'output-types',
  'doc-types',
  'project-types',
  'channels',
  'accounts',
  'login-methods',
  'ads-data-sync',
  'ads-tags',
  'ads-email-alert',
  'analytics-connections',
];

const EXPECTED_LEGACY_ROUTES = [
  'day-report/work-categories',
  'day-report/output-types',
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
assert.match(settingsBlock, /defaultSub: SETTINGS_HOME_ID/, '系統設定預設落在設置總覽');
assert.match(settingsBlock, /id: SETTINGS_HOME_ID/, '系統設定模組要保留設置總覽路由');
assert.match(settingsBlock, /id: 'profile'[^}]*hidden: true/, '個人設定已移到右上角齒輪，路由保留但不在側欄');
assert.doesNotMatch(
  appContext,
  /sub === SETTINGS_HOME_ID\)[\s\S]{0,80}resolveSubModule\('settings', 'profile'\)/,
  '經典版面也要能打開設置總覽，不可再轉去個人設定',
);
assert.match(settingsBlock, /\.\.\.moduleSettingsSubMenus/, '系統設定模組要掛上集中過來的設定頁');
// 定時任務、整合連接、權限矩陣進經典系統設定側欄，不再被現代主題獨占。
for (const id of ['scheduled-tasks', 'integrations', 'permissions-matrix']) {
  assert.match(settingsBlock, new RegExp(`id: '${id}'`), `${id} 要留在系統設定選單`);
  assert.doesNotMatch(
    settingsBlock,
    new RegExp(`id: '${id}'[^}]*modernOnly`),
    `${id} 不可再標成現代限定`,
  );
}
assert.match(
  read('src/components/settings/SettingsModule.tsx'),
  /settings-classic/,
  '經典版面打開營運設定頁時要套上經典樣式',
);
assert.doesNotMatch(
  read('src/components/settings/SettingsModule.tsx'),
  /theme-modern/,
  '營運設定頁在經典版面不可再包進現代主題',
);
assert.match(read('src/index.css'), /html\.settings-classic \.m-hero/, '經典樣式要收平現代頁頭');
for (const id of ['notification-preferences', 'login-security']) {
  assert.match(
    settingsBlock,
    new RegExp(`id: '${id}'[^}]*modernOnly: true[^}]*hidden: true`),
    `${id} 必須是現代主題限定且不在側欄`,
  );
}
assert.match(appContext, /MODERN_ONLY_SETTINGS_SUBMODULES/, '經典主題要有現代限定頁的退回清單');
assert.match(
  appContext,
  /MODERN_ONLY_SETTINGS_SUBMODULES\.has\(sub \?\? ''\)[\s\S]{0,80}SETTINGS_HOME_ID/,
  '經典主題直接開現代頁時要回設置總覽',
);
assert.match(appContext, /LEGACY_MODULE_SETTINGS_ROUTES\[/, 'resolveRoute 要處理舊網址轉址');
assert.match(appContext, /CLASSIC_MODULE_SETTINGS_ROUTES\[/, 'resolveRoute 要處理經典主題的 #settings/* 退回');
assert.match(appContext, /module: 'settings', subModule: legacySettingsSub/, '現代主題舊網址要轉到 #settings/*');
assert.match(appContext, /layoutTheme/, 'AppContext 要提供版面主題');
assert.match(appContext, /themeIntroVisible/, 'AppContext 要提供首次提示狀態');
assert.match(appContext, /setActiveLayoutTheme/, '主題切換要同步給 resolveRoute');
assert.match(appContext, /resolveRoute/, 'resolveRoute 仍是唯一路由入口');

// 4. 4 大類型：1 / 3 / 3 / 4 共 11 項
const EXPECTED_CATEGORY_IDS = [
  'website-tracking',
  'ads-alerts',
  'accounts-auth',
  'master-data',
];
assert.deepEqual(
  SETTINGS_CATEGORIES.map((category) => category.id),
  EXPECTED_CATEGORY_IDS,
  '設置總覽必須剛好 4 大類型，且順序固定',
);
const EXPECTED_CATEGORY_COUNTS = {
  'website-tracking': 1,
  'ads-alerts': 3,
  'accounts-auth': 3,
  'master-data': 4,
};
for (const category of SETTINGS_CATEGORIES) {
  assert.ok(category.label && category.description && category.dotClass, `${category.id} 需要標題、說明與色點`);
  const count = SETTINGS_CATALOG.filter((item) => item.categoryId === category.id).length;
  assert.equal(count, EXPECTED_CATEGORY_COUNTS[category.id], `${category.id} 的設定數不正確`);
}
assert.equal(
  Object.values(EXPECTED_CATEGORY_COUNTS).reduce((total, count) => total + count, 0),
  11,
  '4 大類型必須覆蓋全部 11 項設定',
);
for (const item of SETTINGS_CATALOG) {
  assert.ok(EXPECTED_CATEGORY_IDS.includes(item.categoryId), `${item.id} 分類不在 4 大類型內`);
  assert.ok(SETTINGS_CATEGORY_SHORT_LABELS[item.categoryId], `${item.id} 缺少篩選短標籤`);
}

// 5. 卡片文案與動作：11 項都要有類型標籤、狀態徽章、說明、摘要與主按鈕
assert.deepEqual(
  [...SETTINGS_HUB_CARD_ORDER].sort(),
  [...EXPECTED_SETTINGS_IDS].sort(),
  '卡片順序表必須覆蓋全部 11 項設定',
);
for (const id of EXPECTED_SETTINGS_IDS) {
  const copy = SETTINGS_HUB_CARD_COPY[id];
  assert.ok(copy, `${id} 缺少設置總覽卡片文案`);
  for (const field of ['typeLabel', 'badge', 'description', 'statusSummary', 'primaryLabel']) {
    assert.ok(copy[field] && copy[field].trim(), `${id} 的 ${field} 不可為空`);
  }
  assert.ok(copy.description.length >= 20, `${id} 的用途說明太短`);
}
// 主按鈕要用具體動詞，而不是「開啟設定」。
assert.equal(SETTINGS_HUB_CARD_COPY['analytics-connections'].primaryLabel, '管理連接');
assert.equal(SETTINGS_HUB_CARD_COPY['ads-data-sync'].primaryLabel, '設定同步');
assert.equal(SETTINGS_HUB_CARD_COPY['channels'].primaryLabel, '管理頻道');
assert.equal(SETTINGS_HUB_CARD_COPY['work-categories'].primaryLabel, '編輯規則');

// 6. 側欄：移除左下角重複「設置」入口；頂部系統設定仍列完整清單
const sidebar = read('src/components/layout/Sidebar.tsx');
assert.doesNotMatch(sidebar, /模組設置/, '左下角不再有模組「設置」入口');
assert.doesNotMatch(sidebar, /onOpenModuleSettings|ModuleSettingsDrawer|aria-haspopup="dialog"/, '不再掛設置抽屜');
assert.doesNotMatch(sidebar, /<span>設置<\/span>/, '側欄底部不再渲染「設置」按鈕');
assert.match(sidebar, /SETTINGS_MODULE_NAV_SUB_ITEMS/, '系統設定側欄要有完整設置清單');
assert.match(
  sidebar,
  /isModernTheme && isSettingsModule[\s\S]{0,120}SETTINGS_MODULE_NAV_SUB_ITEMS/,
  '現代主題的系統設定側欄要補回設置總覽與設定頁',
);
assert.match(sidebar, /resolveSidebarHomeTarget/, '返回動線要由共用邏輯決定');
assert.match(sidebar, /sidebarHomeTarget\.label/, '返回按鈕文案要跟著當前模組變');
assert.match(sidebar, /isSettingsContextSubModule/, '側欄要辨識設置情境');
assert.match(sidebar, /sidebarNavItems\.map/, '側欄仍直接列出可點頁面');
assert.match(sidebar, /classicOnly && isModernTheme/, '現代主題要隱藏 classicOnly 設置項');
const appLayout = read('src/components/layout/AppLayout.tsx');
assert.doesNotMatch(appLayout, /ModuleSettingsDrawer/, '版面不再掛設置抽屜');

// 7. 返回當前模組首頁（設計書 §2.2）
assert.deepEqual(
  resolveSidebarHomeTarget({
    moduleId: 'settings',
    moduleLabel: '系統設定',
    isSettingsContext: true,
    isAtModuleHome: false,
  }),
  { label: '返回設置首頁', module: 'settings', subModule: SETTINGS_HOME_ID },
  '設置子頁要返回設置首頁',
);
assert.deepEqual(
  resolveSidebarHomeTarget({
    moduleId: 'settings',
    moduleLabel: '系統設定',
    isSettingsContext: false,
    isAtModuleHome: false,
  }),
  { label: '返回系統設定首頁', module: 'settings' },
  '系統設定子頁要返回系統設定首頁',
);
assert.deepEqual(
  resolveSidebarHomeTarget({
    moduleId: 'website',
    moduleLabel: '網站系統',
    isSettingsContext: false,
    isAtModuleHome: false,
  }),
  { label: '返回網站系統首頁', module: 'website' },
  '其他模組要返回自己的首頁',
);
assert.deepEqual(
  resolveSidebarHomeTarget({
    moduleId: 'dashboard',
    moduleLabel: '工作首頁',
    isSettingsContext: false,
    isAtModuleHome: false,
  }),
  { label: '返回工作首頁', module: 'dashboard' },
  '工作首頁的模組名稱已含「首頁」，不可重複疊字',
);
assert.equal(
  resolveSidebarHomeTarget({
    moduleId: 'video',
    moduleLabel: '影片製作',
    isSettingsContext: false,
    isAtModuleHome: true,
  }),
  null,
  '已在模組首頁時不渲染返回按鈕',
);

// 8. 設置頁本體與項目類型的模組 scope（保留能力，現由完整設定頁使用）
const moduleSettingPage = read('src/components/settings/ModuleSettingPage.tsx');
for (const id of EXPECTED_SETTINGS_IDS) {
  assert.ok(moduleSettingPage.includes(`'${id}'`) || moduleSettingPage.includes(`${id}:`), `ModuleSettingPage 缺少 ${id} 的頁面渲染`);
}
const projectTypes = read('src/components/quotation/QuotationProjectTypesSettings.tsx');
assert.match(projectTypes, /moduleScope/, '項目類型要接受模組 scope');
assert.match(projectTypes, /type\.section !== scopedSection/, '項目類型要按所屬模組過濾');
assert.match(projectTypes, /disabled=\{Boolean\(scopedSection\)\}/, '新增時所屬模組要鎖定');

// 9. 設置總覽依主題分流：現代 4 類工具中心式；經典保留原 5 類
assert.equal(LEGACY_SETTINGS_CATEGORIES.length, 5, '經典版面保留原本 5 個分類');
assert.deepEqual(
  LEGACY_SETTINGS_CATEGORIES.map((category) => category.id),
  ['day-report', 'project', 'video', 'marketing', 'website'],
  '經典分類順序要與改版前一致',
);
assert.deepEqual(
  Object.keys(LEGACY_SETTINGS_CATEGORY_BY_ITEM).sort(),
  [...EXPECTED_SETTINGS_IDS].sort(),
  '經典分類要覆蓋全部 11 項設定',
);
const settingsModule = read('src/components/settings/SettingsModule.tsx');
const hub = read('src/components/settings/SettingsHub.tsx');
const hubModern = read('src/components/settings/SettingsHubModern.tsx');
const hubClassic = read('src/components/settings/SettingsHubClassic.tsx');
assert.match(settingsModule, /SettingsHub/, 'SettingsModule 要渲染設置總覽');
assert.match(settingsModule, /ModuleSettingPage/, 'SettingsModule 要重用設定頁本體');
assert.match(hub, /layoutTheme === 'modern'/, '設置總覽要依版面主題分流');
assert.match(hub, /SettingsHubModern/, '現代版要渲染新設置總覽');
assert.match(hub, /SettingsHubClassic/, '經典版要渲染原本的設置總覽');
assert.match(hubModern, /SETTINGS_DOMAINS/, '現代總覽要按五大管理領域分組');
assert.match(hubModern, /PageHero/, '現代版設置總覽要有工具中心式的頁頭與指標列');
assert.match(hubModern, /stats=\{\[/, '頁頭要有設定指標');
assert.match(hubModern, /normalizedQuery/, '關鍵字搜尋要即時過濾卡片');
assert.match(hubModern, /m-grid m-grid-3/, '卡片要用 2–3 欄響應式網格');
assert.match(hubModern, /DomainCard/, '現代版要用領域入口卡');
assert.match(hubModern, /visibleSettingsDomains/, '領域入口要按權限過濾');
assert.match(hubModern, /module="settings"/, '主按鈕要指向 #settings/<id>');
const domainHub = read('src/components/settings/SettingsDomainHub.tsx');
assert.match(domainHub, /HubPillBar/, '領域頁要有分類藥丸');
assert.match(domainHub, /PageHero/, '領域頁要有 Hero 與 KPI');
assert.match(domainHub, /m-tool-status setting/, '設定卡要有類型與範疇標籤');
assert.match(domainHub, /visibleDomainGroups/, '領域頁卡片要按權限過濾');
const settingsSidebarNav = read('src/components/layout/SettingsSidebarNav.tsx');
assert.match(settingsSidebarNav, /visibleSettingsDomains/, '側欄要按權限列出五大領域');
assert.match(settingsSidebarNav, /SETTINGS_TOTAL_WITH_HOME/, '側欄總覽徽章要含總覽本身');
assert.match(sidebar, /SettingsSidebarNav/, '系統設定側欄要改用六入口版本');
assert.match(hubClassic, /LEGACY_SETTINGS_CATEGORIES/, '經典版要用原本 5 類目錄');
assert.match(hubClassic, /legacySettingsCategory/, '經典版要按原模組分類');
assert.match(hubClassic, /模組設定/, '經典卡片保留「模組設定」頁腳');
assert.match(hubClassic, /開啟設定/, '經典卡片保留「開啟設定」動作');
assert.match(hubClassic, /AppLink/, '經典卡片維持整張卡片可點');
const topNav = read('src/components/layout/TopNav.tsx');
assert.match(
  topNav,
  /const isActive = currentModule === menuItem\.id;/,
  '#settings/* 要一併高亮頂部「系統設定」',
);
assert.match(topNav, /module="dashboard"[\s\S]{0,80}返回工作首頁/, 'Logo 要成為全站工作首頁入口');

// 10. 現代主題營運設定頁
const scheduledPage = read('src/components/settings/ScheduledTasksPage.tsx');
const integrationsPage = read('src/components/settings/IntegrationsPage.tsx');
const permissionPage = read('src/components/settings/PermissionMatrixPage.tsx');
const preferencePage = read('src/components/settings/NotificationPreferencesPage.tsx');
const securityPage = read('src/components/settings/LoginSecurityPage.tsx');
assert.match(scheduledPage, /useScheduledTasks/, '定時任務頁要讀 cron RPC');
assert.match(scheduledPage, /scheduledTaskMeta/, '定時任務要用可讀名稱');
assert.match(scheduledPage, /setTaskActive/, '定時任務要可啟用／停用');
assert.match(integrationsPage, /useIntegrationStatus/, '整合連接頁要接真實連接狀態');
assert.match(permissionPage, /usePagePermissions/, '權限矩陣頁要接權限 hook');
assert.match(permissionPage, /saveRoleDeniedPaths/, '權限矩陣要可儲存角色 deny 清單');
assert.match(preferencePage, /useUserPreferences/, '通知偏好頁要接 user_preferences');
assert.match(securityPage, /useMyLoginSecurity/, '登入與安全頁要接登入紀錄與 MFA');
assert.match(securityPage, /signOutEverywhere/, '登入與安全頁要提供登出所有裝置');
assert.match(securityPage, /startMfaEnrollment/, '登入與安全頁要可綁定 TOTP');
const securityHook = read('src/hooks/useMyLoginSecurity.ts');
assert.match(securityHook, /mfa\.enroll/, '安全 hook 要呼叫 Supabase MFA enroll');
assert.match(securityHook, /mfa\.verify/, '安全 hook 要驗證 TOTP');

const settingsModuleSource = read('src/components/settings/SettingsModule.tsx');
for (const name of [
  'ScheduledTasksPage',
  'IntegrationsPage',
  'PermissionMatrixPage',
  'NotificationPreferencesPage',
  'LoginSecurityPage',
]) {
  assert.ok(settingsModuleSource.includes(name), `SettingsModule 缺少 ${name} 路由`);
}
assert.match(settingsModuleSource, /activeTab === 'scheduled-tasks'/, 'SettingsModule 要渲染定時任務中心');
const scheduledTasksPage = read('src/components/settings/ScheduledTasksPage.tsx');
assert.match(scheduledTasksPage, /呼叫頻率/, '定時任務中心要有呼叫頻率篩選');
assert.match(scheduledTasksPage, /under_1d/, '呼叫頻率要能篩選不足 1 天的任務');
assert.match(scheduledTasksPage, /1_to_7d/, '呼叫頻率要能篩選 1 至 7 天的任務');
assert.match(scheduledTasksPage, /over_7d/, '呼叫頻率要能篩選超過 7 天的任務');
assert.match(settingsModuleSource, /activeTab === 'permissions-matrix'/, 'SettingsModule 要渲染權限矩陣');

const migration = read('supabase/migrations/20261211120000_modern_settings_expansion.sql');
for (const token of [
  'scheduled_tasks_overview',
  'notification_rules',
  'notification_rule_sends',
  'page_permissions',
  'user_preferences',
]) {
  assert.ok(migration.includes(token), `migration 缺少 ${token}`);
}
assert.match(migration, /is_mps_settings_admin/, 'migration 要有管理員判斷函式');
assert.match(migration, /SECURITY DEFINER/, 'cron RPC 要用 security definer');
assert.match(migration, /cron\.job_run_details/, 'cron RPC 要讀執行紀錄');
assert.doesNotMatch(
  migration,
  /LEFT JOIN LATERAL/,
  '定時任務總覽不能對每支任務各掃一次 cron.job_run_details',
);
assert.match(migration, /60 days/, '定時任務總覽只讀最近 60 日執行紀錄');
const overviewPerf = read('supabase/migrations/20261216180200_scheduled_tasks_overview_perf.sql');
assert.match(overviewPerf, /scheduled_tasks_overview/, '要有定時任務查詢修正 migration');
assert.doesNotMatch(overviewPerf, /LEFT JOIN LATERAL/, '修正後的函式不能恢復逐任務全表掃描');
const overviewRetention = read('supabase/migrations/20261221043402_scheduled_tasks_history_retention.sql');
assert.match(overviewRetention, /purge_cron_job_run_details/, '要有 7 日執行紀錄清理函式');
assert.match(overviewRetention, /7 days/, '定時任務總覽只讀最近 7 日執行紀錄');
assert.match(overviewRetention, /cron-history-purge-daily/, '要每日清理超過 7 日的 cron 執行紀錄');
assert.doesNotMatch(overviewRetention, /LEFT JOIN LATERAL/, '7 日總覽不能恢復逐任務全表掃描');
assert.doesNotMatch(overviewRetention, /GRANT EXECUTE ON FUNCTION public\.purge_cron_job_run_details/, '清理函式不能開放給一般登入帳戶');
const actionMigration = read('supabase/migrations/20261211130000_modern_settings_actions.sql');
assert.match(actionMigration, /set_scheduled_task_active/, 'migration 要有任務啟停 RPC');
assert.match(actionMigration, /is_mps_settings_admin/, '任務啟停要檢查管理員');

const sidebarSource = read('src/components/layout/Sidebar.tsx');
assert.match(
  sidebarSource,
  /subItem\.modernOnly && !isModernTheme/,
  '側欄要在經典主題隱藏現代限定頁',
);
assert.match(sidebarSource, /settingsGroups/, '現代系統設定側欄要依分組排序');
assert.doesNotMatch(sidebarSource, /side-group/, '系統設定側欄不渲染概覽／營運自動化這類分組標題');
const navSource = read('src/components/layout/TopNav.tsx');
assert.match(navSource, /notification-preferences/, '齒輪要加入通知偏好');
assert.match(navSource, /login-security/, '齒輪要加入登入與安全');
assert.match(navSource, /layoutTheme === 'modern'/, '齒輪的全域頁只在現代主題顯示');

const appContextSource = read('src/context/AppContext.tsx');
assert.match(appContextSource, /canAccessPage/, 'AppContext 要提供頁面權限判斷');
assert.match(
  appContextSource,
  /if \(layoutTheme !== 'modern'\) return true;/,
  '權限矩陣不可影響經典主題',
);
assert.match(
  read('src/components/home.tsx'),
  /canAccessPage/, '直接開網址也要套用權限矩陣',
);

// 11. 版面主題：預設經典、仍可切換到現代，且首次進入有提示
assert.equal(DEFAULT_LAYOUT_THEME, 'classic', '第一次進入預設經典版面');
assert.equal(isLayoutTheme('modern'), true);
assert.equal(isLayoutTheme(''), false);
assert.equal(LAYOUT_THEME_LABELS.modern, '現代');
assert.equal(LAYOUT_THEME_LABELS.classic, '經典');
assert.equal(LAYOUT_THEME_STORAGE_KEY.includes('theme'), true);
assert.equal(LAYOUT_THEME_SWITCH_ENABLED, true, '主題切換入口要開放');
assert.equal(resolveInitialLayoutTheme(), 'classic', '未儲存過主題時初始版面是經典');
assert.match(topNav, /LAYOUT_THEME_SWITCH_ENABLED && \(/, '切換按鈕要受旗標控制');
assert.match(topNav, /setLayoutTheme/, '頂部導覽保留主題切換實作');
assert.match(topNav, /LAYOUT_THEME_LABELS\[layoutTheme\]/, '切換按鈕要顯示目前主題');
assert.match(topNav, /themeIntroVisible/, '第一次進入要顯示浮窗');
assert.match(topNav, /已套用現代版面/, '浮窗要說明目前已套用現代版面');
assert.match(topNav, /切換到\{LAYOUT_THEME_LABELS/, '浮窗要提供切換到另一個主題');
assert.match(topNav, /保留\{LAYOUT_THEME_LABELS/, '浮窗要提供保留目前主題');
assert.match(topNav, /頂部「系統設定」/, '浮窗要說明設置已收歸頂部「系統設定」');
assert.match(topNav, /右上角搜尋框右邊/, '浮窗要指出獨立的主題切換按鈕');
// 右上角齒輪：全域設定（個人設定），主題切換保持獨立
assert.match(topNav, /aria-haspopup="menu"/, '右上角要有齒輪選單');
assert.match(topNav, /settingsMenuOpen/, '齒輪選單要有開關狀態');
assert.match(topNav, /aria-label="全域設定"/, '齒輪選單要是全域設定');
assert.match(topNav, /subModule="profile"/, '個人設定要從齒輪選單進入');
assert.match(topNav, /ArrowLeftRight/, '版面主題要有獨立的切換按鈕');
assert.doesNotMatch(topNav, /role="menuitemradio"/, '版面主題不可放進全域設定選單');
const themeLib = read('src/lib/layoutTheme.ts');
assert.match(themeLib, /DEFAULT_LAYOUT_THEME: LayoutTheme = 'classic'/, '預設主題必須是經典');
assert.match(themeLib, /LAYOUT_THEME_SWITCH_ENABLED = true/, '切換入口旗標預設開放');
assert.match(themeLib, /applyLayoutThemeToDocument/, '主題要同步到 <html> 的 class');
assert.match(themeLib, /localStorage/, '主題選擇要記住');
assert.match(appContext, /if \(!LAYOUT_THEME_SWITCH_ENABLED\) return;/, '關閉時不接受主題切換');
assert.match(
  appContext,
  /LAYOUT_THEME_SWITCH_ENABLED && readStoredLayoutTheme\(\) === null/,
  '首次進入才顯示提示',
);

// 12. 全站現代皮膚：模組內容要掛 .m-page，classic 不掛
const home = read('src/components/home.tsx');
assert.match(home, /layoutTheme === 'modern' \? 'm-page/, '模組內容要在 modern 下掛 m-page');
const css = read('src/index.css');
assert.match(css, /\.theme-modern \.m-page h1/, '現代皮膚要覆寫頁面標題');
assert.match(css, /\[class~='shadow-card'\]/, '現代皮膚要覆寫 shadow-card 卡片');
assert.match(css, /\.theme-modern \.m-page table/, '現代皮膚要覆寫資料表');
assert.match(css, /\.m-tool-status\.setting/, '設置總覽要有專用的狀態徽章樣式');
assert.doesNotMatch(css, /m-settings-drawer/, '左下角設置抽屜已移除，不應留下樣式');

// 13. 五大管理領域：分組、計數與權限要跟側欄／總覽／領域頁三邊一致。
assert.equal(SETTINGS_DOMAINS.length, 5, '系統設定要有五大管理領域');
assert.deepEqual(
  SETTINGS_DOMAINS.map((domain) => domain.id),
  ['data-ops', 'org-access', 'automation', 'commerce', 'monitoring'],
  '五個領域的順序要跟設計書一致',
);
const allDomainPageIds = SETTINGS_DOMAINS.flatMap((domain) =>
  domain.groups.flatMap((group) => group.pages.map((page) => page.id)),
);
assert.equal(
  allDomainPageIds.length,
  new Set(allDomainPageIds).size,
  '每個設定頁只能屬於一個領域',
);
assert.equal(SETTINGS_PAGE_TOTAL, 26, '五大領域合計 26 頁');
assert.equal(SETTINGS_TOTAL_WITH_HOME, 27, '加上設置總覽共 27 頁');
assert.doesNotMatch(settingsBlock, /id: 'form-settings'/, '表格設定已搬回網站系統側欄');
assert.doesNotMatch(settingsBlock, /id: 'notification-rules'/, '通知規則中心已從系統設定選單移除');
assert.match(
  appContext,
  /module === 'settings' && sub === 'notification-rules'/,
  '舊 #settings/notification-rules 要轉到電郵通知紀錄',
);
assert.doesNotMatch(settingsBlock, /id: 'roles'/, '角色權限頁已從系統設定選單移除');
assert.doesNotMatch(settingsBlock, /id: 'prd'/, 'PRD功能描述已從系統設定選單移除');
assert.doesNotMatch(settingsBlock, /id: 'daily-command-logs'/, '每日指令記錄已從系統設定選單移除');
assert.doesNotMatch(settingsBlock, /id: 'development-cost'/, '開發成本已從系統設定選單移除');
assert.match(
  appContext,
  /module === 'settings' && sub === 'roles'/,
  '舊 #settings/roles 要轉到權限矩陣',
);
assert.match(
  appContext,
  /module === 'settings' && sub === 'prd'/,
  '舊 #settings/prd 要離開該頁',
);
assert.match(
  appContext,
  /module === 'settings' && sub === 'daily-command-logs'/,
  '舊 #settings/daily-command-logs 要離開該頁',
);
assert.match(
  appContext,
  /module === 'settings' && sub === 'development-cost'/,
  '舊 #settings/development-cost 要離開該頁',
);
assert.equal(
  SETTINGS_DOMAINS.filter((domain) => domain.adminOnly).length,
  4,
  '只有「數據與維運」對團隊開放',
);
for (const domain of SETTINGS_DOMAINS) {
  assert.equal(
    settingsDomainPageCount(domain),
    domain.groups.reduce((total, group) => total + group.pages.length, 0),
    `${domain.id} 的頁數要等於分段合計`,
  );
  assert.ok(domain.kpis.length === 4, `${domain.id} 要有 4 張 KPI`);
  for (const group of domain.groups) {
    assert.ok(group.pages.length > 0, `${group.id} 不可有空分段`);
    for (const page of group.pages) {
      assert.ok(page.label && page.description, `${page.id} 需要標題與說明`);
      assert.ok(page.typeLabel, `${page.id} 需要類型標籤`);
      assert.equal(settingsPageLocation(page.id)?.domain.id, domain.id, `${page.id} 要能反查領域`);
    }
  }
}
// 領域頁的 id 必須不是「設置總覽」本身，也不能重複佔用模組設定頁以外的路由。
assert.equal(allDomainPageIds.includes('home'), false, '領域清單不可包含設置總覽');

console.log('settings hub: ok');
