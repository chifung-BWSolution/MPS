import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFeedbackRpcArgs,
  dataUrlPayloadBytes,
  defaultFeedbackCategory,
  feedbackContentValid,
  feedbackSinceIso,
  feedbackToolLabel,
  feedbackUrgency,
  filterFeedbackRows,
  formatContextEntries,
  isFeedbackUnread,
  isPureThumbUp,
  resolveFeedbackLocation,
  rowInScope,
  satisfactionPercent,
  summarizeFeedback,
  visibleFeedbackCategories,
  type AdminFeedbackRow,
} from '../src/lib/systemFeedback.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sql = readFileSync(join(root, 'supabase/migrations/20261208161500_mps_feedback_v2_tools_and_loop.sql'), 'utf8');

assert.equal(sql.includes('null::smallint'), false);
assert.match(sql, /p_rating/);
assert.match(sql, /staff_seen_at/);
assert.match(sql, /admin_reply/);
assert.match(sql, /mps_list_my_system_feedback/);
assert.match(sql, /mps_mark_my_feedback_seen/);
assert.match(sql, /mps_count_my_feedback_updates/);
assert.match(sql, /sentiment is not null/);
assert.match(sql, /before update of status, admin_reply/);

const video = resolveFeedbackLocation('tools-center', 'ai-video-prompt');
assert.equal(video.pageLabel, '工具中心 / 分鏡提示詞生成');
assert.equal(video.comingSoon, false);
assert.equal(defaultFeedbackCategory(video), 'bug');
assert.equal(visibleFeedbackCategories('tools-center').some((item) => item.id === 'ai_quality'), true);
assert.equal(visibleFeedbackCategories('finance').some((item) => item.id === 'ai_quality'), false);
assert.equal(defaultFeedbackCategory({ ...video, comingSoon: true, badge: '規劃中' }), 'feature_wish');

assert.equal(feedbackUrgency('bug', true), 3);
assert.equal(feedbackUrgency('bug', false), 1);
assert.equal(feedbackUrgency('ux', true), 1);
assert.equal(feedbackContentValid({ rating: null, sentiment: null, body: '  ' }), false);
assert.equal(feedbackContentValid({ rating: 5, sentiment: null, body: '' }), true);
assert.equal(feedbackContentValid({ rating: null, sentiment: 'up', body: '' }), true);
assert.equal(feedbackContentValid({ rating: 0, sentiment: null, body: '' }), false);

const withImages = buildFeedbackRpcArgs({
  requestId: '6f1b3c2a-1111-4222-8333-444455556666',
  body: '畫面卡住',
  urgency: 3,
  pageLabel: video.pageLabel,
  rating: 2,
  moduleId: 'tools-center',
  subModuleId: 'ai-video-prompt',
  category: 'bug',
  sentiment: null,
  contextMeta: null,
  images: ['data:image/png;base64,YQ=='],
});
assert.equal(withImages.name, 'mps_submit_system_feedback_with_images');
assert.equal(withImages.args.p_rating, 2);
assert.equal(withImages.args.p_category, 'bug');
assert.deepEqual(withImages.args.p_images, ['data:image/png;base64,YQ==']);

const thumb = buildFeedbackRpcArgs({
  requestId: '6f1b3c2a-1111-4222-8333-444455556667',
  body: '',
  urgency: 1,
  pageLabel: video.pageLabel,
  rating: null,
  moduleId: 'tools-center',
  subModuleId: 'ai-video-prompt',
  category: 'micro_rating',
  sentiment: 'up',
  contextMeta: { generation_id: 'g1', shot_count: 3 },
  images: [],
});
assert.equal(thumb.name, 'mps_submit_system_feedback');
assert.equal(thumb.args.p_sentiment, 'up');
assert.equal(thumb.args.p_body, '');

assert.equal(dataUrlPayloadBytes('data:image/png;base64,YQ=='), 1);
assert.equal(isPureThumbUp({ sentiment: 'up', body: '', rating: null }), true);
assert.equal(isPureThumbUp({ sentiment: 'up', body: '太短', rating: null }), false);
assert.equal(isPureThumbUp({ sentiment: 'down', body: '', rating: null }), false);

const created = '2026-12-01T00:00:00.000Z';
assert.equal(isFeedbackUnread({
  status_updated_at: '2026-12-02T00:00:00.000Z',
  replied_at: null,
  staff_seen_at: created,
  created_at: created,
}), true);
assert.equal(isFeedbackUnread({
  status_updated_at: null,
  replied_at: null,
  staff_seen_at: null,
  created_at: created,
}), false);
assert.equal(isFeedbackUnread({
  status_updated_at: '2026-12-02T00:00:00.000Z',
  replied_at: '2026-12-03T00:00:00.000Z',
  staff_seen_at: '2026-12-03T00:00:00.000Z',
  created_at: created,
}), false);

