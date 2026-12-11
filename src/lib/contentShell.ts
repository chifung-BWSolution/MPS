/**
 * 社媒自動化營運 · 新版單一工作台路由。
 *
 * 網址不再帶 zone。舊的 `?zone=&page=` 在這裡翻譯成新頁，
 * 讓日報、書籤與畫面裡的舊按鈕都落到同一套菜單。
 */

import {
  CONTENT_MODULE,
  CONTENT_SUBMODULE,
  isContentListFocus,
  isPageInZone,
} from './contentNavigation.ts';
import type { ContentListFocus, ContentPage, ContentRoute, ContentZone } from './contentTypes.ts';

export type ContentShellPage =
  | 'today'
  | 'radar'
  | 'calendar'
  | 'library'
  | 'accounts'
  | 'groups'
  | 'studio'
  | 'review'
  | 'admin';

/**
 * 日曆頁的四個視圖（工作台改版 §三）：
 *   - `list`     清單（預設，主文卡片一條一條看）
 *   - `calendar` 週日曆（拖拉改期）
 *   - `plan`     站點排程表（週日曆容器內的子視圖，深連結仍可直達）
 *   - `logs`     發佈紀錄（「已發佈」頁籤的附屬入口）
 */
export type ContentShellView = 'list' | 'calendar' | 'plan' | 'logs';

export interface ContentShellRoute {
  page: ContentShellPage;
  id: string | null;
  focus: ContentListFocus | null;
  tab: string | null;
  view: ContentShellView | null;
  source: 'seo' | 'social' | null;
  action: 'new' | null;
  type: 'social' | 'article' | null;
  /** 舊關鍵字庫：外殼要整頁導向 SEO 雷達 */
  redirect: 'seo-radar' | null;
}

export const CONTENT_SHELL_PAGES: readonly ContentShellPage[] = [
  'today',
  'radar',
  'calendar',
  'library',
  'accounts',
  'groups',
  'studio',
  'review',
  'admin',
];

const SHELL_PAGE_SET = new Set<string>(CONTENT_SHELL_PAGES);

export function isContentShellPage(value: unknown): value is ContentShellPage {
  return typeof value === 'string' && SHELL_PAGE_SET.has(value);
}

function blank(page: ContentShellPage = 'calendar'): ContentShellRoute {
  return {
    page,
    id: null,
    focus: null,
    tab: null,
    view: null,
    source: null,
    action: null,
    type: null,
    redirect: null,
  };
}

function cleanId(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text ? text : null;
}

