import assert from 'node:assert/strict';
import {
  buildReaddyConversionResultEmail,
  buildReaddyConversionSubject,
  extractReaddyCode,
  formatReaddyConversionSummary,
  READDY_CONVERSION_RESULT_TO,
  shouldSendReaddyConversionEmail,
} from '../src/lib/readdyConversionMail.ts';

assert.equal(READDY_CONVERSION_RESULT_TO, 'cfb.marketing@chifung.net');
assert.equal(extractReaddyCode(['project-16106125.zip']), '16106125');
assert.equal(extractReaddyCode(['chifung/readdy-fc4c1e']), 'fc4c1e');
assert.equal(extractReaddyCode(['']), '未知');

const subject = buildReaddyConversionSubject({
  siteName: '範例現場音樂',
  readdyCode: '16106125',
  date: '2026-11-25',
});
assert.equal(subject, '【MPS】範例現場音樂(Readdy-16106125)轉換結果 2026-11-25');

const success = buildReaddyConversionResultEmail({
  siteName: '範例現場音樂',
  readdyCode: '16106125',
  date: '2026-11-25',
  framerProjectUrl: 'https://framer.com/projects/example',
  kind: 'success',
  unstarted: 0,
  pages: [{ path: '/', title: '首頁', status: 'migrated', sectionCount: 2 }],
});
const failure = buildReaddyConversionResultEmail({
  siteName: '範例現場音樂',
  readdyCode: '16106125',
  date: '2026-11-25',
  framerProjectUrl: 'https://framer.com/projects/example',
  kind: 'failed',
  unstarted: 1,
  cancelled: true,
  error: '已中止',
  pages: [{ path: '/about', title: '關於', status: 'failed', sectionCount: 1, error: '已中止' }],
});

assert.equal(success.subject, subject);
assert.equal(failure.subject, subject);
assert.match(success.html, /轉換成功/);
assert.match(failure.html, /轉換失敗/);
assert.match(failure.text, /已中止/);
assert.match(success.html, /lang="zh-Hant"/);
assert.doesNotMatch(success.text, /Publish/);

const published = buildReaddyConversionResultEmail({
  siteName: '範例現場音樂',
  readdyCode: '16106125',
  date: '2026-11-25',
  framerProjectUrl: 'https://framer.com/projects/example',
  kind: 'success',
  unstarted: 0,
  pages: [{ path: '/', title: '首頁', status: 'migrated', sectionCount: 2 }],
  publishNote: '已 Publish 到正式站 https://example.com',
});
assert.match(published.text, /已 Publish 到正式站 https:\/\/example.com/);
assert.match(published.html, /已 Publish 到正式站 https:\/\/example.com/);

assert.equal(shouldSendReaddyConversionEmail(undefined), true);
assert.equal(shouldSendReaddyConversionEmail(true), true);
assert.equal(shouldSendReaddyConversionEmail(false), false);

assert.equal(
  formatReaddyConversionSummary({ migrated: 3, failedCount: 0, sendEmail: true }),
  `完成 3 頁、失敗 0 頁。結果郵件已寄到 ${READDY_CONVERSION_RESULT_TO}`,
);
assert.equal(
  formatReaddyConversionSummary({ migrated: 2, failedCount: 1, sendEmail: true, emailError: 'Resend 500' }),
  '完成 2 頁、失敗 1 頁。結果郵件未能寄出：Resend 500',
);
assert.equal(
  formatReaddyConversionSummary({ migrated: 3, failedCount: 0, sendEmail: false }),
  '完成 3 頁、失敗 0 頁。未寄送通知郵件',
);
assert.equal(
  formatReaddyConversionSummary({
    migrated: 3,
    failedCount: 0,
    publishNote: '已 Publish 到正式站 https://example.com',
    sendEmail: false,
  }),
  '完成 3 頁、失敗 0 頁。已 Publish 到正式站 https://example.com。未寄送通知郵件',
);

console.log('readdy conversion mail checks passed');
