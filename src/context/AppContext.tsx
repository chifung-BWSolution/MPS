import React, { createContext, useContext, useState, useMemo, ReactNode, useCallback, useEffect } from 'react';
import { User, UserRole } from '@/types/app';
import { useAuth } from '@/context/AuthContext';
import { isQuotationSectionModule } from '@/lib/quotationSectionScope';
import { TOOLS_CENTER_CATEGORIES } from '@/lib/toolsCenterCatalog';
import { beginPageNavigation } from '@/lib/supabaseFetch';
import { applyLocationHash, buildSameOriginHref, installAppNavGestureListener } from '@/lib/appNavigation';

export interface SubMenuItem {
  id: string;
  label: string;
  /** Optional sidebar section heading (Traditional Chinese) */
  section?: string;
  /** Keep the route, but omit the item from the sidebar. */
  hidden?: boolean;
  /** 下架：側欄不顯示，舊網址改回這個模組的預設頁。 */
  retired?: boolean;
  /** Opens another module instead of a page in the current one. */
  linkTo?: { module: string; subModule: string };
  /** Same visibility as 系統設定: 管理層 or above. */
  adminOnly?: boolean;
  /** Small pill after the label, e.g. Demo. */
  badge?: string;
  /** Muted note under the label, e.g. （非公開）. */
  caption?: string;
  /** Super Admin only. Check users.role_tag, not the collapsed systemUser.role. */
  superAdminOnly?: boolean;
}

