import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  defaultNotificationSetting,
  describeNotificationSchedule,
  EMPTY_NOTIFICATION_FILTERS,
  notificationCron,
  notificationMatchesFilters,
  resolveNotificationTargets,
  SYSTEM_NOTIFICATION_IDS,
} from '../src/lib/systemNotificationSettings.ts';

await register('./node-src-alias.mjs', import.meta.url);
const { buildSystemNotificationCatalog } = await import('../src/lib/systemNotifications.ts');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const docs = buildSystemNotificationCatalog();
assert.deepEqual(docs.map((doc) => doc.id).sort(), [...SYSTEM_NOTIFICATION_IDS].sort());

const receivables = defaultNotificationSetting('receivables-alert');
assert.equal(receivables.cadence, 'weekly');
assert.equal(receivables.sendTime, '09:00');
assert.equal(notificationCron(receivables), '0 1 * * 1');
assert.match(describeNotificationSchedule(receivables), /每週一 09:00/);

const progress = defaultNotificationSetting('project-progress-digest');
assert.equal(notificationCron(progress), '0 0 * * 1,2,3,4,5');

const disabled = resolveNotificationTargets({ ...receivables, enabled: false });
assert.equal(disabled.skip, true);

const listed = resolveNotificationTargets(receivables);
assert.equal(listed.skip, false);
assert.ok(listed.to.includes('angel.kaffa@gmail.com'));
assert.ok(listed.bcc.includes('brandingworks.online@gmail.com'));
assert.ok(docs.every((doc) => doc.bcc.includes('brandingworks.online@gmail.com')));

const dynamic = resolveNotificationTargets(
  { ...defaultNotificationSetting('day-report-question'), recipients: ['extra@example.com'] },
  ['pm@example.com'],
);
assert.deepEqual(dynamic.to.sort(), ['extra@example.com', 'pm@example.com']);

const customer = resolveNotificationTargets(
  { ...defaultNotificationSetting('quote-completed'), recipients: ['staff@example.com'] },
  ['client@example.com'],
);
assert.deepEqual(customer.to, ['client@example.com']);
assert.ok(customer.bcc.includes('staff@example.com'));
assert.ok(customer.bcc.includes('brandingworks.online@gmail.com'));

const quoteDoc = docs.find((doc) => doc.id === 'quote-completed');
assert.ok(quoteDoc);
assert.equal(
  notificationMatchesFilters(quoteDoc, defaultNotificationSetting('quote-completed'), {
    ...EMPTY_NOTIFICATION_FILTERS,
    audience: 'customer',
    cadence: 'event',
  }),
  true,
);
assert.equal(
  notificationMatchesFilters(quoteDoc, defaultNotificationSetting('quote-completed'), {
    ...EMPTY_NOTIFICATION_FILTERS,
    query: '應收',
  }),
  false,
);

const migration = read('supabase/migrations/20261229143000_system_notification_settings.sql');
assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /is_mps_settings_admin/);
assert.match(migration, /REVOKE ALL ON TABLE public.system_notification_settings FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public.reschedule_system_notification/);
assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public.reschedule_system_notification\(text, text\) TO authenticated/);

const mailFn = read('supabase/functions/system-notification-mail/index.ts');
assert.match(mailFn, /is_mps_settings_admin/);
assert.match(mailFn, /body\.action !== "test"/);
assert.match(read('supabase/config.toml'), /\[functions\.system-notification-mail\]/);
assert.match(read('supabase/migrations/20261229151000_system_notification_bcc.sql'), /brandingworks\.online@gmail\.com/);
assert.match(read('supabase/functions/_shared/fcc-asana-digest-send.ts'), /SYSTEM_NOTIFICATION_BCC/);

console.log('system notification settings checks passed');
