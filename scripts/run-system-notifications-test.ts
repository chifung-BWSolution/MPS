import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANNUAL_FEES_REMINDER_SUBJECT } from '../src/lib/annualFeeReminder.ts';
import { DEFAULT_RECEIVABLES_ALERT_RECIPIENTS } from '../src/lib/receivablesAlert.ts';
import { PROJECT_PROGRESS_DIGEST_BCC, PROJECT_PROGRESS_DIGEST_TO } from '../src/lib/projectProgressDigest.ts';
import { KOL_NEW_APPLY_BCC, KOL_NEW_APPLY_TO } from '../src/lib/kolNewApplyDigest.ts';

await register('./node-src-alias.mjs', import.meta.url);
const { buildSystemNotificationCatalog } = await import('../src/lib/systemNotifications.ts');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const docs = buildSystemNotificationCatalog();
const byId = new Map(docs.map((doc) => [doc.id, doc]));

assert.deepEqual(docs.map((doc) => doc.id), [
  'annual-fees-reminder',
  'receivables-alert',
  'project-progress-digest',
  'kol-new-apply',
  'day-report-question',
  'fcc-asana-digest',
  'asana-inquiry-unmatched',
  'inquiry-form-submission',
  'inquiry-form-autoresponder',
  'ads-email-alert',
  'readdy-framer-conversion',
  'quote-customer-signed',
  'quote-declined',
  'quote-comment',
  'quote-share-expiring',
  'quote-completed',
  'quote-voided',
]);
assert.equal(docs.filter((doc) => doc.kind === 'scheduled').length, 6);
assert.equal(docs.filter((doc) => doc.kind === 'manual').length, 11);

const annual = byId.get('annual-fees-reminder');
assert.ok(annual);
assert.equal(annual.subject, ANNUAL_FEES_REMINDER_SUBJECT);
assert.equal(annual.subject, 'BWT月費/年費收費時間表');
assert.equal(annual.previewSubject, ANNUAL_FEES_REMINDER_SUBJECT);
assert.match(annual.frequency, /每週一 06:00/);
assert.match(annual.frequency, /本頁/);
assert.equal(annual.to.summary, '各項目在職主負責 PM 的工作電郵（每人一封）');
assert.deepEqual(annual.to.addresses, []);
assert.deepEqual(annual.cc, []);
assert.deepEqual([...annual.bcc], ['brandingworks.online@gmail.com']);
assert.match(annual.previewHtml, /請你跟進/);
assert.match(annual.previewHtml, /範例網頁保養/);
assert.match(annual.previewHtml, /範例系統保養/);
assert.match(annual.previewHtml, /lang="zh-Hant"/);

const receivables = byId.get('receivables-alert');
assert.ok(receivables);
assert.deepEqual([...receivables.to.addresses], [...DEFAULT_RECEIVABLES_ALERT_RECIPIENTS]);
assert.deepEqual(receivables.cc, []);
assert.deepEqual([...receivables.bcc], ['brandingworks.online@gmail.com']);
assert.match(receivables.frequency, /每週一 09:00/);
assert.match(receivables.frequency, /本頁/);
assert.match(receivables.previewSubject, /應收未收日報 2026\/11\/09/);
assert.match(receivables.previewHtml, /應收未收日報/);
assert.match(receivables.previewHtml, /範例客戶項目/);

