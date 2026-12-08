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

export interface ContentShellRoute {
  page: ContentShellPage;
  id: string | null;
  focus: ContentListFocus | null;
  tab: string | null;
  view: 'list' | 'board' | null;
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
    return { ...blank('today'), id: idValue, redirect: 'seo-radar' };
  }

  if (zone === 'social') {
    switch (page) {
      case 'overview':
        return { ...blank('calendar'), tab: 'review' };
      case 'radar':
        return blank('radar');
      case 'queue':
        return { ...blank('calendar'), tab: 'all', view: 'board' };
      case 'studio':
        return { ...blank('studio'), type: 'social', id: idValue };
      case 'calendar':
        return { ...blank('calendar'), tab: 'week' };
      case 'library':
        return blank('library');
      case 'accounts':
        if (idValue === 'accounts') return { ...blank('accounts'), tab: 'social' };
        return blank('groups');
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
      return { ...blank('accounts'), tab: 'sites', id: idValue, focus: focusValue };
    case 'site':
      if (!idValue) return { ...blank('accounts'), tab: 'sites', action: 'new' };
      return { ...blank('accounts'), tab: 'sites', id: idValue };
    case 'plan':
      return { ...blank('calendar'), tab: 'plan', id: idValue, focus: focusValue };
    case 'articles': {
      const tab = focusValue === 'pending' ? 'review' : focusValue === 'failed' ? 'issues' : 'all';
      return { ...blank('calendar'), tab, source: 'seo', id: idValue, focus: focusValue };
    }
    case 'studio':
      return { ...blank('studio'), type: 'article', id: idValue };
    case 'publish':
      return { ...blank('calendar'), tab: 'publish' };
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
  const page: ContentShellPage = requested === 'today' ? 'calendar' : requested;
  const viewParam = params.get('view');
  const sourceParam = params.get('source');
  const actionParam = params.get('action');
  const typeParam = params.get('type');
  return withFocus(
    {
      ...blank(page),
      id,
      tab: requested === 'today'
        ? (cleanId(params.get('tab')) && ['publish', 'issues', 'all', 'topics'].includes(String(params.get('tab')))
          ? cleanId(params.get('tab'))
          : 'review')
        : (cleanId(params.get('tab')) ?? (page === 'calendar' ? 'review' : null)),
      view: viewParam === 'board' || viewParam === 'list' ? viewParam : null,
      source: sourceParam === 'seo' || sourceParam === 'social' ? sourceParam : null,
      action: actionParam === 'new' ? 'new' : null,
      type: typeParam === 'article' || typeParam === 'social' ? typeParam : null,
    },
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
      if (route.tab === 'plan') return { zone: 'seo', page: 'plan', id: route.id, focus };
      if (route.tab === 'logs') return { zone: 'seo', page: 'publish', id: route.id, focus };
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
      return { zone: 'seo', page: 'settings', id: null, focus: null };
    default:
      if (route.view === 'board') return { zone: 'social', page: 'queue', id: null, focus: null };
      if (route.source === 'seo') {
        return { zone: 'seo', page: 'articles', id: route.id, focus };
      }
      return { zone: 'social', page: 'overview', id: null, focus };
  }
}
