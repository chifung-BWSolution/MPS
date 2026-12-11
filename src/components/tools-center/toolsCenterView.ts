import { useMemo } from 'react';
import { mainMenuItems, type MainMenuItem, type SubMenuItem } from '@/context/AppContext';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_TOOL_IDS_BY_CATEGORY,
  type ToolsCenterCategory,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import { getToolMeta, type ToolsCenterToolMeta } from './toolsCenterCatalogMeta';

/**
 * 目錄的單一來源：側欄與主畫面都從這裡拿到同一份可見工具。
 * 權限（adminOnly）、已下架（retired）與資料缺漏在這裡一次過濾掉，
 * 兩邊的數字才不會各算各的。
 */

export interface CatalogTool {
  id: string;
  label: string;
  meta: ToolsCenterToolMeta;
}

export interface CatalogCategory {
  category: ToolsCenterCategory;
  tools: CatalogTool[];
}

export interface CatalogSummary {
  total: number;
  newCount: number;
  aiCount: number;
  categoryCount: number;
  byId: Map<string, CatalogTool>;
}

function toolsCenterSubMenus(menus: readonly MainMenuItem[]): SubMenuItem[] {
  return menus.find((menu) => menu.id === 'tools-center')?.subMenus ?? [];
}

export function buildToolsCenterCatalog(
  menus: readonly MainMenuItem[],
  canSeeAdmin: boolean,
): CatalogCategory[] {
  const subMenuById = new Map(toolsCenterSubMenus(menus).map((item) => [item.id, item]));

  return TOOLS_CENTER_CATEGORIES.map((category) => {
    const tools = TOOLS_CENTER_TOOL_IDS_BY_CATEGORY[category.id]
      .map((toolId) => {
        const subMenu = subMenuById.get(toolId);
        if (!subMenu || subMenu.retired) return null;
        if (subMenu.adminOnly && !canSeeAdmin) return null;
        return {
          id: toolId,
          label: subMenu.label,
          meta: getToolMeta(toolId),
        } satisfies CatalogTool;
      })
      .filter((tool): tool is CatalogTool => Boolean(tool));
    return { category, tools } satisfies CatalogCategory;
  });
}

export function summarizeCatalog(catalog: readonly CatalogCategory[]): CatalogSummary {
  const byId = new Map<string, CatalogTool>();
  let newCount = 0;
  let aiCount = 0;
  for (const { tools } of catalog) {
    for (const tool of tools) {
      byId.set(tool.id, tool);
      if (tool.meta.status === 'new') newCount += 1;
      if (tool.meta.ai) aiCount += 1;
    }
  }
  return {
    total: byId.size,
    newCount,
    aiCount,
    categoryCount: catalog.filter((item) => item.tools.length > 0).length,
    byId,
  };
}

export function findCategoryView(
  catalog: readonly CatalogCategory[],
  categoryId: ToolsCenterCategoryId | undefined,
): CatalogCategory | undefined {
  if (!categoryId) return undefined;
  return catalog.find((item) => item.category.id === categoryId);
}

export function useToolsCenterCatalog(canSeeAdmin: boolean): CatalogCategory[] {
  return useMemo(() => buildToolsCenterCatalog(mainMenuItems, canSeeAdmin), [canSeeAdmin]);
}
