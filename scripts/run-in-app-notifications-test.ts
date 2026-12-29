import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildInAppNotifications,
  countUnreadNotifications,
} from '../src/lib/inAppNotifications.ts';
import type { QuoteInboxRow } from '../src/lib/quoteInbox.ts';

const now = new Date('2026-12-29T10:00:00.000Z').getTime();

function row(overrides: Partial<QuoteInboxRow>): QuoteInboxRow {
  return {
    kind: 'event',
    id: 'quote-1',
    customerName: '客戶甲',
    title: '品牌網站改版',
    status: 'sent',
    version: 1,
    quoteNo: 'QUO-001',
    amount: 10000,
    monthly: 0,
    currency: 'HKD',
    projectId: null,
    invoiceNo: null,
    receiptNo: null,
    quoteDate: '2026-12-01',
    updatedAt: '2026-12-28T09:00:00.000Z',
    unreadComments: 0,
    share: null,
    ...overrides,
  };
}

const activeShare = { token: 't', expiresAt: '2026-12-30T00:00:00.000Z', viewCount: 1, customerEmail: null };

const signed = buildInAppNotifications([row({ id: 'signed', status: 'customer_signed' })], { now });
assert.equal(signed.length, 1);
assert.equal(signed[0].kind, 'customer_signed');
assert.equal(signed[0].badge, '待補章');
assert.match(signed[0].title, /客戶已簽署/);
assert.equal(signed[0].detail, '客戶甲 · QUO-001');

const revision = buildInAppNotifications([row({ id: 'rev', status: 'revision' })], { now });
assert.equal(revision[0].kind, 'revision_requested');
const declined = buildInAppNotifications([row({ id: 'dec', status: 'declined' })], { now });
assert.equal(declined[0].kind, 'declined');
assert.match(declined[0].title, /客戶已拒絕/);

const expired = buildInAppNotifications(
  [row({ id: 'late', status: 'sent', share: { ...activeShare, expiresAt: '2026-12-20T00:00:00.000Z' } })],
  { now },
);
assert.equal(expired[0].kind, 'link_expired');

const invoice = buildInAppNotifications([row({ id: 'done', status: 'completed' })], { now });
assert.equal(invoice[0].kind, 'ready_to_invoice');
assert.equal(
  buildInAppNotifications([row({ id: 'done', status: 'completed', invoiceNo: 'INV-1' })], { now }).length,
  0,
);
assert.equal(
  buildInAppNotifications(
    [row({ id: 'acceptance', kind: 'acceptance', status: 'completed' })],
    { now },
  ).length,
  0,
);

const comment = buildInAppNotifications(
  [row({ id: 'commented', status: 'sent', share: activeShare, unreadComments: 2 })],
  { now },
);
assert.equal(comment.length, 1);
assert.equal(comment[0].kind, 'unread_comment');
assert.equal(comment[0].id, 'quote:event:commented:comment:2');
assert.match(comment[0].title, /2 則未讀留言/);

// 日常等待狀態與草稿不應變成通知，否則鈴鐺會被未簽文件淹沒。
assert.equal(
  buildInAppNotifications([row({ id: 'waiting', status: 'sent', share: activeShare })], { now }).length,
  0,
);
assert.equal(buildInAppNotifications([row({ id: 'draft', status: 'draft' })], { now }).length, 0);

// 同一文件由待補章進入下一個狀態時，通知 id 會改變，才不會沿用舊的已讀狀態。
const stageA = buildInAppNotifications([row({ id: 'flow', status: 'customer_signed' })], { now })[0];
const stageB = buildInAppNotifications([row({ id: 'flow', status: 'completed' })], { now })[0];
assert.notEqual(stageA.id, stageB.id);

const sorted = buildInAppNotifications(
  [
    row({ id: 'old', status: 'customer_signed', updatedAt: '2026-12-20T00:00:00.000Z' }),
    row({ id: 'new', status: 'revision', updatedAt: '2026-12-28T00:00:00.000Z' }),
    row({ id: 'mid', status: 'completed', updatedAt: '2026-12-25T00:00:00.000Z' }),
  ],
  { now },
);
assert.deepEqual(sorted.map((item) => item.quoteId), ['new', 'mid', 'old']);
assert.equal(countUnreadNotifications(sorted, new Set()), 3);
assert.equal(countUnreadNotifications(sorted, new Set([sorted[0].id, sorted[2].id])), 1);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const globalNav = readFileSync(join(root, 'src/components/layout/GlobalNav.tsx'), 'utf8');
const topNav = readFileSync(join(root, 'src/components/layout/TopNav.tsx'), 'utf8');
assert.match(globalNav, /<NotificationBell variant="light"/);
assert.doesNotMatch(globalNav, /aria-label="通知偏好"/);
assert.match(topNav, /<NotificationBell variant="dark"/);

console.log('in-app notifications tests passed');
