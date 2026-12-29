import React, { createContext, useContext, useState, useMemo, ReactNode, useCallback, useEffect } from 'react';
import { User, UserRole } from '@/types/app';
import { useAuth } from '@/context/AuthContext';
import { isQuotationSectionModule } from '@/lib/quotationSectionScope';
import { TOOLS_CENTER_CATEGORIES, resolveLegacyToolsCenterCategoryId } from '@/lib/toolsCenterCatalog';
import {
  CLASSIC_MODULE_SETTINGS_ROUTES,
  LEGACY_MODULE_SETTINGS_ROUTES,
  SETTINGS_CATALOG,
  SETTINGS_HOME_ID,
} from '@/lib/settingsCatalog';
import { SETTINGS_DOMAINS } from '@/lib/settingsDomains';
import {
  LAYOUT_THEME_SWITCH_ENABLED,
  applyLayoutThemeToDocument,
  getActiveLayoutTheme,
  readStoredLayoutTheme,
  resolveInitialLayoutTheme,
  setActiveLayoutTheme,
  writeStoredLayoutTheme,
  type LayoutTheme,
} from '@/lib/layoutTheme';
import { beginPageNavigation } from '@/lib/supabaseFetch';
import { fetchDeniedPathsForRole } from '@/hooks/usePagePermissions';
import { resolveAccessRole } from '@/lib/pagePermissionRoles';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import { applyLocationHash, buildSameOriginHref, installAppNavGestureListener } from '@/lib/appNavigation';
import { redirectLegacyKolListProfileHash } from '@/lib/kolProfileNavigation';

export interface SubMenuItem {
  id: string;
  label: string;
  /** 排序用的分組名稱。側欄一般不渲染標題；工作匯報、市場項目、開發項目、廣告管理的「設定」、供應商及藝人，以及影片製作的「工具中心」與「設定」會顯示成分組。 */
  section?: string;
  /** Keep the route, but omit the item from the sidebar. */
  hidden?: boolean;
  /** 下架：側欄不顯示，舊網址改回這個模組的預設頁。 */
  retired?: boolean;
  /** Opens another module instead of a page in the current one. */
  linkTo?: { module: string; subModule: string; query?: string };
  /** Same visibility as 系統設定: 管理層 or above. */
  adminOnly?: boolean;
  /** Small pill after the label, e.g. Demo. */
  badge?: string;
  /** Muted note under the label, e.g. （非公開）. */
  caption?: string;
  /** Super Admin only. Uses the access role resolved from staffs.user_role. */
  superAdminOnly?: boolean;
  /** 只在「經典」主題出現（現代主題把設置頁集中到「設置」，KOL 分類頁則併進「全部KOL」的藥丸篩選）。 */
  classicOnly?: boolean;
  /** 只在「現代」主題出現（經典主題完全看不到，直接開網址也會回首頁）。 */
  modernOnly?: boolean;
  /**
   * 經典主題沒有「總覽」時，不要把這一頁當成模組的落地頁。
   * 直接打開這一頁的網址仍然有效。
   */
  skipClassicDefault?: boolean;
}

/** 只在現代主題提供的系統設定子頁；經典主題直接開網址時回設置總覽。 */
const MODERN_ONLY_SETTINGS_SUBMODULES = new Set([
  'notification-preferences',
  'login-security',
]);

export function resolveSubModule(module: string, sub?: string): string {
  const menuItem = mainMenuItems.find(m => m.id === module);
  const defaultSub = menuItem?.defaultSub || menuItem?.subMenus[0]?.id || 'overview';
  // 「總覽」工作區是現代版面才有的入口：經典版面要落回原本的第一個功能頁，
  // 否則切回經典的人會看到一個新加的空白工作區。
  if (menuItem?.defaultSub === 'overview' && getActiveLayoutTheme() === 'classic' && (!sub || sub === 'overview')) {
    const firstFunctional = menuItem.subMenus.find(
      (item) => item.id !== 'overview' && !item.hidden && !item.retired && !item.skipClassicDefault,
    );
    if (firstFunctional) return firstFunctional.id;
  }
  if (!sub) return defaultSub;
  // Legacy alias: 影片管理 → 影片統籌
  if (module === 'video' && sub === 'management') return 'coordination';
  // Legacy alias: Google / Facebook Ads 同步 → 廣告數據同步
  if (module === 'marketing' && (sub === 'google-ads-sync' || sub === 'facebook-ads-sync')) {
    return 'ads-data-sync';
  }
  const match = menuItem?.subMenus.find((item) => item.id === sub && !item.linkTo);
  if (!match || match.retired) return defaultSub;
  return sub;
}

function preservedHashQuery(module: string, sub: string | undefined, query: string): string {
  const menu = mainMenuItems.find((item) => item.id === module);
  if (!menu) return query;
  if (menu.retired) return '';
  if (sub && menu.subMenus.some((item) => item.id === sub && item.retired)) return '';
  return query;
}