function row(patch: Partial<AdminFeedbackRow>): AdminFeedbackRow {
  return {
    id: '1',
    body: '有問題',
    urgency: 1,
    status: 'new',
    revision: 1,
    page_label: '工具中心 / 分鏡提示詞生成',
    submitter_email: 'amy@example.com',
    submitted_by: 'user-1',
    created_at: '2026-12-08T01:00:00.000Z',
    rating: null,
    module_id: 'tools-center',
    sub_module_id: 'ai-video-prompt',
    category: 'bug',
    sentiment: null,
    context_meta: null,
    admin_reply: null,
    replied_at: null,
    replied_by_email: null,
    status_updated_at: null,
    ...patch,
  };
}

const rows = [
  row({ id: 'star-5', rating: 5, status: 'resolved', admin_reply: '已修', category: 'ux' }),
  row({ id: 'star-4', rating: 4, status: 'in_progress', category: 'bug', urgency: 3 }),
  row({ id: 'up', category: 'micro_rating', sentiment: 'up', body: '', rating: null, status: 'new' }),
  row({ id: 'down', category: 'micro_rating', sentiment: 'down', body: '語氣怪', status: 'new', context_meta: { dissatisfaction_tags: ['語氣／港式用字不自然'] } }),
  row({
    id: 'legacy',
    module_id: null,
    sub_module_id: null,
    page_label: '工具中心 / AI文案工坊',
    category: 'general',
    status: 'resolved',
    admin_reply: null,
  }),
  row({
    id: 'readdy',
    sub_module_id: 'readdy-framer',
    page_label: '工具中心 / Readdy → Framer 轉換',
    rating: 3,
    status: 'new',
    category: 'bug',
  }),
  row({
    id: 'website',
    module_id: null,
    sub_module_id: null,
    page_label: '建立網站',
    category: 'general',
    status: 'new',
  }),
];

assert.equal(rowInScope(rows[4], 'tools-center'), true);
assert.equal(rowInScope(rows[6], 'tools-center'), false);
assert.equal(rowInScope(rows[6], 'all'), true);
assert.equal(feedbackToolLabel(rows[0]), '分鏡提示詞生成');

const summary = summarizeFeedback(rows.filter((item) => rowInScope(item, 'tools-center')));
assert.equal(summary.pending, 3);
assert.equal(summary.urgent, 1);
assert.equal(summary.ratingCount, 3);
assert.equal(summary.up, 1);
assert.equal(summary.down, 1);
assert.equal(summary.satisfaction, satisfactionPercent(1, 1));
assert.equal(summary.resolved, 2);
const readdy = summary.tools.find((tool) => tool.subModuleId === 'readdy-framer');
assert.ok(readdy);
assert.equal(readdy.workbench, true);
assert.equal(readdy.satisfaction, null);
assert.equal(readdy.averageRating, 3);

const hiddenUps = filterFeedbackRows(rows, {
  scope: 'tools-center',
  toolKey: 'all',
  category: 'all',
  status: 'all',
  showPureUp: false,
});
assert.equal(hiddenUps.some((item) => item.id === 'up'), false);
assert.equal(hiddenUps.some((item) => item.id === 'down'), true);
assert.equal(hiddenUps.some((item) => item.id === 'website'), false);

const entries = formatContextEntries({
  model: 'gemini-2.5-pro',
  shot_count: 6,
  dissatisfaction_tags: ['語氣／港式用字不自然'],
  sub_tool: 'hk_tone',
});
assert.deepEqual(entries.map((entry) => entry.label), ['模型', '鏡頭數', '不滿意標籤', '子工具']);
assert.equal(entries[2]?.value, '語氣／港式用字不自然');
assert.equal(entries[3]?.value, '香港用字校對');

const since = feedbackSinceIso(30, Date.parse('2026-12-08T00:00:00.000Z'));
assert.equal(since, '2026-11-08T00:00:00.000Z');
assert.equal(feedbackSinceIso(null), null);

const dock = readFileSync(join(root, 'src/components/layout/AppLayout.tsx'), 'utf8');
const feedbackDock = readFileSync(join(root, 'src/components/feedback/FloatingFeedbackDock.tsx'), 'utf8');
const pointerDown = feedbackDock.slice(
  feedbackDock.indexOf('const onPointerDown'),
  feedbackDock.indexOf('const onPointerMove'),
);
const pointerMove = feedbackDock.slice(
  feedbackDock.indexOf('const onPointerMove'),
  feedbackDock.indexOf('const endDrag'),
);
assert.equal(pointerDown.includes('setPointerCapture'), false);
assert.match(pointerMove, /setPointerCapture/);
assert.match(feedbackDock, /onClick=\{\(\) => \{\s*if \(swallowClick\.current\)/);
const topNav = readFileSync(join(root, 'src/components/layout/TopNav.tsx'), 'utf8');
const website = readFileSync(join(root, 'src/components/website/WebsiteModule.tsx'), 'utf8');
assert.match(dock, /FloatingFeedbackDock/);
assert.doesNotMatch(dock, /WorkflowRatingNotice/);
assert.doesNotMatch(topNav, /SystemFeedbackButton/);
assert.doesNotMatch(website, /inviteWorkflowRating/);

console.log('system feedback checks passed');