const progress = byId.get('project-progress-digest');
assert.ok(progress);
assert.equal(progress.kind, 'scheduled');
assert.equal(progress.subject, 'MPS 項目進度（{涵蓋工時日期}）阻滯 {n} · 有問題 {n} · 一般 {n}');
assert.match(progress.frequency, /每個工作天（星期一至五）08:00/);
assert.match(progress.frequency, /本頁/);
assert.deepEqual([...progress.to.addresses], [...PROJECT_PROGRESS_DIGEST_TO]);
assert.deepEqual(progress.cc, []);
assert.deepEqual([...progress.bcc], [...PROJECT_PROGRESS_DIGEST_BCC]);
assert.equal(progress.previewSubject, 'MPS 項目進度（2026-11-22）阻滯 1 · 有問題 0 · 一般 1');
assert.match(progress.previewHtml, /lang="zh-Hant"/);
assert.match(progress.previewHtml, /報告日期：2026-11-23/);
assert.match(progress.previewHtml, /涵蓋工時日期：2026-11-22/);
assert.match(progress.previewHtml, /範例店鋪/);
assert.match(progress.previewHtml, /範例傢俬/);
assert.doesNotMatch(progress.previewHtml, /PMS/);
assert.doesNotMatch(progress.previewHtml, /BWA|BWF/);
assert.match(progress.previewHtml, /1 分 — 有明顯阻滯（1 個項目）/);
assert.match(progress.previewHtml, /3 分 — 一般，按計劃進行（1 個項目）/);
assert.doesNotMatch(progress.previewHtml, /2 分 —/);
assert.match(progress.previewHtml, /Franco傾下/);
assert.match(progress.previewHtml, /#quotation\/projects\?id=sample-shop/);
assert.match(progress.to.note, /需要協助/);

const kolApply = byId.get('kol-new-apply');
assert.ok(kolApply);
assert.equal(kolApply.kind, 'scheduled');
assert.equal(kolApply.name, 'KOL 新申請');
assert.equal(kolApply.subject, 'KOL 新申請（{報告日}）共 {筆數} 筆');
assert.match(kolApply.frequency, /每個工作天（星期一至五）08:00/);
assert.match(kolApply.frequency, /本頁/);
assert.match(kolApply.frequency, /星期一涵蓋上星期五 08:00/);
assert.match(kolApply.trigger, /kol_apply/);
assert.match(kolApply.trigger, /沒有新申請時不會寄出/);
assert.deepEqual([...kolApply.to.addresses], [...KOL_NEW_APPLY_TO]);
assert.deepEqual(kolApply.cc, []);
assert.deepEqual([...kolApply.bcc], [...KOL_NEW_APPLY_BCC]);
assert.equal(kolApply.previewSubject, 'KOL 新申請（2026-11-17）共 2 筆');
assert.match(kolApply.previewHtml, /lang="zh-Hant"/);
assert.match(kolApply.previewHtml, /藝人表單（1 筆）/);
assert.match(kolApply.previewHtml, /手動新增（1 筆）/);
assert.match(kolApply.previewHtml, /陳小美/);
assert.match(kolApply.previewHtml, /林大文/);
assert.match(kolApply.previewHtml, /#talent\/kol-apply/);
assert.match(kolApply.previewHtml, /#talent\/invite/);
assert.match(kolApply.purpose, /不附登入碼/);
assert.doesNotMatch(kolApply.previewHtml, /登入碼/);

const questionMail = byId.get('day-report-question');
assert.ok(questionMail);
assert.equal(questionMail.kind, 'manual');
assert.equal(questionMail.subject, '日報疑問 — {提問人}（{匯報日期}）');
assert.match(questionMail.frequency, /無固定排程/);
assert.equal(questionMail.to.summary, '表單所選在職員工的工作電郵');
assert.deepEqual(questionMail.to.addresses, []);
assert.deepEqual(questionMail.cc, []);
assert.deepEqual([...questionMail.bcc], ['brandingworks.online@gmail.com']);
assert.equal(questionMail.previewSubject, '日報疑問 — 李小明（2026-11-09）');
assert.match(questionMail.previewHtml, /lang="zh-Hant"/);
assert.match(questionMail.previewHtml, /dir="ltr"/);
assert.match(questionMail.previewHtml, /這段文案的語氣是否要再正式一點/);
assert.match(questionMail.previewHtml, /客戶想保留「手工」兩個字/);
assert.match(questionMail.previewHtml, /範例客戶項目/);
assert.match(questionMail.previewHtml, /ming@example.com/);
assert.match(questionMail.purpose, /不會寫入日報/);
assert.match(questionMail.to.note, /Reply-to/);

const fccDigest = byId.get('fcc-asana-digest');
assert.ok(fccDigest);
assert.equal(fccDigest.kind, 'scheduled');
assert.equal(fccDigest.subject, '查詢 Asana {日期} — 今日新開 {個數} 個 task');
assert.match(fccDigest.frequency, /每日 18:00/);
assert.match(fccDigest.frequency, /未啟用/);
assert.match(fccDigest.frequency, /0 10 \* \* \*/);
assert.equal(fccDigest.to.summary, '本頁設定儲存的收件人');
assert.deepEqual(fccDigest.to.addresses, []);
assert.deepEqual(fccDigest.cc, []);
assert.deepEqual([...fccDigest.bcc], ['brandingworks.online@gmail.com']);
assert.match(fccDigest.previewSubject, /查詢 Asana 2026-11-19 — 今日新開 2 個 task/);
assert.match(fccDigest.previewHtml, /lang="zh-Hant"/);
assert.match(fccDigest.previewHtml, /範例客人/);
assert.match(fccDigest.previewHtml, /EmailMeForm/);
assert.match(fccDigest.previewHtml, /表格 · Food Channels/);
assert.match(fccDigest.previewHtml, /已完成/);
assert.match(fccDigest.previewHtml, /app\.asana\.com/);

const inquirySubmission = byId.get('inquiry-form-submission');
assert.ok(inquirySubmission);
assert.equal(inquirySubmission.kind, 'manual');
assert.match(inquirySubmission.frequency, /無固定排程/);
assert.match(inquirySubmission.previewSubject, /新表格回覆 — 辦公室工程查詢/);
assert.match(inquirySubmission.previewHtml, /陳大文/);
assert.match(inquirySubmission.previewHtml, /連結所屬網站：Office Design 辦公室設計工程（hkofficedesign.com）/);
assert.match(inquirySubmission.previewHtml, /表格連結：https:\/\/inquiry\.example\.com\/inquiry\/office-quote-k4p7/);
assert.match(inquirySubmission.to.note, /公開網域/);
assert.match(inquirySubmission.to.note, /回覆電郵網域/);
assert.match(inquirySubmission.previewHtml, /追蹤來源頁面：https:\/\/hkofficedesign.com\/contact/);
assert.match(inquirySubmission.previewHtml, /下載 office-plan\.pdf/);
assert.match(inquirySubmission.to.note, /有效 7 日/);
assert.deepEqual(inquirySubmission.cc, []);
assert.deepEqual([...inquirySubmission.bcc], ['brandingworks.online@gmail.com']);

const inquiryAutoresponder = byId.get('inquiry-form-autoresponder');
assert.ok(inquiryAutoresponder);
assert.equal(inquiryAutoresponder.kind, 'manual');
assert.match(inquiryAutoresponder.previewSubject, /已收到你的 辦公室工程查詢/);
assert.match(inquiryAutoresponder.previewHtml, /我們已收到資料/);
assert.match(inquiryAutoresponder.previewHtml, /這是Office Design 辦公室設計工程（hkofficedesign.com）的查詢。/);
assert.match(inquiryAutoresponder.previewHtml, /你送出的資料/);
assert.match(inquiryAutoresponder.previewHtml, /下載 office-plan\.pdf/);
assert.match(inquiryAutoresponder.to.note, /有效 7 日/);
assert.match(inquiryAutoresponder.to.note, /回覆電郵網域/);
assert.deepEqual(inquiryAutoresponder.cc, []);
assert.deepEqual([...inquiryAutoresponder.bcc], ['brandingworks.online@gmail.com']);

const ads = byId.get('ads-email-alert');
assert.ok(ads);
assert.equal(ads.kind, 'manual');
assert.match(ads.frequency, /無固定排程/);
assert.match(ads.subject, /CPC\/CPA 上升超過 20%/);
assert.match(ads.previewSubject, /廣告成效預警/);
assert.match(ads.previewHtml, /範例品牌/);
assert.deepEqual(ads.cc, []);
assert.deepEqual([...ads.bcc], ['brandingworks.online@gmail.com']);

const readdy = byId.get('readdy-framer-conversion');
assert.ok(readdy);
assert.equal(readdy.kind, 'manual');
assert.equal(readdy.subject, '【MPS】{網站名稱}(Readdy-{編號})轉換結果 {日期}');
assert.match(readdy.frequency, /無固定排程/);
assert.deepEqual([...readdy.to.addresses], ['cfb.marketing@chifung.net']);
assert.deepEqual(readdy.cc, []);
assert.deepEqual([...readdy.bcc], ['brandingworks.online@gmail.com']);
assert.equal(readdy.previewSubject, '【MPS】範例現場音樂(Readdy-16106125)轉換結果 2026-11-09');
assert.match(readdy.previewHtml, /lang="zh-Hant"/);
assert.match(readdy.previewHtml, /轉換成功/);
assert.match(readdy.previewHtml, /範例現場音樂/);
assert.match(readdy.previewHtml, /\/services/);
assert.match(readdy.previewHtml, /已 Publish 到正式站/);
assert.match(readdy.purpose, /自動 Publish/);

const submitPage = read('src/components/day-report/SubmitReportPage.tsx');
assert.match(submitPage, /疑問提出/);
assert.match(submitPage, /buildDayReportQuestionEmail/);
const entryPayload = submitPage.match(/const buildEntryPayload = \([\s\S]*?sort_order: sortOrder,\s*\};/);
assert.ok(entryPayload);
assert.doesNotMatch(entryPayload[0], /questionText|questionStaffId/);

const menu = read('src/context/AppContext.tsx');
assert.match(menu, /電郵通知紀錄[\s\S]*登入紀錄/);
assert.doesNotMatch(menu, /id: 'email-connection'/);
assert.match(menu, /sub === 'email-connection'/);
assert.doesNotMatch(menu, /id: 'notification-rules'/);
assert.match(menu, /sub === 'notification-rules'/);
const settings = read('src/components/settings/SettingsModule.tsx');
assert.match(settings, /system-notifications/);
assert.match(settings, /title: '電郵通知紀錄'/);
assert.match(settings, /SystemNotificationsSettings/);

const notificationsPage = read('src/components/settings/SystemNotificationsSettings.tsx');
assert.match(notificationsPage, /全部展開/);
assert.match(notificationsPage, /全部收起/);
assert.match(notificationsPage, /aria-expanded=\{open\}/);
assert.match(notificationsPage, /收件設定/);
assert.match(notificationsPage, /hidden=\{!open\}/);
assert.match(notificationsPage, /搜尋/);
assert.match(notificationsPage, /發送方式/);
assert.match(notificationsPage, /業務範圍/);
assert.match(notificationsPage, /收件對象/);
assert.match(notificationsPage, /排程節奏/);
assert.match(notificationsPage, /SystemNotificationSendSettings/);
assert.match(notificationsPage, /kol-new-apply/);
const sendSettings = read('src/components/settings/SystemNotificationSendSettings.tsx');
assert.match(sendSettings, /寄出測試信/);
assert.match(sendSettings, /儲存設定/);
assert.match(sendSettings, /幾點寄/);

const annualFn = read('supabase/functions/annual-fees-reminder/index.ts');
const receivablesFn = read('supabase/functions/receivables-alert/index.ts');
const adsDialog = read('src/components/marketing/AdsEmailAlertDialog.tsx');
assert.match(annualFn, /system-notification-settings/);
assert.match(receivablesFn, /system-notification-settings/);
assert.match(adsDialog, /resolveClientNotificationTargets/);

console.log('system notifications checks passed');