/** Resolve module + submenu, including hashes that moved to another top-level item. */
export function resolveRoute(module: string, sub?: string): { module: string; subModule: string } {
  // 工具中心分類改 id 前的舊網址：轉到新分類，免得舊書籤掉回總覽。
  if (module === 'tools-center') {
    const migrated = resolveLegacyToolsCenterCategoryId(sub);
    if (migrated) return { module: 'tools-center', subModule: migrated };
  }
  // 平面設計 removed: 頁面已刪除，舊網址落在營銷管理首頁。
  if (module === 'graphic-design') {
    return { module: 'marketing', subModule: resolveSubModule('marketing') };
  }
  // Legacy: 平面設計 was under 營銷管理 (#marketing/graphic-design)
  if (module === 'marketing' && sub === 'graphic-design') {
    return { module: 'marketing', subModule: resolveSubModule('marketing') };
  }
  // 供應商頁面改掛在「供應商及藝人」。舊「供應管理」與會計財務網址都轉過去。
  if (
    module === 'supplier' ||
    (module === 'finance' && (sub === 'suppliers' || sub === 'supplier-types'))
  ) {
    return {
      module: 'talent',
      subModule: sub === 'supplier-types' ? 'supplier-types' : 'suppliers',
    };
  }
  // 市場項目以前的供應商捷徑。
  if (
    isQuotationSectionModule(module) &&
    (sub === 'link-suppliers' || sub === 'link-supplier-types')
  ) {
    return {
      module: 'talent',
      subModule: sub === 'link-supplier-types' ? 'supplier-types' : 'suppliers',
    };
  }
  // Removed: mock 報表模組. Live analysis lives in 工作匯報 → 匯報統計.
  if (module === 'report') {
    return { module: 'day-report', subModule: 'team-view' };
  }
  // Removed: mock 文章模組. Tools live in 工具中心 總覽.
  if (module === 'articles') {
    return { module: 'tools-center', subModule: 'home' };
  }
  // 專案策劃 retired: only 項目詳情 survives, under 工作首頁.
  if (module === 'project') {
    return {
      module: 'dashboard',
      subModule: sub === 'detail' ? 'project-detail' : resolveSubModule('dashboard'),
    };
  }
  // Removed: 規劃中心 was a mock-only module
  if (module === 'planning-center') {
    return { module: 'dashboard', subModule: resolveSubModule('dashboard') };
  }
  // Removed: 通知設定 was a local-state demo page
  if (module === 'settings' && sub === 'notifications') {
    return { module: 'settings', subModule: resolveSubModule('settings') };
  }
  // Removed: 電郵連接 was a dedicated Resend status page. The same check lives on 整合連接.
  if (module === 'settings' && sub === 'email-connection') {
    return { module: 'settings', subModule: 'integrations' };
  }
  // Removed: 通知規則中心 was an unwired catalog. Live mail is documented on 系統通知.
  if (module === 'settings' && sub === 'notification-rules') {
    return { module: 'settings', subModule: 'system-notifications' };
  }
  // Removed: 角色權限 was a read-only legend. Page access lives on 權限矩陣.
  if (module === 'settings' && sub === 'roles') {
    return { module: 'settings', subModule: 'permissions-matrix' };
  }
  // Removed: PRD功能描述 was an in-app reader. The same Markdown stays in docs/.
  if (module === 'settings' && sub === 'prd') {
    return { module: 'settings', subModule: resolveSubModule('settings') };
  }
  // Removed: 每日指令記錄.
  if (module === 'settings' && sub === 'daily-command-logs') {
    return { module: 'settings', subModule: resolveSubModule('settings') };
  }
  // Removed: 開發成本. Hourly-rate versions and the export function are gone with the page.
  if (module === 'settings' && sub === 'development-cost') {
    return { module: 'settings', subModule: resolveSubModule('settings') };
  }
  // Removed: V1 藝人表格 preview. Live form is 藝人管理 → 新增與面試.
  if (module === 'settings' && sub === 'talent-form') {
    return { module: 'talent', subModule: 'invite' };
  }
  // 新增藝人 and 面試安排 share kol_apply; old interview bookmarks land on the merged page.
  if (module === 'talent' && sub === 'interviews') {
    return { module: 'talent', subModule: 'invite' };
  }
  if (module === 'settings' && (sub === 'fcc-asana-mail' || sub === 'bw-asana-mail')) {
    return { module: 'website', subModule: 'asana-inquiries' };
  }
  if (module === 'settings' && sub === 'form-settings') {
    return { module: 'website', subModule: 'form-settings' };
  }
  // 現代版面把 KOL 分類頁併進「全部KOL」的藥丸篩選；舊書籤直接落在全部KOL。
  // 經典版面保留原網址與原行為。
  if (
    getActiveLayoutTheme() !== 'classic' &&
    module === 'talent' &&
    (sub === 'kol-food' || sub === 'kol-beauty' || sub === 'kol-new-beauty')
  ) {
    return { module: 'talent', subModule: 'kol-list' };
  }
  // 模組設置的轉址方向隨版面主題相反：
  // - 現代：舊模組網址 → #settings/*（集中設置）
  // - 經典：有人直接開 #settings/* 時，退回原本所屬模組頁
  if (getActiveLayoutTheme() === 'classic') {
    if (module === 'settings' && MODERN_ONLY_SETTINGS_SUBMODULES.has(sub ?? '')) {
      return { module: 'settings', subModule: SETTINGS_HOME_ID };
    }
    const classicTarget = CLASSIC_MODULE_SETTINGS_ROUTES[sub ?? ''];
    if (module === 'settings' && classicTarget) {
      return {
        module: classicTarget.module,
        subModule: resolveSubModule(classicTarget.module, classicTarget.subModule),
      };
    }
  } else {
    const legacySettingsSub = LEGACY_MODULE_SETTINGS_ROUTES[`${module}/${sub ?? ''}`];
    if (legacySettingsSub) {
      return { module: 'settings', subModule: legacySettingsSub };
    }
  }
  // 影片製作側欄的腳本分鏡／分鏡提示詞改回工具中心；舊的 #video/* 網址一併轉過去。
  if (
    module === 'video' &&
    (sub === 'script-storyboard' ||
      sub === 'ai-video-prompt' ||
      sub === 'link-script-storyboard' ||
      sub === 'link-ai-video-prompt')
  ) {
    return {
      module: 'tools-center',
      subModule: sub === 'ai-video-prompt' || sub === 'link-ai-video-prompt' ? 'ai-video-prompt' : 'script-storyboard',
    };
  }
  // 用量管理與志豐開發規則改掛頂部「超級管理員」。舊書籤轉到新網址。
  if (module === 'website' && sub === 'usage') {
    return { module: 'super-admin', subModule: 'usage' };
  }
  if (module === 'system-dev' && sub === 'dev-rules') {
    return { module: 'super-admin', subModule: 'dev-rules' };
  }
  // Removed: 待跟進項目 was a mock-only website page
  if (module === 'website' && sub === 'pending') {
    return { module: 'website', subModule: resolveSubModule('website', 'list') };
  }
  // Removed: 文章列表 was unused mock content
  if (module === 'website' && sub === 'articles-list') {
    return { module: 'website', subModule: resolveSubModule('website', 'list') };
  }
  // Removed: in-app quotation generation. Documents are uploaded to quotation_docs.
  if (isQuotationSectionModule(module) && (sub === 'new' || sub === 'items')) {
    return { module, subModule: 'list' };
  }
  // Removed: mock-only finance invoice / payment / card / company pages.
  if (
    module === 'finance' &&
    (sub === 'invoices' || sub === 'payments' || sub === 'credit-cards' || sub === 'by-company')
  ) {
    return { module: 'finance', subModule: 'recurring' };
  }
  const menuItem = mainMenuItems.find((item) => item.id === module);
  if (menuItem?.retired) {
    return { module: 'dashboard', subModule: resolveSubModule('dashboard') };
  }
  return { module, subModule: resolveSubModule(module, sub) };
}