export function resolveSubModule(module: string, sub?: string): string {
  const menuItem = mainMenuItems.find(m => m.id === module);
  const defaultSub = menuItem?.defaultSub || menuItem?.subMenus[0]?.id || 'overview';
  if (!sub) return isQuotationSectionModule(module) ? 'pitching' : defaultSub;
  // Legacy alias: 影片管理 → 影片統籌
  if (module === 'video' && sub === 'management') return 'coordination';
  // Legacy alias: Google / Facebook Ads 同步 → 廣告數據同步
  if (module === 'marketing' && (sub === 'google-ads-sync' || sub === 'facebook-ads-sync')) {
    return 'ads-data-sync';
  }
  // Legacy alias: 網頁供應商 → 供應商管理
  if (module === 'supplier' && sub === 'web-suppliers') return 'suppliers';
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
  // Legacy: 平面設計 was under 行銷管理 (#marketing/graphic-design)
  if (module === 'marketing' && sub === 'graphic-design') {
    return { module: 'graphic-design', subModule: resolveSubModule('graphic-design') };
  }
  // Removed: 規劃中心 was a mock-only module
  if (module === 'planning-center') {
    return { module: 'dashboard', subModule: resolveSubModule('dashboard') };
  }
  // Removed: 通知設定 was a local-state demo page
  if (module === 'settings' && sub === 'notifications') {
    return { module: 'settings', subModule: resolveSubModule('settings') };
  }
  // Removed: V1 藝人表格 preview. Live form is 藝人管理 → 新增藝人.
  if (module === 'settings' && sub === 'talent-form') {
    return { module: 'talent', subModule: 'invite' };
  }
  if (module === 'settings' && (sub === 'fcc-asana-mail' || sub === 'bw-asana-mail')) {
    return { module: 'website', subModule: 'asana-inquiries' };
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
  /** Render `section` values as collapsible first-level menus in the sidebar. */
  collapsibleSections?: boolean;
  /** Submenu used when navigating to the module without a submodule. */
  defaultSub?: string;
  /** 下架：頂部導覽不顯示，舊網址改回工作首頁。 */
  retired?: boolean;
}

const quotationSectionSubMenus: SubMenuItem[] = [
  { id: 'asana-pending', label: 'Asana 待匯入' },
  { id: 'pitching', label: 'Pitching' },
  { id: 'projects', label: 'Project' },
  { id: 'list', label: '報價單列表' },
  { id: 'clients', label: '客戶列表' },
  { id: 'important-dates', label: '重要日子' },
  {
    id: 'project-ar',
    label: '項目AR收款',
    linkTo: { module: 'finance', subModule: 'receivables' },
  },
  { id: 'bv-allocation', label: 'BV 分配' },
  { id: 'doc-types', label: '文件類型', section: '設置' },
  { id: 'project-types', label: '項目類型', section: '設置' },
];

export const mainMenuItems: MainMenuItem[] = [
  {
    id: 'dashboard',
    label: '工作首頁',
    subMenus: [
      { id: 'overview', label: '儀表板' },
      { id: 'my-projects', label: '我的項目' },
    ],
  },
  {
    id: 'day-report',
    label: '工作匯報',
    subMenus: [
      { id: 'submit', label: '提交匯報', section: '每日必做' },
      { id: 'today-team', label: '今日團隊', section: '每日必做' },
      { id: 'team-view', label: '匯報統計', section: '管理分析' },
      { id: 'analytics', label: '項目分析', section: '管理分析' },
      { id: 'work-report', label: '工作報表', section: '管理分析' },
      { id: 'personal-work-log', label: '個人工作記錄', section: '管理分析' },
      { id: 'work-categories', label: '工作類型', section: '設置' },
    ],
  },
  {
    id: 'quotation',
    label: '市場項目',
    subMenus: quotationSectionSubMenus,
  },
  {
    id: 'system-dev',
    label: '開發項目',
    subMenus: quotationSectionSubMenus,
  },
  {
    id: 'project',
    label: '專案策劃',
    retired: true,
    subMenus: [
      { id: 'overview', label: '項目總覽' },
      { id: 'focus', label: '近期焦點' },
      { id: 'internal', label: '內部焦點項目' },
      { id: 'client', label: '客戶項目列表' },
      { id: 'progress', label: '項目進度' },
    ],
  },
  {
    id: 'website',
    label: '網站系統',
    subMenus: [
      { id: 'list', label: '網站列表' },
      { id: 'traffic', label: '網站流量' },
      { id: 'gsc', label: 'Search Console' },
      { id: 'analytics-connections', label: '分析工具連接' },
      { id: 'form-settings', label: '表格設定' },
      { id: 'asana-inquiries', label: 'Asana 查詢', superAdminOnly: true },
      { id: 'inquiry-stats', label: '查詢統計', superAdminOnly: true },
    ],
  },
  {
    id: 'marketing',
    label: '行銷管理',
    subMenus: [
      { id: 'google-ads', label: 'Google Ads', section: '廣告' },
      { id: 'facebook-ads', label: 'Facebook Ads', section: '廣告' },
      { id: 'ads-cost-trend', label: '廣告成本趨勢', section: '廣告' },
      { id: 'ads-click-trend', label: '廣告點擊趨勢', section: '廣告' },
      { id: 'ads-comparison', label: '廣告比較圖表', section: '廣告' },
      { id: 'ads-change-history', label: '廣告變更記錄', section: '廣告' },
      { id: 'backlink', label: '反向連結 Backlinks', section: '內容' },
      { id: 'ads-data-sync', label: '廣告數據同步', section: '設定' },
      { id: 'ads-tags', label: '廣告標籤', section: '設定' },
      { id: 'ads-email-alert', label: '電郵預警通知', section: '設定' },
    ],
  },
  {
    id: 'video',
    label: '影片製作',
    subMenus: [
      { id: 'coordination', label: '影片統籌', section: '管理模組' },
      { id: 'schedule', label: '拍攝排期', section: '製作流程' },
      { id: 'production', label: '影片製作', section: '製作流程' },
      { id: 'review', label: '影片審核', section: '製作流程' },
      { id: 'publish', label: '影片發佈', section: '製作流程' },
      { id: 'bwa-projects', label: 'BWA 項目', section: '製作流程', hidden: true },
      {
        id: 'link-script-storyboard',
        label: '腳本分鏡生成',
        section: 'AI 創作工具',
        linkTo: { module: 'tools-center', subModule: 'script-storyboard' },
      },
      {
        id: 'link-ai-video-prompt',
        label: '分鏡提示詞生成',
        section: 'AI 創作工具',
        linkTo: { module: 'tools-center', subModule: 'ai-video-prompt' },
      },
      {
        id: 'link-cantonese-vo-prompt',
        label: '聲演提示詞生成',
        section: 'AI 創作工具',
        linkTo: { module: 'tools-center', subModule: 'cantonese-vo-prompt' },
      },
      { id: 'channels', label: '頻道設定', section: '設定' },
      { id: 'accounts', label: '平台帳號', section: '設定' },
      { id: 'login-methods', label: '登入方式', section: '設定' },
    ],
  },
  {
    id: 'graphic-design',
    label: '平面設計',
    subMenus: [
      { id: 'list', label: '平面設計' },
    ],
  },
  {
    id: 'talent',
    label: '藝人管理',
    subMenus: [
      { id: 'list', label: '藝人列表', section: '藝人' },
      { id: 'invite', label: '新增藝人', section: '藝人' },
      { id: 'interviews', label: '面試安排', section: '藝人' },
      { id: 'kol-list', label: '全部KOL', section: 'KOL' },
      { id: 'kol-food', label: '美食KOL', section: 'KOL' },
      { id: 'kol-beauty', label: '美容KOL', section: 'KOL' },
      { id: 'kol-cooperated', label: '已合作KOL', section: 'KOL' },
      { id: 'kol-apply', label: 'KOL申請列表', section: 'KOL' },
      { id: 'kol-new-beauty', label: '新美容KOL', section: 'KOL' },
    ],
  },
  {
    id: 'supplier',
    label: '供應管理',
    subMenus: [
      { id: 'suppliers', label: '供應商管理' },
      { id: 'supplier-types', label: '供應商類型', section: '設置' },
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
      ...TOOLS_CENTER_CATEGORIES.map(({ id, label }) => ({ id, label })),
      { id: 'readdy-framer', label: 'Readdy → Framer 轉換', section: '網站營運', hidden: true },
      { id: 'alt-pilot', label: 'ALT 助手', section: '網站營運', hidden: true },
      {
        id: 'social-automation',
        label: '社媒自動化營運',
        section: '市場營銷',
        badge: 'Demo',
        caption: '（非公開）',
        adminOnly: true,
        hidden: true,
      },
      { id: 'hotspot-radar', label: '熱點雷達', section: '市場營銷', retired: true, hidden: true },
      { id: 'crosspost', label: 'AI跨平台一稿多發', section: '市場營銷', hidden: true },
      { id: 'tone-rewrite', label: 'AI文案工坊', section: '市場營銷', hidden: true },
      { id: 'templates', label: '模板庫', section: '市場營銷', retired: true, hidden: true },
      { id: 'quote-event', label: '活動項目清單生成', section: '活動策劃', hidden: true },
      { id: 'quote-web', label: '開發項目清單生成', section: '活動策劃', hidden: true },
      { id: 'ai-caption', label: 'AI 圖片說明生成', section: '媒體設計', retired: true, hidden: true },
      { id: 'prompt-library', label: 'Prompt 資料庫', section: '媒體設計', retired: true, hidden: true },
      { id: 'script-storyboard', label: '腳本分鏡生成', section: '影片製作', hidden: true },
      { id: 'ai-video-prompt', label: '分鏡提示詞生成', section: '影片製作', hidden: true },
      { id: 'cantonese-vo-prompt', label: '聲演提示詞生成', section: '影片製作', hidden: true },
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
    subMenus: [
      { id: 'bv-allocation', label: 'BV 分配' },
      { id: 'due-soon', label: '即將到期支出' },
      { id: 'receivables', label: '應收未收' },
      { id: 'payables', label: '應付未付' },
      { id: 'bad-debts', label: '壞帳列表' },
      { id: 'recurring', label: '自動續訂管理' },
      { id: 'annual-fees', label: '年度收費' },
    ],
  },
  {
    id: 'settings',
    label: '系統設定',
    subMenus: [
      { id: 'profile', label: '個人設定' },
      { id: 'staff-directory', label: '員工列表' },
      { id: 'companies', label: '公司管理' },
      { id: 'brands', label: '品牌管理' },
      { id: 'roles', label: '角色權限' },
      { id: 'options', label: '選項設定' },
      { id: 'credit-cards', label: '信用卡管理' },
      { id: 'quotation-settings', label: '客戶報價設定' },
      { id: 'terms-conditions', label: '條款及細則管理' },
      { id: 'users', label: '用戶管理' },
      { id: 'email-connection', label: '電郵連接' },
      { id: 'system-notifications', label: '系統通知' },
      { id: 'login-logs', label: '登入紀錄' },
      { id: 'system-feedback', label: '意見反饋' },
      { id: 'ai-usage', label: 'AI 用量統計', adminOnly: true },
      { id: 'prd', label: 'PRD功能描述', adminOnly: true },
      { id: 'daily-command-logs', label: '每日指令記錄', adminOnly: true },
      { id: 'development-cost', label: '開發成本', adminOnly: true },
    ],
  },
];

interface AppContextType {
  user: User;
  currentModule: string;
  setCurrentModule: (module: string) => void;
  currentSubModule: string;
  setCurrentSubModule: (subModule: string) => void;
  navigateTo: (module: string, subModule?: string) => boolean;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  selectedCompanyId: string | null;
  setSelectedCompanyId: (id: string | null) => void;
  selectedBrandId: string | null;
  setSelectedBrandId: (id: string | null) => void;
}

const fallbackUser: User = {
  id: '0',
  name: 'User',
  email: '',
  role: 'management',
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

  const [currentModule, setCurrentModule] = useState(() => {
    const { mod, sub } = parseHash();
    const resolved = resolveRoute(mod, sub || undefined);
    // Bind the first page to a fetch generation before child effects run, so
    // the later hashchange/normalize cannot abort those GETs as "stale".
    beginPageNavigation(`${resolved.module}/${resolved.subModule}`);
    return resolved.module;
  });
  const [currentSubModule, setCurrentSubModule] = useState(() => {
    const { mod, sub } = parseHash();
    return resolveRoute(mod, sub || undefined).subModule;
  });

  // Normalize hash if it points to a hidden/invalid/legacy sub-module.
  // Preserve any query string (e.g. campaign detail params).
  useEffect(() => {
    const { mod, sub } = parseHash();
    const resolved = resolveRoute(mod, sub || undefined);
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
      const { mod, sub } = parseHash();
      const resolved = resolveRoute(mod, sub || undefined);
      beginPageNavigation(`${resolved.module}/${resolved.subModule}`);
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

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null);

  // Derive the user dynamically from the authenticated systemUser profile
  const user: User = useMemo(() => {
    if (!systemUser) return fallbackUser;
    
    // Ensure role is a valid UserRole, default to 'management' if not mappable
    const validRoles: UserRole[] = ['management', 'project_manager', 'designer', 'accountant', 'copywriter', 'video_editor', 'marketing', 'staff', 'chief_editor'];
    const mappedRole: UserRole = validRoles.includes(systemUser.role as UserRole)
      ? (systemUser.role as UserRole)
      : 'management';

    return {
      id: systemUser.id || '0',
      name: systemUser.display_name || session?.user?.user_metadata?.full_name || session?.user?.email || 'User',
      email: systemUser.email || session?.user?.email || '',
      role: mappedRole,
      department: systemUser.department || undefined,
      accessibleCompanies: ['c1', 'c2', 'c3'],
    };
  }, [systemUser, session]);

  const navigateTo = useCallback((module: string, subModule?: string) => {
    const hash = buildAppHash(module, subModule);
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
