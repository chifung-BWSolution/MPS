/**
 * Newly synced active staff are the only people OTC sync adds to the allowlist.
 * Run: node scripts/run-new-active-allowlist-test.ts
 */
import assert from 'node:assert/strict';
import {
  pickAllowlistEmail,
  selectNewActiveSyncIds,
} from '../supabase/functions/_shared/newActiveAllowlist.ts';

const existing = new Set(['already-here']);

const selected = selectNewActiveSyncIds(
  [
    { otcStaffSyncId: 'already-here', status: 'active' },
    { otcStaffSyncId: 'new-inactive', status: 'inactive' },
    { otcStaffSyncId: 'new-active', status: 'active' },
    { otcStaffSyncId: '  new-active  ', status: 'active' },
    { otcStaffSyncId: 'new-active-2', status: 'active' },
    { otcStaffSyncId: '', status: 'active' },
  ],
  existing,
);

assert.deepEqual(selected, ['new-active', 'new-active-2']);

assert.equal(
  pickAllowlistEmail('Brand.Works@Gmail.com', 'other@example.com', new Set()),
  'brand.works@gmail.com',
);
assert.equal(
  pickAllowlistEmail('taken@example.com', 'free@example.com', new Set(['taken@example.com'])),
  'free@example.com',
);
assert.equal(
  pickAllowlistEmail('taken@example.com', 'taken@example.com', new Set(['taken@example.com'])),
  null,
);
assert.equal(pickAllowlistEmail('  ', null, new Set()), null);

console.log('new active allowlist: ok');
