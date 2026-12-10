import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const contextSrc = readFileSync(path.join(root, 'src/context/AppContext.tsx'), 'utf8');
const settingsCatalogSrc = readFileSync(path.join(root, 'src/lib/settingsCatalog.ts'), 'utf8');
const marketingSrc = readFileSync(path.join(root, 'src/components/marketing/MarketingModule.tsx'), 'utf8');
const sidebarSrc = readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');

const checks = [
  {
    name: 'settings catalog has 廣告數據同步 under 設定',
    ok: settingsCatalogSrc.includes("id: 'ads-data-sync'")
      && settingsCatalogSrc.includes("label: '廣告數據同步'")
      && settingsCatalogSrc.includes("section: '設定'"),
  },
  {
    name: 'old Google Ads 同步 menu item removed',
    ok: !contextSrc.includes("label: 'Google Ads 同步'"),
  },
  {
    name: 'old Facebook Ads 同步 menu item removed',
    ok: !contextSrc.includes("label: 'Facebook Ads 同步'"),
  },
  {
    name: 'legacy hashes redirect to #settings/ads-data-sync',
    ok: contextSrc.includes('LEGACY_MODULE_SETTINGS_ROUTES')
      && settingsCatalogSrc.includes("'marketing/google-ads-sync'")
      && settingsCatalogSrc.includes("'marketing/facebook-ads-sync'"),
  },
  {
    name: 'MarketingModule renders AdsDataSyncModule',
    ok: marketingSrc.includes("activeTab === 'ads-data-sync' && <AdsDataSyncModule")
      && !marketingSrc.includes('GoogleAdsSyncModule')
      && !marketingSrc.includes('FacebookAdsSyncModule'),
  },
  {
    name: 'AdsDataSyncModule has GA4 backfill panel',
    ok: readFileSync(path.join(root, 'src/components/marketing/AdsDataSyncModule.tsx'), 'utf8')
      .includes('title="Google Analytics 4"'),
  },
  {
    name: 'AdsDataSyncModule has GSC OAuth panel',
    ok: readFileSync(path.join(root, 'src/components/marketing/AdsDataSyncModule.tsx'), 'utf8')
      .includes('<GscOAuthPanel'),
  },
  {
    name: 'GSC panel shows sync run like Ads/GA4',
    ok: readFileSync(path.join(root, 'src/components/website/GscOAuthPanel.tsx'), 'utf8')
      .includes('useGscSync')
      && readFileSync(path.join(root, 'src/components/website/GscOAuthPanel.tsx'), 'utf8')
        .includes('開始同步')
      && readFileSync(path.join(root, 'src/components/website/GscOAuthPanel.tsx'), 'utf8')
        .includes('顯示 refresh token'),
  },
  {
    name: 'sidebar exposes the 設置 entry above the account block',
    ok: sidebarSrc.includes('SETTINGS_HOME_ID')
      && sidebarSrc.includes('module="settings"')
      && sidebarSrc.includes('isSettingsContextSubModule'),
  },
];

const failed = checks.filter((c) => !c.ok);
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
}
if (failed.length) {
  process.exitCode = 1;
} else {
  console.log('All ads-data-sync route checks passed.');
}
