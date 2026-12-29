import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INQUIRY_PERIOD_DAYS,
  addIsoDays,
  costPerInquiry,
  formatDelta,
  inquiryPeriodRange,
  matchingInquiryPeriod,
  previousInquiryPeriod,
  splitInquiryDateRange,
} from '../src/lib/inquiryStatsPeriod.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

assert.deepEqual([...INQUIRY_PERIOD_DAYS], [30, 60, 90, 180, 360]);
assert.equal(addIsoDays('2026-12-28', -29), '2026-11-29');
assert.deepEqual(inquiryPeriodRange(30, '2026-12-28'), { from: '2026-11-29', to: '2026-12-28' });
assert.deepEqual(inquiryPeriodRange(360, '2026-12-28'), { from: '2026-01-03', to: '2026-12-28' });
assert.equal(matchingInquiryPeriod('2026-11-29', '2026-12-28', '2026-12-28'), 30);
assert.equal(matchingInquiryPeriod('2026-11-28', '2026-12-28', '2026-12-28'), null);
assert.deepEqual(previousInquiryPeriod('2026-11-29', '2026-12-28'), { from: '2026-10-30', to: '2026-11-28' });
assert.equal(formatDelta(12, 10), '+20%');
assert.equal(formatDelta(8, 10), '-20%');
assert.equal(formatDelta(0, 0), '—');
assert.equal(formatDelta(3, 0), '新增');
assert.equal(costPerInquiry(1000, 4), 250);
assert.equal(costPerInquiry(1000, 0), null);
assert.deepEqual(splitInquiryDateRange('2026-11-29', '2026-12-28', 30), [{ from: '2026-11-29', to: '2026-12-28' }]);
assert.equal(splitInquiryDateRange('2026-01-03', '2026-12-28', 30).length, 12);

const statsPage = read('src/components/website/InquiryAdsStatsPage.tsx');
assert.match(statsPage, /INQUIRY_PERIOD_DAYS/);
assert.match(statsPage, /\{days\}日/);
assert.doesNotMatch(statsPage, /查詢總數/);
assert.match(statsPage, /form_submits/);
assert.match(statsPage, /email_inquiry_submits/);
assert.match(statsPage, /電郵查詢/);
assert.match(statsPage, /email:none/);
assert.match(read('supabase/migrations/20261229065000_inquiry_stats_email_inquiries.sql'), /email_inquiry_submits bigint/);
assert.match(read('supabase/migrations/20261229065000_inquiry_stats_email_inquiries.sql'), /j.origin = 'email'/);
assert.match(statsPage, /min-h-0 flex-1 overflow-auto/);
assert.match(statsPage, /<PagePillRow[\s\S]*aria-label="日期快選"[\s\S]*aria-label="品牌分類"[\s\S]*<\/PagePillRow>/);

const impactPage = read('src/components/website/InquiryGoogleAdsImpactPage.tsx');
assert.match(impactPage, /inquiry_google_ads_hour_compare/);
assert.match(impactPage, /早上 06:00–12:00/);
assert.match(impactPage, /由幾點/);
assert.match(impactPage, /同步這段日子的小時費用/);
assert.match(impactPage, /Google Ads 總費用/);
assert.match(impactPage, /廣告查詢比較/);
assert.match(impactPage, /lg:grid-cols-2/);

const menu = read('src/context/AppContext.tsx');
assert.match(menu, /id: 'inquiry-ads-impact'/);
assert.match(menu, /廣告查詢比較/);

const website = read('src/components/website/WebsiteModule.tsx');
assert.match(website, /inquiry-ads-impact/);
assert.match(website, /InquiryGoogleAdsImpactPage/);

const migration = read('supabase/migrations/20261228101000_google_ads_hourly_spend.sql');
assert.match(migration, /google_ads_hourly_spend/);
assert.match(migration, /inquiry_google_ads_hour_compare/);
assert.match(migration, /Asia\/Hong_Kong/);
assert.match(read('supabase/functions/_shared/google-ads.ts'), /segments\.hour/);

console.log('inquiry stats period: ok');
