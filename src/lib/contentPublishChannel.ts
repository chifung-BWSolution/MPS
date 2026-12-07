/**
 * 社媒自動化營運 · 發佈渠道純函式
 *
 * 同時被 React、Deno Edge Function 與 Node 自測載入，不得 import 瀏覽器／Node API。
 *
 * 用途：
 *   - 判斷一個站點是「到點自動發佈」「到點建草稿」還是「手動發佈」
 *   - 組出手動發佈要開啟的平台後台網址
 *   - 在文章尚未發佈前，預估公開網址（Beauty100 的 /topics/{handle} 不能只靠 canonical）
 */

import {
  beauty100ArticleUrl,
  beauty100CategoryForSection,
  normalizeSiteOrigin,
} from './contentBeauty100.ts';
import type { ContentAdapterName, ContentPublishMode } from './contentTypes.ts';

export type PublishChannelMode = 'auto' | 'draft' | 'manual';

export interface PublishChannel {
  mode: PublishChannelMode;
  label: string;
  adapter_label: string;
  /** 到點會真的呼叫站點 API（direct） */
  auto_publish: boolean;
  /** 到點只建立草稿 */
  draft_publish: boolean;
}

const ADAPTER_LABEL: Readonly<Record<string, string>> = {
  beauty100: 'Beauty100',
  shopify: 'Shopify',
  wordpress: 'WordPress',
  webflow: 'Webflow',
  next_custom: '自訂站',
  manual: '手動',
};

const DIRECT_SUPPORT = new Set(['beauty100', 'shopify', 'wordpress', 'webflow', 'next_custom']);
const DRAFT_SUPPORT = new Set(['shopify', 'wordpress', 'webflow', 'next_custom']);

export function adapterLabel(adapter: string | null | undefined): string {
  const key = String(adapter || 'manual');
  return ADAPTER_LABEL[key] || key;
}

export function resolvePublishChannel(input: {
  adapter: string | null | undefined;
  publish_mode: string | null | undefined;
  platform?: string | null;
}): PublishChannel {
  const adapter = String(input.adapter || 'manual');
  const mode = String(input.publish_mode || 'manual') as ContentPublishMode;
  const platform = String(input.platform || '').trim().toLowerCase();
  const label = adapterLabel(adapter);

  if (mode === 'direct' && DIRECT_SUPPORT.has(adapter)) {
    return {
      mode: 'auto',
      label: `${label} 自動發佈`,
      adapter_label: label,
      auto_publish: true,
      draft_publish: false,
    };
  }
  if (mode === 'draft' && DRAFT_SUPPORT.has(adapter)) {
    return {
      mode: 'draft',
      label: `${label} 建草稿`,
      adapter_label: label,
      auto_publish: false,
      draft_publish: true,
    };
  }
  return {
    mode: 'manual',
    label: platform === 'framer' ? 'Framer 手動發佈' : `${label} 手動發佈`,
    adapter_label: label,
    auto_publish: false,
    draft_publish: false,
  };
}

/**
 * 手動發佈要開啟的後台網址。
 * 優先使用站點設定的 manual_publish_url；否則按 adapter／平台推斷。
 */
export function resolveManualPublishUrl(input: {
  adapter: string | null | undefined;
  platform?: string | null;
  domain?: string | null;
  manual_publish_url?: string | null;
}): string | null {
  const override = String(input.manual_publish_url || '').trim();
  if (/^https?:\/\//i.test(override)) return override;
  const origin = normalizeSiteOrigin(input.domain);
  if (!origin) return null;
  const adapter = String(input.adapter || 'manual');
  const platform = String(input.platform || '').trim().toLowerCase();

  if (adapter === 'wordpress' || platform.includes('wordpress')) return `${origin}/wp-admin`;
  if (adapter === 'shopify' || platform.includes('shopify')) return `${origin}/admin`;
  if (adapter === 'webflow' || platform.includes('webflow')) return 'https://webflow.com/dashboard';
  if (platform === 'framer') return 'https://framer.com/projects';
  return origin;
}

/**
 * 預估文章公開網址（尚未發佈時也能先把連結寫進社媒文案）。
 * Beauty100 必須用 /topics/{handle} 規則，不能直接拿 canonical（canonical 可能是錯的）。
 */
export function plannedArticleUrl(input: {
  adapter: string | null | undefined;
  publish_mode?: string | null;
  domain?: string | null;
  article: { slug?: string | null; live_url?: string | null; canonical?: string | null };
  section?: { external_id?: string | null } | null;
}): string | null {
  const live = String(input.article.live_url || '').trim();
  if (/^https?:\/\//i.test(live)) return live;

  const adapter = String(input.adapter || 'manual');
  if (adapter === 'beauty100') {
    return beauty100ArticleUrl(
      input.domain,
      beauty100CategoryForSection(input.section ?? null),
      String(input.article.slug || '').trim(),
    );
  }

  const canonical = String(input.article.canonical || '').trim();
  if (/^https?:\/\//i.test(canonical)) return canonical;
  return null;
}
