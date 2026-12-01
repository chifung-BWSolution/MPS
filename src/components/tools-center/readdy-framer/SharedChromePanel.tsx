import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import type {
  ReaddyFooterConfig,
  ReaddyNavbarConfig,
  ReaddyProjectAnalysis,
  ReaddySharedChrome,
} from '@/types/readdyFramer';

interface SharedChromePanelProps {
  analysis: ReaddyProjectAnalysis | null;
  activeLocale?: string;
  sharedChrome: ReaddySharedChrome | undefined;
  syncing: boolean;
  canSync: boolean;
  onChangeSharedChrome: (next: ReaddySharedChrome) => void;
  onSyncSharedChrome: () => void;
}

function defaultNavbarConfig(locale: string, analysis: ReaddyProjectAnalysis | null): ReaddyNavbarConfig {
  return {
    kind: 'navbar',
    locale,
    brandName: analysis?.projectName || 'Brand',
    brandHref: '/',
    items: [],
    showTopBar: true,
    showDropdowns: true,
    showMobileMenu: true,
    showCta: true,
    showLangSwitcher: false,
    layoutStyle: 'split',
    positionMode: 'fixed',
    mobileBreakpoint: 1024,
    height: 76,
    maxWidth: 1280,
    paddingX: 24,
    navGap: 24,
    backdropBlur: 12,
    bgColor: analysis?.cssTokens.backgroundHex || '#FFFFFF',
    scrolledBgColor: analysis?.cssTokens.surfaceHex || '#FFFFFF',
    textColor: analysis?.cssTokens.textHex || '#1F1B18',
    accentColor: analysis?.cssTokens.primaryHex || '#B37900',
    dropdownBg: '#161616',
    dropdownTextColor: '#FFFFFF',
    drawerBg: '#FDF9F6',
    drawerTextColor: '#2D2725',
    customCss: '',
  };
}

function defaultFooterConfig(locale: string, analysis: ReaddyProjectAnalysis | null): ReaddyFooterConfig {
  return {
    kind: 'footer',
    locale,
    brandName: analysis?.projectName || 'Brand',
    brandHref: '/',
    columns: [],
    showBrand: true,
    showContact: true,
    showColumns: true,
    showCta: true,
    showBottomBar: true,
    bgColor: '#101620',
    textColor: '#F8F4EE',
    mutedTextColor: 'rgba(248, 244, 238, 0.72)',
    accentColor: analysis?.cssTokens.primaryHex || '#B37900',
    borderColor: 'rgba(255, 255, 255, 0.12)',
    maxWidth: 1280,
    paddingY: 56,
    paddingX: 24,
    customCss: '',
  };
}

const NAVBAR_CSS_CHIPS = [
  '.readdy-navbar',
  '.readdy-navbar-topbar',
  '.readdy-navbar[data-scrolled="true"]',
  '.readdy-navbar-link',
  '.readdy-navbar-dropdown-panel',
  '.readdy-navbar-drawer',
  '--rn-bg',
  '--rn-accent',
];

const FOOTER_CSS_CHIPS = [
  '.readdy-footer',
  '.readdy-footer-link',
  '.readdy-footer-columns',
  '.readdy-footer-bottom',
  '--rf-bg',
  '--rf-accent',
];