export function buildAppHash(module: string, subModule?: string): string {
  const resolved = resolveRoute(module, subModule);
  return `${resolved.module}/${resolved.subModule}`;
}

export function buildAppHref(module: string, subModule?: string): string {
  return buildSameOriginHref(buildAppHash(module, subModule));
}

export interface MainMenuItem {
  id: string;
  label: string;
  subMenus: SubMenuItem[];
  /** Submenu used when navigating to the module without a submodule. */
  defaultSub?: string;
  /** 下架：頂部導覽不顯示，舊網址改回工作首頁。 */
  retired?: boolean;
}

const quotationSectionSubMenus: SubMenuItem[] = [
  { id: 'asana-pending', label: 'Asana 待匯入', section: '項目跟進' },
  { id: 'pitching', label: 'Pitching', section: '項目跟進' },
  { id: 'projects', label: 'Project', section: '項目跟進' },
  { id: 'clients', label: '客戶列表', section: '項目跟進' },
  { id: 'important-dates', label: '重要日子', section: '項目跟進' },
  { id: 'list', label: '報價單列表', section: '報價與財務' },
  { id: 'quote-esign', label: '報價簽署台', section: '報價與財務' },
  {
    id: 'project-ar',
    label: '項目AR收款',
    section: '報價與財務',
    linkTo: { module: 'finance', subModule: 'receivables' },
  },
  { id: 'bv-allocation', label: 'BV 分配', section: '報價與財務' },
];

/** 經典主題：文件類型與項目類型收在側欄「設定」；現代主題改由左下角「設置」集中。 */
const quotationSettingsSubMenus: SubMenuItem[] = [
  { id: 'doc-types', label: '文件類型', section: '設定', classicOnly: true },
  { id: 'project-types', label: '項目類型', section: '設定', classicOnly: true },
];

/**
 * 各模組原本的二級「設置／設定」頁，現已集中到 `#settings/<id>`。
 * 這裡只保留 hidden 路由，讓 `resolveRoute` 仍然認得這些 subModule；
 * 完整清單由頂部「系統設定」側欄與設置總覽卡片牆負責。
 */
