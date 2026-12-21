/**
 * 經典版面頁頭對齊：全站共用 PageHeader，經典標題 32px、說明 14px。
 * 執行：npx tsx scripts/run-page-header-test.ts
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, acc);
      continue;
    }
    if (/\.(tsx|ts)$/.test(name)) acc.push(full);
  }
  return acc;
}

const pageHeader = read('src/components/layout/PageHeader.tsx');
assert.match(pageHeader, /CLASSIC_PAGE_TITLE_CLASS = 'text-\[32px\] font-bold tracking-tight'/);
assert.match(pageHeader, /CLASSIC_PAGE_DESCRIPTION_CLASS = 'mt-1 text-\[14px\] text-muted-foreground'/);
assert.match(pageHeader, /layoutTheme === 'modern'/);
assert.match(pageHeader, /<PageHero/);

const requiredPages = [
  'src/components/settings/SettingsModule.tsx',
  'src/components/settings/ModuleSettingPage.tsx',
  'src/components/crm/CRMModule.tsx',
  'src/components/talent/TalentModule.tsx',
  'src/components/finance/supplier/SupplierModule.tsx',
  'src/components/marketing/MarketingModule.tsx',
  'src/components/video/VideoModule.tsx',
  'src/components/quotation/QuotationDocsList.tsx',
  'src/components/dashboard/DashboardModule.tsx',
  'src/components/finance/FinanceListChrome.tsx',
  'src/components/day-report/DayReportModule.tsx',
  'src/components/quotation/PitchingModule.tsx',
  'src/components/quotation/ProjectModule.tsx',
  'src/components/tools-center/content/shell/ContentPageHeader.tsx',
];

for (const rel of requiredPages) {
  const src = read(rel);
  assert.match(src, /PageHeader/, `${rel} 要使用共用 PageHeader`);
}

const skipPath = [
  /InquiryPublicPage/,
  /LoginPage/,
  /VolunteerApplyPublicPage/,
  /TalentInvitePublicPage/,
  /TalentSubmissionViewPage/,
  /OAuthCallbackPage/,
  /FramerOAuthCallbackPage/,
  /SocialDeliveryPage/,
  /WebQuotePreview/,
  /EventQuotePreview/,
  /readdy-framer[\\/]site/,
  /GridCanvasPreview/,
  /ArticleEditor/,
  /AltPilotHeader/,
  /AltBatchPage/,
  /home\.tsx$/,
  /PageHero\.tsx$/,
  /PageHeader\.tsx$/,
];

const leftoverTitle = /<h1 className="[^"]*text-\[(?:17|22|24|28)px\]/;
const leftovers: string[] = [];
for (const file of walk(path.join(root, 'src/components'))) {
  const rel = path.relative(root, file).replaceAll('\\', '/');
  if (skipPath.some((pattern) => pattern.test(rel))) continue;
  const src = readFileSync(file, 'utf8');
  if (leftoverTitle.test(src)) leftovers.push(rel);
}

assert.deepEqual(leftovers, [], `這些頁面標題還沒對齊共用頁頭：\n${leftovers.join('\n')}`);

console.log('page header alignment checks passed');