export function SharedChromePanel({
  analysis,
  activeLocale,
  sharedChrome,
  syncing,
  canSync,
  onChangeSharedChrome,
  onSyncSharedChrome,
}: SharedChromePanelProps) {
  const locales = useMemo(() => {
    const set = new Set<string>();
    Object.keys(analysis?.localeCounts || {}).forEach((loc) => {
      if (loc.trim()) set.add(loc.trim().toLowerCase());
    });
    Object.keys(sharedChrome?.navbar || {}).forEach((loc) => set.add(loc));
    Object.keys(sharedChrome?.footer || {}).forEach((loc) => set.add(loc));
    if (activeLocale?.trim()) set.add(activeLocale.trim().toLowerCase());
    if (set.size === 0) set.add('default');
    return Array.from(set);
  }, [analysis?.localeCounts, sharedChrome, activeLocale]);

  const [selectedLocale, setSelectedLocale] = useState<string>(() => {
    const preferred = activeLocale?.trim().toLowerCase();
    return preferred && locales.includes(preferred) ? preferred : locales[0];
  });

  useEffect(() => {
    if (!locales.includes(selectedLocale)) {
      setSelectedLocale(locales[0]);
    }
  }, [locales, selectedLocale]);

  const navConfig: ReaddyNavbarConfig = useMemo(() => {
    const existing = sharedChrome?.navbar?.[selectedLocale];
    return existing ? { ...defaultNavbarConfig(selectedLocale, analysis), ...existing } : defaultNavbarConfig(selectedLocale, analysis);
  }, [sharedChrome?.navbar, selectedLocale, analysis]);

  const footerConfig: ReaddyFooterConfig = useMemo(() => {
    const existing = sharedChrome?.footer?.[selectedLocale];
    return existing ? { ...defaultFooterConfig(selectedLocale, analysis), ...existing } : defaultFooterConfig(selectedLocale, analysis);
  }, [sharedChrome?.footer, selectedLocale, analysis]);

  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemsDraft, setItemsDraft] = useState(() => JSON.stringify(navConfig.items || [], null, 2));
  const [itemsError, setItemsError] = useState<string | null>(null);

  useEffect(() => {
    setItemsDraft(JSON.stringify(navConfig.items || [], null, 2));
    setItemsError(null);
  }, [selectedLocale, navConfig.items]);

  const updateNavbar = (patch: Partial<ReaddyNavbarConfig>) => {
    onChangeSharedChrome({
      ...sharedChrome,
      navbar: {
        ...(sharedChrome?.navbar || {}),
        [selectedLocale]: { ...navConfig, ...patch, kind: 'navbar', locale: selectedLocale },
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const updateFooter = (patch: Partial<ReaddyFooterConfig>) => {
    onChangeSharedChrome({
      ...sharedChrome,
      footer: {
        ...(sharedChrome?.footer || {}),
        [selectedLocale]: { ...footerConfig, ...patch, kind: 'footer', locale: selectedLocale },
      },
      updatedAt: new Date().toISOString(),
    });
  };

  const handleItemsDraftBlur = () => {
    try {
      const parsed = JSON.parse(itemsDraft);
      if (!Array.isArray(parsed)) {
        setItemsError('導覽項目必須是 JSON 陣列');
        return;
      }
      setItemsError(null);
      updateNavbar({ items: parsed });
    } catch {
      setItemsError('JSON 格式無效，未套用修改');
    }
  };

  const hasChromeData = Boolean(
    (sharedChrome?.navbar && Object.keys(sharedChrome.navbar).length > 0) ||
    (sharedChrome?.footer && Object.keys(sharedChrome.footer).length > 0),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-teal-200/80 bg-teal-50/60 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-teal-900">
        網站的 <strong>Navbar（含下拉選單與手機抽屜）</strong> 與 <strong>Footer</strong> 已抽離為共用 Framer Code Component（<code className="font-mono">ReaddyNavbar.tsx</code> / <code className="font-mono">ReaddyFooter.tsx</code>）。調整開關或 CSS 後按下方同步，無需重跑任何頁面即可全站生效。
      </div>

      {/* Locale selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-slate-500 mr-1">語系設定：</span>
        {locales.map((loc) => {
          const active = loc === selectedLocale;
          const hasSaved = Boolean(sharedChrome?.navbar?.[loc] || sharedChrome?.footer?.[loc]);
          return (
            <button
              key={loc}
              type="button"
              onClick={() => setSelectedLocale(loc)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold uppercase transition-colors',
                active
                  ? 'border-[#0BB59B] bg-teal-50 text-[#08967F]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              <span>{loc}</span>
              {hasSaved && <span className="h-1.5 w-1.5 rounded-full bg-[#0BB59B]" />}
            </button>
          );
        })}
      </div>

      {/* Navbar Configuration */}
      <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <div className="text-[12.5px] font-bold text-[#101B2D]">Navbar 設定（整合 Dropdown + Mobile Menu）</div>
              {navConfig.desktopTree && (
                <span className="rounded bg-teal-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-[#08967F]">
                  已擷取原站版型
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400">
              {sharedChrome?.navbar?.[selectedLocale]
                ? `已提取 ${navConfig.items?.length || 0} 個導覽項目`
                : '尚未擷取到此語系 Navbar，解析任一頁會自動帶入，也可直接配置'}
            </div>
          </div>
          {navConfig.desktopTree && (
            <button
              type="button"
              onClick={() => updateNavbar({ desktopTree: undefined, tabletTree: undefined, mobileTree: undefined })}
              className="shrink-0 rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-medium text-slate-600 hover:border-slate-300 hover:text-[#101B2D]"
            >
              改用精簡模板
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[
            { key: 'showTopBar' as const, label: '頂部資訊列 (TopBar)' },
            { key: 'showDropdowns' as const, label: '顯示下拉選單' },
            { key: 'showMobileMenu' as const, label: '顯示手機漢堡選單' },
            { key: 'showCta' as const, label: '顯示 CTA 按鈕' },
            { key: 'showLangSwitcher' as const, label: '顯示語系切換' },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11.5px] font-medium text-[#101B2D] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={navConfig[toggle.key] !== false}
                onChange={(e) => updateNavbar({ [toggle.key]: e.target.checked })}
                className="accent-[#0BB59B]"
              />
              <span>{toggle.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-2">
            <span className="text-[10.5px] text-slate-500">定位模式</span>
            <select
              value={navConfig.positionMode || 'fixed'}
              onChange={(e) => updateNavbar({ positionMode: e.target.value as ReaddyNavbarConfig['positionMode'] })}
              className="bg-transparent text-[12px] font-semibold text-[#101B2D] outline-none"
            >
              <option value="fixed">fixed（置頂懸浮）</option>
              <option value="sticky">sticky（吸頂）</option>
              <option value="relative">relative（隨文流）</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-2">
            <span className="text-[10.5px] text-slate-500">版型對齊</span>
            <select
              value={navConfig.layoutStyle || 'split'}
              onChange={(e) => updateNavbar({ layoutStyle: e.target.value as ReaddyNavbarConfig['layoutStyle'] })}
              className="bg-transparent text-[12px] font-semibold text-[#101B2D] outline-none"
            >
              <option value="split">兩端對齊（Split）</option>
              <option value="centered">選單置中（Centered）</option>
              <option value="left">靠左排列（Left）</option>
            </select>
          </label>
          {[
            { key: 'height' as const, label: '高度 (px)', fallback: 76 },
            { key: 'maxWidth' as const, label: '最大寬度 (px)', fallback: 1280 },
            { key: 'mobileBreakpoint' as const, label: '手機斷點 (px)', fallback: 1024 },
            { key: 'navGap' as const, label: '導覽間距 (px)', fallback: 24 },
            { key: 'backdropBlur' as const, label: '毛玻璃模糊 (px)', fallback: 0 },
          ].map((field) => (
            <label key={field.key} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2">
              <span className="text-[11px] text-slate-500">{field.label}</span>
              <input
                type="number"
                value={navConfig[field.key] ?? field.fallback}
                onChange={(e) => updateNavbar({ [field.key]: Math.max(0, Number(e.target.value) || 0) })}
                className="w-20 bg-transparent text-right text-[12px] font-mono font-bold text-[#101B2D] outline-none"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[
            { key: 'bgColor' as const, label: '背景色' },
            { key: 'scrolledBgColor' as const, label: '捲動背景色' },
            { key: 'textColor' as const, label: '文字色' },
            { key: 'accentColor' as const, label: '強調色' },
            { key: 'dropdownBg' as const, label: '下拉底色' },
            { key: 'drawerBg' as const, label: '手機抽屜底色' },
          ].map((field) => (
            <label key={field.key} className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-2">
              <span className="text-[10.5px] text-slate-500">{field.label}</span>
              <input
                type="text"
                value={navConfig[field.key] || ''}
                onChange={(e) => updateNavbar({ [field.key]: e.target.value })}
                placeholder="#FFFFFF / rgba(...)"
                className="bg-transparent font-mono text-[11.5px] text-[#101B2D] outline-none"
              />
            </label>
          ))}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600">Navbar 自訂 CSS</span>
            <span className="text-[10px] text-slate-400">支援 CSS 變數與 .readdy-navbar-* 選擇器</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {NAVBAR_CSS_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() =>
                  updateNavbar({
                    customCss: `${navConfig.customCss ? `${navConfig.customCss}\n` : ''}${chip.startsWith('--') ? `.readdy-navbar { ${chip}: ; }` : `${chip} { }`}`,
                  })
                }
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-[#0BB59B] hover:text-[#08967F]"
              >
                {chip}
              </button>
            ))}
          </div>
          <textarea
            value={navConfig.customCss || ''}
            onChange={(e) => updateNavbar({ customCss: e.target.value })}
            spellCheck={false}
            rows={4}
            placeholder={`.readdy-navbar[data-scrolled="true"] {\n  background-color: rgba(16, 27, 45, 0.92) !important;\n}`}
            className="w-full rounded-md border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-[#101B2D] outline-none focus:border-[#0BB59B]"
          />
        </div>

        <div className="rounded-md border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setItemsOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-[11.5px] font-semibold text-[#101B2D]"
          >
            <span>導覽項目與子選單 JSON（{navConfig.items?.length || 0} 項）</span>
            {itemsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {itemsOpen && (
            <div className="border-t border-slate-100 p-2.5 space-y-1.5">
              <textarea
                value={itemsDraft}
                onChange={(e) => setItemsDraft(e.target.value)}
                onBlur={handleItemsDraftBlur}
                spellCheck={false}
                rows={6}
                className="w-full rounded border border-slate-200 bg-slate-50/70 p-2 font-mono text-[11px] text-[#101B2D] outline-none focus:border-[#0BB59B]"
              />
              {itemsError && <p className="text-[11px] text-rose-600">{itemsError}</p>}
            </div>
          )}
        </div>
      </div>

      {/* Footer Configuration */}
      <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-3.5 space-y-3">
        <div>
          <div className="text-[12.5px] font-bold text-[#101B2D]">Footer 設定</div>
          <div className="text-[11px] text-slate-400">
            {sharedChrome?.footer?.[selectedLocale]
              ? `已提取 ${footerConfig.columns?.length || 0} 欄連結`
              : '尚未擷取到此語系 Footer，解析任一頁會自動帶入，也可直接配置'}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[
            { key: 'showBrand' as const, label: '顯示品牌簡介' },
            { key: 'showContact' as const, label: '顯示聯絡資訊' },
            { key: 'showColumns' as const, label: '顯示連結分欄' },
            { key: 'showCta' as const, label: '顯示 CTA 按鈕' },
            { key: 'showBottomBar' as const, label: '顯示版權底欄' },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11.5px] font-medium text-[#101B2D] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={footerConfig[toggle.key] !== false}
                onChange={(e) => updateFooter({ [toggle.key]: e.target.checked })}
                className="accent-[#0BB59B]"
              />
              <span>{toggle.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {[
            { key: 'bgColor' as const, label: '背景色' },
            { key: 'textColor' as const, label: '文字色' },
            { key: 'mutedTextColor' as const, label: '次要文字色' },
            { key: 'accentColor' as const, label: '強調色' },
            { key: 'borderColor' as const, label: '分隔線色' },
          ].map((field) => (
            <label key={field.key} className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-2">
              <span className="text-[10.5px] text-slate-500">{field.label}</span>
              <input
                type="text"
                value={footerConfig[field.key] || ''}
                onChange={(e) => updateFooter({ [field.key]: e.target.value })}
                placeholder="#101620"
                className="bg-transparent font-mono text-[11.5px] text-[#101B2D] outline-none"
              />
            </label>
          ))}
          <label className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-2">
            <span className="text-[11px] text-slate-500">上下內距 (px)</span>
            <input
              type="number"
              value={footerConfig.paddingY ?? 56}
              onChange={(e) => updateFooter({ paddingY: Math.max(0, Number(e.target.value) || 0) })}
              className="w-20 bg-transparent text-right text-[12px] font-mono font-bold text-[#101B2D] outline-none"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600">Footer 自訂 CSS</span>
            <span className="text-[10px] text-slate-400">支援 CSS 變數與 .readdy-footer-* 選擇器</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {FOOTER_CSS_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() =>
                  updateFooter({
                    customCss: `${footerConfig.customCss ? `${footerConfig.customCss}\n` : ''}${chip.startsWith('--') ? `.readdy-footer { ${chip}: ; }` : `${chip} { }`}`,
                  })
                }
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-[#0BB59B] hover:text-[#08967F]"
              >
                {chip}
              </button>
            ))}
          </div>
          <textarea
            value={footerConfig.customCss || ''}
            onChange={(e) => updateFooter({ customCss: e.target.value })}
            spellCheck={false}
            rows={4}
            placeholder={`.readdy-footer-bottom {\n  border-top-style: dashed;\n}`}
            className="w-full rounded-md border border-slate-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-[#101B2D] outline-none focus:border-[#0BB59B]"
          />
        </div>
      </div>

      {/* Sync Action */}
      <div className="sticky bottom-0 flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <button
          type="button"
          disabled={syncing || !canSync || !hasChromeData}
          onClick={onSyncSharedChrome}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0BB59B] px-4 py-2.5 text-[12.5px] font-bold text-white transition-colors hover:bg-[#099e87] disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {syncing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span>{syncing ? '正在更新共用組件…' : '僅同步 Navbar / Footer 到 Framer（全站生效）'}</span>
        </button>
        <p className="text-[11px] text-slate-400 text-center">
          只覆寫專案中的 ReaddyNavbar.tsx 與 ReaddyFooter.tsx，不會重跑個別頁面
        </p>
      </div>
    </div>
  );
}