const moduleSettingsSubMenus: SubMenuItem[] = SETTINGS_CATALOG.map((item) => ({
  id: item.id,
  label: item.label,
  section: item.section,
  hidden: true,
  adminOnly: item.adminOnly,
}));

export const mainMenuItems: MainMenuItem[] = [
  {
    id: 'dashboard',
    label: '工作首頁',
    subMenus: [
      { id: 'overview', label: '儀表板' },
      { id: 'my-projects', label: '我的項目' },
      { id: 'project-detail', label: '項目詳情', hidden: true },
      { id: 'layout-lab', label: '版面對齊試作', hidden: true },
    ],
  },
  {
    id: 'day-report',
    label: '工作匯報',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'submit', label: '提交匯報', section: '每日必做' },
      { id: 'today-team', label: '今日團隊', section: '每日必做' },
      { id: 'team-view', label: '匯報統計', section: '管理分析' },
      { id: 'analytics', label: '項目分析', section: '管理分析' },
      { id: 'work-report', label: '工作報表', section: '管理分析' },
      { id: 'personal-work-log', label: '個人工作記錄', section: '管理分析' },
      { id: 'output-efficiency', label: '成果輸出效率', section: '管理分析' },
      { id: 'project-hour-benefit', label: '項目工時效益', section: '管理分析' },
      { id: 'pm-workload', label: '項目經理負載', section: '管理分析' },
      { id: 'work-categories', label: '工作類型', section: '設定', classicOnly: true },
      { id: 'output-types', label: '成果類型', section: '設定', classicOnly: true },
    ],
  },
  {
    id: 'quotation',
    label: '市場項目',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      ...quotationSectionSubMenus,
      ...quotationSettingsSubMenus,
    ],
  },
  {
    id: 'system-dev',
    label: '開發項目',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      ...quotationSectionSubMenus,
      ...quotationSettingsSubMenus,
    ],
  },
  {
    id: 'website',
    label: '網站系統',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'list', label: '網站列表', section: '站點與數據' },
      { id: 'traffic', label: '網站流量', section: '站點與數據' },
      { id: 'gsc', label: 'Search Console', section: '站點與數據' },
      { id: 'form-settings', label: '表格設定', section: '查詢與表單' },
      { id: 'asana-inquiries', label: 'Asana 查詢', section: '查詢與表單', superAdminOnly: true },
      { id: 'inquiry-stats', label: '查詢統計', section: '查詢與表單', superAdminOnly: true },
      { id: 'inquiry-ads-impact', label: '廣告查詢比較', section: '查詢與表單', superAdminOnly: true },
      { id: 'analytics-connections', label: '分析工具連接', section: '連接設定', classicOnly: true },
    ],
  },
  {
    id: 'marketing',
    label: '廣告管理',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'google-ads', label: 'Google Ads', section: '付費廣告' },
      { id: 'facebook-ads', label: 'Facebook Ads', section: '付費廣告' },
      { id: 'ads-cost-trend', label: '廣告成本趨勢', section: '付費廣告' },
      { id: 'ads-click-trend', label: '廣告點擊趨勢', section: '付費廣告' },
      { id: 'ads-comparison', label: '廣告比較圖表', section: '付費廣告' },
      { id: 'ads-change-history', label: '廣告變更記錄', section: '付費廣告' },
      { id: 'backlink', label: '反向連結 Backlinks', section: '內容與設計' },
      { id: 'ads-data-sync', label: '廣告數據同步', section: '設定', classicOnly: true },
      { id: 'ads-tags', label: '廣告標籤', section: '設定', classicOnly: true },
      { id: 'ads-email-alert', label: '電郵預警通知', section: '設定', classicOnly: true },
    ],
  },
  {
    id: 'video',
    label: '影片製作',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'coordination', label: '影片統籌', section: '管理模組' },
      { id: 'schedule', label: '拍攝排期', section: '製作流程' },
      { id: 'production', label: '影片製作', section: '製作流程' },
      { id: 'review', label: '影片審核', section: '製作流程' },
      { id: 'publish', label: '影片發佈', section: '製作流程' },
      { id: 'bwa-projects', label: 'BWA 項目', section: '製作流程', hidden: true },
      // 三個影片 AI 工具都是工具中心捷徑：點入後離開影片製作，側欄另成「工具中心」一組。
      {
        id: 'link-script-storyboard',
        label: '腳本分鏡生成',
        section: '工具中心',
        linkTo: { module: 'tools-center', subModule: 'script-storyboard' },
      },
      {
        id: 'link-ai-video-prompt',
        label: '分鏡提示詞生成',
        section: '工具中心',
        linkTo: { module: 'tools-center', subModule: 'ai-video-prompt' },
      },
      {
        id: 'link-cantonese-vo-prompt',
        label: '聲演提示詞生成',
        section: '工具中心',
        linkTo: { module: 'tools-center', subModule: 'cantonese-vo-prompt' },
      },
      { id: 'channels', label: '頻道設定', section: '設定', classicOnly: true },
      { id: 'accounts', label: '平台帳號', section: '設定', classicOnly: true },
      { id: 'login-methods', label: '登入方式', section: '設定', classicOnly: true },
    ],
  },
  {
    id: 'talent',
    label: '供應商及藝人',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'list', label: '藝人列表', section: '藝人' },
      { id: 'invite', label: '新增與面試', section: '藝人' },
      { id: 'kol-list', label: '全部KOL', section: '藝人' },
      { id: 'kol-profile', label: 'KOL 檔案', hidden: true },
      // 現代版面把這三頁併進「全部KOL」的藥丸篩選（類型／來源／狀態），
      // 只保留「全部KOL」一個入口；經典版面仍保留原本的分類頁。
      { id: 'kol-food', label: '美食KOL', section: '藝人', classicOnly: true },
      { id: 'kol-beauty', label: '美容KOL', section: '藝人', classicOnly: true },
      { id: 'kol-new-beauty', label: '新美容KOL', section: '藝人', classicOnly: true },
      { id: 'kol-cooperated', label: '已合作KOL', section: '藝人' },
      { id: 'kol-apply', label: 'KOL申請列表', section: '藝人' },
      { id: 'suppliers', label: '供應商管理', section: '供應商' },
      { id: 'supplier-types', label: '供應商類型', section: '設定' },
    ],
  },
  {
    id: 'tools-center',
    label: '工具中心',
    defaultSub: 'home',
    subMenus: [
      // 總覽與四個分類是二級導航。工具本身不再是側欄第三層，
      // 但仍保留原有 id 與 hidden 路由，讓舊書籤及既有 linkTo 照常運作。
      { id: 'home', label: '工具總覽', hidden: true },
      // 總覽側欄的四個橫切入口：不佔用工具 id，由 ToolsCenterSidebarNav 渲染。
      { id: 'ai-tools', label: 'AI 專屬工具', section: '探索視角', modernOnly: true, hidden: true },
      { id: 'tools-favorites', label: '我的收藏', section: '探索視角', modernOnly: true, hidden: true },
      { id: 'tools-new', label: '最新上架', section: '探索視角', modernOnly: true, hidden: true },
      { id: 'tools-recent', label: '最近使用', section: '探索視角', modernOnly: true, hidden: true },
      ...TOOLS_CENTER_CATEGORIES.map(({ id, label }) => ({ id, label })),
      { id: 'readdy-framer', label: 'Readdy → Framer 轉換', section: '網站營運', hidden: true },
      { id: 'alt-pilot', label: 'ALT 助手', section: '網站營運', hidden: true },
      // 已下架：不再進目錄牆，側欄與舊網址一律回工具總覽。
      {
        id: 'social-automation',
        label: '社媒自動化營運',
        section: '文案與分發',
        badge: 'Demo',
        caption: '（非公開）',
        adminOnly: true,
        hidden: true,
        retired: true,
      },
      { id: 'hotspot-radar', label: '熱點雷達', section: '文案與分發', retired: true, hidden: true },
      { id: 'tone-rewrite', label: 'AI文案工坊', section: '文案與分發', hidden: true },
      { id: 'crosspost', label: 'AI跨平台一稿多發', section: '文案與分發', hidden: true },
      { id: 'templates', label: '模板庫', section: '文案與分發', retired: true, hidden: true },
      { id: 'quote-event', label: '活動項目清單生成', section: '報價與簽署', hidden: true },
      { id: 'quote-web', label: '開發項目清單生成', section: '報價與簽署', hidden: true },
      { id: 'quote-esign', label: '報價簽署台', section: '報價與簽署', hidden: true },
      { id: 'ai-caption', label: 'AI 圖片說明生成', section: '媒體設計', retired: true, hidden: true },
      { id: 'prompt-library', label: 'Prompt 資料庫', section: '媒體設計', retired: true, hidden: true },
      { id: 'image-studio', label: 'AI 圖片精修台', section: '媒體製作', hidden: true },
      { id: 'script-storyboard', label: '腳本分鏡生成', section: '媒體製作', hidden: true },
      { id: 'ai-video-prompt', label: '分鏡提示詞生成', section: '媒體製作', hidden: true },
      { id: 'cantonese-vo-prompt', label: '聲演提示詞生成', section: '媒體製作', hidden: true },
      // AI 影片工坊：九個工具共用一份實作（video-studio），卡片與舊網址都走各自的 id。
      { id: 'video-generator', label: 'AI 文生影片', section: '媒體製作', hidden: true },
      { id: 'cinematic-video', label: '電影感鏡頭', section: '媒體製作', hidden: true },
      { id: 'illusion', label: '參考圖生成影片', section: '媒體製作', hidden: true },
      { id: 'lip-sync', label: 'AI 口型同步', section: '媒體製作', hidden: true },
      { id: 'video-upscaler', label: '影片畫質增強', section: '媒體製作', hidden: true },
      { id: 'video-modifier', label: 'AI 影片修改', section: '媒體製作', hidden: true },
      { id: 'seo-radar', label: 'SEO 雷達', section: '廣告助手', retired: true, hidden: true },
      { id: 'ai-title', label: 'AI SEO標題生成器', section: '廣告助手', retired: true, hidden: true },
      { id: 'ai-keyword', label: 'AI 關鍵字生成器', section: '廣告助手', retired: true, hidden: true },
      { id: 'training-modules', label: '培訓模組', section: '學習培訓', retired: true, hidden: true },
      { id: 'training-progress', label: '培訓進度追蹤', section: '學習培訓', retired: true, hidden: true },
    ],
  },
  {
    id: 'finance',
    label: '會計財務',
    defaultSub: 'overview',
    subMenus: [
      { id: 'overview', label: '總覽' },
      { id: 'receivables', label: '應收未收', section: '應收與收入' },
      { id: 'annual-fees', label: '年度收費', section: '應收與收入' },
      { id: 'bad-debts', label: '壞帳列表', section: '應收與收入' },
      { id: 'due-soon', label: '即將到期支出', section: '應付與支出' },
      { id: 'payables', label: '應付未付', section: '應付與支出' },
      { id: 'recurring', label: '自動續訂管理', section: '應付與支出' },
      { id: 'bv-allocation', label: 'BV 分配', section: '業績核算' },
    ],
  },
  {
    id: 'settings',
    label: '系統設定',
    // 「系統設定」預設落在設置總覽；個人設定已移到右上角齒輪選單，
    // 但仍保留 hidden 路由讓舊書籤與齒輪連結可用。
    defaultSub: SETTINGS_HOME_ID,
    subMenus: [
      { id: SETTINGS_HOME_ID, label: '設置總覽', hidden: true },
      // 五大管理領域：側欄與總覽都由 SettingsDomainHub 直接渲染，不出現在平鋪清單。
      ...SETTINGS_DOMAINS.map(({ id, label, adminOnly }) => ({
        id,
        label,
        section: '管理領域',
        modernOnly: true,
        hidden: true,
        adminOnly,
      })),
      { id: 'profile', label: '個人設定', section: '個人與組織', hidden: true },
      // 全域設定：不在側欄出現，由右上角齒輪進入。
      { id: 'notification-preferences', label: '通知偏好', section: '個人與安全', modernOnly: true, hidden: true },
      { id: 'login-security', label: '登入與安全', section: '個人與安全', modernOnly: true, hidden: true },
      // 經典側欄分段：標題寫在 section，順序即顯示順序。
      { id: 'companies', label: '公司管理', section: '系統設定', adminOnly: true },
      { id: 'brands', label: '品牌管理', section: '系統設定', adminOnly: true },
      { id: 'users', label: '用戶管理', section: '系統設定', adminOnly: true },
      { id: 'staff-directory', label: '員工列表', section: '系統設定', adminOnly: true },
      { id: 'permissions-matrix', label: '權限矩陣', section: '系統設定', adminOnly: true },
      { id: 'credit-cards', label: '信用卡管理', section: '選項設定', adminOnly: true },
      { id: 'quotation-settings', label: '客戶報價設定', section: '選項設定', adminOnly: true },
      { id: 'terms-conditions', label: '條款及細則管理', section: '選項設定', adminOnly: true },
      { id: 'options', label: '選項設定', section: '選項設定', adminOnly: true },
      { id: 'system-notifications', label: '電郵通知紀錄', section: '系統監控', adminOnly: true },
      { id: 'scheduled-tasks', label: '定時任務中心', section: '系統監控', adminOnly: true },
      { id: 'integrations', label: '整合連接與憑證', section: '系統監控', adminOnly: true },
      { id: 'ai-usage', label: 'AI 用量統計', section: '系統監控', adminOnly: true },
      { id: 'login-logs', label: '登入紀錄', section: '系統監控', adminOnly: true },
      { id: 'system-feedback', label: '意見反饋', section: '系統監控', adminOnly: true },
      ...moduleSettingsSubMenus,
    ],
  },
  {
    id: 'super-admin',
    label: '超級管理員',
    defaultSub: 'usage',
    subMenus: [
      { id: 'usage', label: '用量管理' },
      { id: 'dev-rules', label: '志豐開發規則' },
    ],
  },
];