function readQuery(hash: string): URLSearchParams {
  const raw = String(hash || '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? raw.slice(queryIndex + 1) : '');
}

function withFocus(
  route: ContentShellRoute,
  focus: string | null | undefined,
): ContentShellRoute {
  return { ...route, focus: isContentListFocus(focus) ? focus : null };
}

/**
 * 工作台改版後只有 3 個頂部入口（計畫書 §二）：
 *   `工作台`（calendar）· `素材庫`（library，含「熱點」分頁）· `⚙️ 設定`（admin，僅主管）
 *
 * 舊的 `radar` / `accounts` / `groups` 一律翻譯成上列三頁之一，
 * 這樣日報、書籤與畫面裡的舊連結都還會落到正確位置。
 */
export function normalizeContentShellRoute(route: ContentShellRoute): ContentShellRoute {
  const withView = (view: ContentShellView | null): ContentShellRoute => ({ ...route, view });
  switch (route.page) {
    case 'today':
      return { ...route, page: 'calendar', tab: route.tab || 'review' };
    case 'radar':
      return { ...route, page: 'library', tab: route.tab || 'hotspot' };
    case 'groups':
      return { ...route, page: 'admin', tab: 'groups' };
    case 'accounts':
      return { ...route, page: 'admin', tab: route.tab === 'social' ? 'social' : 'sites' };
    case 'calendar':
      return withView(
        route.view ?? (route.tab === 'plan' ? 'plan' : route.tab === 'logs' ? 'logs' : 'list'),
      );
    default:
      return route;
  }
}

/** 舊 zone + page（以及畫面裡仍呼叫的舊 navigate）→ 新工作台 */
export function legacyCallToShell(
  zone: ContentZone,
  page: ContentPage,
  id?: string | null,
  focus?: ContentListFocus | null,
): ContentShellRoute {
  const idValue = cleanId(id);
  const focusValue = isContentListFocus(focus) ? focus : null;

  if (page === 'keywords') {
    return { ...blank('calendar'), id: idValue, redirect: 'seo-radar' };
  }

  if (zone === 'social') {
    switch (page) {
      case 'overview':
        return { ...blank('calendar'), tab: 'review' };
      case 'radar':
        // 熱點併進素材庫的第二個分頁（計畫書 §二、§5.1）
        return { ...blank('library'), tab: 'hotspot' };
      case 'queue':
        return { ...blank('calendar'), tab: 'all' };
      case 'studio':
        return { ...blank('studio'), type: 'social', id: idValue };
      case 'calendar':
        return { ...blank('calendar'), tab: 'review', view: 'calendar' };
      case 'library':
        return { ...blank('library'), tab: 'library' };
      case 'accounts':
        return idValue === 'accounts'
          ? { ...blank('admin'), tab: 'social' }
          : { ...blank('admin'), tab: 'groups' };
      case 'usage':
        return { ...blank('admin'), tab: 'usage' };
      case 'settings':
        return { ...blank('admin'), tab: 'settings' };
      default:
        return { ...blank('calendar'), tab: 'review' };
    }
  }

  switch (page) {
    case 'sites':
      return normalizeContentShellRoute({ ...blank('admin'), tab: 'sites', id: idValue, focus: focusValue });
    case 'site':
      if (!idValue) return { ...blank('admin'), tab: 'sites', action: 'new' };
      return { ...blank('admin'), tab: 'sites', id: idValue };
    case 'plan':
      return { ...blank('calendar'), tab: 'publish', view: 'plan', id: idValue, focus: focusValue };
    case 'articles': {
      const tab = focusValue === 'pending' ? 'review' : focusValue === 'failed' ? 'issues' : 'all';
      return { ...blank('calendar'), tab, source: 'seo', id: idValue, focus: focusValue };
    }
    case 'studio':
      return { ...blank('studio'), type: 'article', id: idValue };
    case 'publish':
      return { ...blank('calendar'), tab: 'published', view: 'logs' };
    case 'digest':
      return { ...blank('admin'), tab: 'digest' };
    case 'usage':
      return { ...blank('admin'), tab: 'usage' };
    case 'settings':
      return { ...blank('admin'), tab: 'settings' };
    default:
      return { ...blank('calendar'), tab: 'review' };
  }
}

function legacyPageForZone(zone: ContentZone, pageParam: string | null): ContentPage {
  if (isPageInZone(zone, pageParam)) return pageParam;
  return zone === 'social' ? 'overview' : 'sites';
}

/** 沒有 zone、但也不是新菜單時，仍認得舊頁名（例如 ?page=plan） */
function inferLegacy(pageParam: string | null): { zone: ContentZone; page: ContentPage } | null {
  if (!pageParam || isContentShellPage(pageParam)) return null;
  if (pageParam === 'keywords') return { zone: 'seo', page: 'keywords' };
  if (isPageInZone('seo', pageParam)) return { zone: 'seo', page: pageParam };
  if (isPageInZone('social', pageParam)) return { zone: 'social', page: pageParam };
  return null;
}

export function parseContentShell(hash: string): ContentShellRoute {
  const params = readQuery(hash);
  const zoneParam = params.get('zone');
  const pageParam = params.get('page');
  const id = cleanId(params.get('id'));
  const focus = params.get('focus');

  if (zoneParam === 'social' || zoneParam === 'seo') {
    const page = legacyPageForZone(zoneParam, pageParam);
    return legacyCallToShell(zoneParam, page, id, isContentListFocus(focus) ? focus : null);
  }

  const inferred = inferLegacy(pageParam);
  if (inferred) {
    return legacyCallToShell(inferred.zone, inferred.page, id, isContentListFocus(focus) ? focus : null);
  }

  if (pageParam === 'keywords') {
    return { ...blank('calendar'), id, redirect: 'seo-radar' };
  }

  const requested: ContentShellPage = isContentShellPage(pageParam) ? pageParam : 'calendar';
  const viewParam = params.get('view');
  const sourceParam = params.get('source');
  const actionParam = params.get('action');
  const typeParam = params.get('type');
  const view: ContentShellView | null =
    viewParam === 'list' || viewParam === 'calendar' || viewParam === 'plan' || viewParam === 'logs'
      ? viewParam
      : null;
  return withFocus(
    normalizeContentShellRoute({
      ...blank(requested),
      id,
      tab: cleanId(params.get('tab')) ?? null,
      view,
      source: sourceParam === 'seo' || sourceParam === 'social' ? sourceParam : null,
      action: actionParam === 'new' ? 'new' : null,
      type: typeParam === 'article' || typeParam === 'social' ? typeParam : null,
    }),
    focus,
  );
}

export function buildContentShellHash(route: ContentShellRoute): string {
  const params = new URLSearchParams();
  params.set('page', route.page);
  if (route.tab) params.set('tab', route.tab);
  if (route.view) params.set('view', route.view);
  if (route.source) params.set('source', route.source);
  if (route.action) params.set('action', route.action);
  if (route.type) params.set('type', route.type);
  if (route.id) params.set('id', route.id);
  if (route.focus) params.set('focus', route.focus);
  return `#${CONTENT_MODULE}/${CONTENT_SUBMODULE}?${params.toString()}`;
}

/** 既有頁面仍讀 zone/page；由新路由還原成它們認得的形狀 */
export function shellToLegacy(route: ContentShellRoute): ContentRoute {
  const focus = route.focus;
  switch (route.page) {
    case 'radar':
      return { zone: 'social', page: 'radar', id: route.id, focus };
    case 'library':
      return { zone: 'social', page: 'library', id: null, focus: null };
    case 'calendar':
      if (route.view === 'plan') return { zone: 'seo', page: 'plan', id: route.id, focus };
      if (route.view === 'logs') return { zone: 'seo', page: 'publish', id: route.id, focus };
      return { zone: 'social', page: 'calendar', id: null, focus: null };
    case 'accounts':
      if (route.action === 'new') return { zone: 'seo', page: 'site', id: null, focus: null };
      if (route.tab === 'social') return { zone: 'social', page: 'accounts', id: 'accounts', focus: null };
      if (route.id) return { zone: 'seo', page: 'site', id: route.id, focus: null };
      return { zone: 'seo', page: 'sites', id: null, focus };
    case 'groups':
      return { zone: 'social', page: 'accounts', id: null, focus: null };
    case 'studio':
      if (route.type === 'article') return { zone: 'seo', page: 'studio', id: route.id, focus: null };
      return { zone: 'social', page: 'studio', id: route.id, focus: null };
    case 'review':
      // 統一審核工作室由 ContentAutomationCenter 直接以 shell 路由渲染；
      // 舊頁面若仍讀 legacy route，一律安全回今日待辦，不猜測 article/post id。
      return { zone: 'social', page: 'overview', id: null, focus: null };
    case 'admin':
      if (route.tab === 'usage') return { zone: 'seo', page: 'usage', id: null, focus: null };
      if (route.tab === 'digest') return { zone: 'seo', page: 'digest', id: null, focus: null };
      if (route.tab === 'social') return { zone: 'social', page: 'accounts', id: 'accounts', focus: null };
      if (route.tab === 'groups') return { zone: 'social', page: 'accounts', id: null, focus: null };
      if (route.action === 'new') return { zone: 'seo', page: 'site', id: null, focus: null };
      if (route.id) return { zone: 'seo', page: 'site', id: route.id, focus: null };
      return { zone: 'seo', page: 'sites', id: null, focus: null };
    default:
      if (route.source === 'seo') {
        return { zone: 'seo', page: 'articles', id: route.id, focus };
      }
      return { zone: 'social', page: 'overview', id: null, focus };
  }
}