interface AppContextType {
  user: User;
  currentModule: string;
  setCurrentModule: (module: string) => void;
  currentSubModule: string;
  setCurrentSubModule: (subModule: string) => void;
  navigateTo: (module: string, subModule?: string, query?: string) => boolean;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  selectedCompanyId: string | null;
  setSelectedCompanyId: (id: string | null) => void;
  selectedBrandId: string | null;
  setSelectedBrandId: (id: string | null) => void;
  /** 版面主題：經典（原樣）／現代（設置集中到左下角「設置」）。 */
  layoutTheme: LayoutTheme;
  setLayoutTheme: (theme: LayoutTheme) => void;
  /** 第一次進入（尚未選過主題）時顯示一次介紹浮窗。 */
  themeIntroVisible: boolean;
  dismissThemeIntro: () => void;
  /** 頁面權限矩陣：path 為 `module` 或 `module/submodule`，沒有設定時回傳 fallback。 */
  canAccessPage: (path: string, fallback?: boolean) => boolean;
  refreshPagePermissions: () => Promise<void>;
}

const fallbackUser: User = {
  id: '0',
  name: 'User',
  email: '',
  role: 'user',
  accessibleCompanies: ['c1', 'c2', 'c3'],
};

// Use globalThis to persist context across HMR reloads
const APP_CONTEXT_KEY = '__AppContext__';
if (!(globalThis as any)[APP_CONTEXT_KEY]) {
  (globalThis as any)[APP_CONTEXT_KEY] = createContext<AppContextType | undefined>(undefined);
}
const AppContext = (globalThis as any)[APP_CONTEXT_KEY] as React.Context<AppContextType | undefined>;

export function AppProvider({ children }: { children: ReactNode }) {
  const { systemUser, session } = useAuth();
  // Parse module/submodule from hash: #module/submodule[?query]
  // Query strings (e.g. campaign detail) must not pollute the submenu id.
  const parseHash = () => {
    const hash = window.location.hash.replace(/^#/, '');
    const path = (hash.split('?')[0] || '').replace(/^\/+/, '');
    const [mod, sub] = path.split('/');
    return { mod: mod || 'dashboard', sub: sub || '' };
  };

  // Full hash, query included. navigateTo() already keys the fetch generation
  // on this string; hashchange must use the same key or it aborts the page
  // that just started loading (e.g. #talent/kol-profile?id=…).
  const readAppNavigationPath = () => window.location.hash.replace(/^#/, '').replace(/^\/+/, '');

  // 版面主題要在第一次 resolveRoute 之前初始化（resolveRoute 會讀 active theme）。
  const [layoutTheme, setLayoutThemeState] = useState<LayoutTheme>(() => {
    const initialTheme = resolveInitialLayoutTheme();
    setActiveLayoutTheme(initialTheme);
    return initialTheme;
  });
  // 切換入口已開放：第一次進入（未儲存過主題）顯示一次說明浮窗。
  const [themeIntroVisible, setThemeIntroVisible] = useState(
    () => LAYOUT_THEME_SWITCH_ENABLED && readStoredLayoutTheme() === null,
  );

  const setLayoutTheme = useCallback((theme: LayoutTheme) => {
    if (!LAYOUT_THEME_SWITCH_ENABLED) return;
    writeStoredLayoutTheme(theme);
    setActiveLayoutTheme(theme);
    setLayoutThemeState(theme);
    setThemeIntroVisible(false);
  }, []);

  const dismissThemeIntro = useCallback(() => {
    // 保留目前主題，記住已看過提示。
    writeStoredLayoutTheme(getActiveLayoutTheme());
    setThemeIntroVisible(false);
  }, []);

  // 把主題同步到 <html class="theme-modern">；classic 時移除，原有樣式不變。
  useEffect(() => {
    applyLayoutThemeToDocument(layoutTheme);
  }, [layoutTheme]);

  const [currentModule, setCurrentModule] = useState(() => {
    redirectLegacyKolListProfileHash();
    const { mod, sub } = parseHash();
    const resolved = resolveRoute(mod, sub || undefined);
    // Bind the first page to a fetch generation before child effects run, so
    // the later hashchange/normalize cannot abort those GETs as "stale".
    // Include the query so this matches navigateTo() and onHashChange.
    beginPageNavigation(readAppNavigationPath() || `${resolved.module}/${resolved.subModule}`);
    return resolved.module;
  });
  const [currentSubModule, setCurrentSubModule] = useState(() => {
    const { mod, sub } = parseHash();
    return resolveRoute(mod, sub || undefined).subModule;
  });

  // Normalize hash if it points to a hidden/invalid/legacy sub-module.
  // Preserve any query string (e.g. campaign detail params).
  useEffect(() => {
    redirectLegacyKolListProfileHash();
    const { mod, sub } = parseHash();
    const resolved = resolveRoute(mod, sub || undefined);
    beginPageNavigation(readAppNavigationPath() || `${resolved.module}/${resolved.subModule}`);
    setCurrentModule(resolved.module);
    setCurrentSubModule(resolved.subModule);
    const raw = window.location.hash.replace(/^#/, '');
    const qIndex = raw.indexOf('?');
    const query = preservedHashQuery(mod, sub, qIndex >= 0 ? raw.slice(qIndex) : '');
    const path = (qIndex >= 0 ? raw.slice(0, qIndex) : raw).replace(/^\/+/, '');
    const expectedPath = `${resolved.module}/${resolved.subModule}`;
    if (path !== expectedPath) {
      window.location.replace(`#${expectedPath}${query}`);
    }
  }, []);

  // Keep hash in sync when state changes externally (e.g. browser back/forward)
  useEffect(() => {
    const onHashChange = () => {
      redirectLegacyKolListProfileHash();
      const { mod, sub } = parseHash();
      const resolved = resolveRoute(mod, sub || undefined);
      beginPageNavigation(readAppNavigationPath() || `${resolved.module}/${resolved.subModule}`);
      setCurrentModule(resolved.module);
      setCurrentSubModule(resolved.subModule);
      const raw = window.location.hash.replace(/^#/, '');
      const qIndex = raw.indexOf('?');
      const query = preservedHashQuery(mod, sub, qIndex >= 0 ? raw.slice(qIndex) : '');
      const path = (qIndex >= 0 ? raw.slice(0, qIndex) : raw).replace(/^\/+/, '');
      const expectedPath = `${resolved.module}/${resolved.subModule}`;
      if (path !== expectedPath) {
        window.location.replace(`#${expectedPath}${query}`);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => installAppNavGestureListener(), []);

  // 切換版面主題**不改網址、不換頁**：主題只影響外觀（.theme-modern 的 CSS）
  // 與少數以主題決定的頁面內容（例如經典版面沒有「總覽」工作區，由
  // ModuleRouter 在原頁改成該模組的第一個功能頁）。任何「切換後重新解析
  // 路由」的動作都會把使用者踢離當前頁，所以這裡刻意不做。

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);

  // 頁面權限矩陣：只快取「被拒絕」的路徑；表未建立或讀取失敗時全部沿用預設。
  const [deniedPagePaths, setDeniedPagePaths] = useState<Set<string>>(new Set());
  const refreshPagePermissions = useCallback(async () => {
    if (layoutTheme !== 'modern') {
      setDeniedPagePaths(new Set());
      return;
    }
    const denied = await fetchDeniedPathsForRole(
      systemUser?.role ? resolveAccessRole(systemUser.role) : null,
    );
    setDeniedPagePaths(denied);
  }, [layoutTheme, systemUser?.role]);

  useEffect(() => {
    void refreshPagePermissions();
  }, [refreshPagePermissions]);

  const canAccessPage = useCallback(
    (path: string, fallback = true) => {
      // 權限矩陣是現代主題的功能；經典主題完全沿用原本的導覽與權限。
      if (layoutTheme !== 'modern') return true;
      // Super Admin 不受矩陣限制。Admin 依矩陣，但永遠可以打開系統設定。
      if (isSuperAdmin(systemUser?.role)) return true;
      if (!path) return fallback;
      if (
        canAccessSettings(systemUser?.role) &&
        (path === 'settings' || path.startsWith('settings/'))
      ) {
        return true;
      }
      return !deniedPagePaths.has(path);
    },
    [deniedPagePaths, layoutTheme, systemUser?.role],
  );

  // Derive the user dynamically from the authenticated systemUser profile
  const user: User = useMemo(() => {
    if (!systemUser) return fallbackUser;
    
    const mappedRole: UserRole = resolveAccessRole(systemUser.role);

    return {
      id: systemUser.id || '0',
      name: systemUser.display_name || session?.user?.user_metadata?.full_name || session?.user?.email || 'User',
      email: systemUser.email || session?.user?.email || '',
      role: mappedRole,
      department: systemUser.department || undefined,
      accessibleCompanies: ['c1', 'c2', 'c3'],
    };
  }, [systemUser, session]);

  const navigateTo = useCallback((module: string, subModule?: string, query?: string) => {
    const base = buildAppHash(module, subModule);
    const params = query?.trim().replace(/^[?#]+/, '') ?? '';
    const hash = params ? `${base}?${params}` : base;
    if (applyLocationHash(hash)) return true;
    beginPageNavigation(hash);
    const resolved = resolveRoute(module, subModule);
    setCurrentModule(resolved.module);
    setCurrentSubModule(resolved.subModule);
    return false;
  }, []);

  // Hash-aware wrappers so any direct setCurrentModule/setCurrentSubModule call also updates the URL
  const setModuleWithHash = useCallback((module: string) => {
    const hash = buildAppHash(module);
    if (applyLocationHash(hash)) return;
    beginPageNavigation(hash);
    const resolved = resolveRoute(module);
    setCurrentModule(resolved.module);
    setCurrentSubModule(resolved.subModule);
  }, []);

  const setSubModuleWithHash = useCallback((subModule: string) => {
    const hash = `${currentModule}/${subModule}`;
    if (applyLocationHash(hash)) return;
    beginPageNavigation(hash);
    setCurrentSubModule(subModule);
  }, [currentModule]);

  return (
    <AppContext.Provider
      value={{
        user: user,
        currentModule,
        setCurrentModule: setModuleWithHash,
        currentSubModule,
        setCurrentSubModule: setSubModuleWithHash,
        navigateTo,
        sidebarCollapsed,
        setSidebarCollapsed,
        selectedCompanyId,
        setSelectedCompanyId,
        selectedBrandId,
        setSelectedBrandId,
        layoutTheme,
        setLayoutTheme,
        themeIntroVisible,
        dismissThemeIntro,
        canAccessPage,
        refreshPagePermissions,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
