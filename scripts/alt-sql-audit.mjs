/**
 * ALT Pilot · migration 靜態安全審查（v1 + v2）
 *
 * 這不是 SQL 執行器；它負責在 push 前攔住「不該出現的破壞性語句」，
 * 並確認必要物件數量，作為上線 Gate 的一部分。
 *
 * 執行：
 *   node scripts/alt-sql-audit.mjs
 *
 * v2 允許的唯一破壞性語句是「移除 alt_suggestions 舊的 UNIQUE(run_id, image_url)」，
 * 因為 PRD §5 明確要求改成可表達多實例的唯一鍵；腳本會額外確認它被寫在
 * pg_constraint 迴圈內、只針對 public.alt_suggestions。
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const V1 = 'supabase/migrations/20261125183000_alt_pilot.sql';
const V2 = 'supabase/migrations/20261204190000_alt_pilot_v2_sync.sql';

function stripComments(raw) {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
}

const failures = [];

// ---------------------------------------------------------------- v1
const v1File = resolve(V1);
if (!existsSync(v1File)) {
  failures.push(`missing ${V1}`);
} else {
  const sql = stripComments(readFileSync(v1File, 'utf8'));
  const forbidden = [
    { name: 'DROP TABLE', pattern: /\bdrop\s+table\b/i },
    { name: 'DROP COLUMN', pattern: /\bdrop\s+column\b/i },
    { name: 'ALTER COLUMN TYPE', pattern: /\balter\s+column\b[\s\S]{0,80}?\btype\b/i },
    { name: 'DELETE FROM', pattern: /\bdelete\s+from\b/i },
    { name: 'TRUNCATE', pattern: /\btruncate\b/i },
    {
      name: 'UPDATE without WHERE',
      pattern: /\bupdate\s+(?!on\b|of\b|set\b)[a-z_][a-z0-9_]*\b(?![\s\S]{0,200}?\bwhere\b)/i,
    },
    { name: 'DROP POLICY', pattern: /\bdrop\s+policy\b/i },
    { name: 'ALTER POLICY', pattern: /\balter\s+policy\b/i },
    { name: 'pg_cron schedule', pattern: /\bcron\.(schedule|unschedule)\b/i },
  ];
  for (const hit of forbidden.filter((item) => item.pattern.test(sql))) {
    failures.push(`v1: forbidden statement: ${hit.name}`);
  }

  const counts = {
    createTables: (sql.match(/\bcreate\s+table\s+if\s+not\s+exists\s+public\.alt_/gi) || []).length,
    createPolicies: (sql.match(/\bcreate\s+policy\b/gi) || []).length,
    enableRls: (sql.match(/\balter\s+table\s+public\.alt_[a-z_]+\s+enable\s+row\s+level\s+security/gi) || []).length,
    createTriggers: (sql.match(/create\s+trigger/gi) || []).length,
    revokeAnon: (sql.match(/\brevoke\s+all\s+on\s+public\.alt_[a-z_]+\s+from\s+anon\b/gi) || []).length,
    revokeAllAuthenticated:
      (sql.match(/\brevoke\s+all\s+on\s+public\.alt_runs[\s\S]{0,300}?from\s+authenticated\b/gi) || []).length,
    grantDeleteToAuthenticated:
      (sql.match(/\bgrant\b[^;]*\bdelete\b[^;]*\bto\s+authenticated\b/gi) || []).length,
    settingsSeed: (sql.match(/\binsert\s+into\s+public\.alt_settings\b/gi) || []).length,
    settingsConflict: (sql.match(/\bon\s+conflict\s*\(id\)\s+do\s+nothing\b/gi) || []).length,
  };
  const expected = {
    createTables: 4,
    createPolicies: 8,
    enableRls: 4,
    createTriggers: 3,
    revokeAnon: 4,
    revokeAllAuthenticated: 1,
    grantDeleteToAuthenticated: 0,
    settingsSeed: 1,
    settingsConflict: 1,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (counts[key] !== value) failures.push(`v1 ${key}: expected ${value}, got ${counts[key]}`);
  }
  if (!/references\s+public\.webandsystem_list/i.test(sql)) failures.push('v1: missing FK to webandsystem_list');
  if (!/references\s+public\.users/i.test(sql)) failures.push('v1: missing FK to users');
  console.log('v1 audit', JSON.stringify(counts));
}

// ---------------------------------------------------------------- v2
const v2File = resolve(V2);
if (!existsSync(v2File)) {
  failures.push(`missing ${V2}`);
} else {
  const raw = readFileSync(v2File, 'utf8');
  const sql = stripComments(raw);

  const forbiddenV2 = [
    { name: 'DROP TABLE', pattern: /\bdrop\s+table\b/i },
    { name: 'DROP COLUMN', pattern: /\bdrop\s+column\b/i },
    { name: 'ALTER COLUMN TYPE', pattern: /\balter\s+column\b[\s\S]{0,80}?\btype\b/i },
    { name: 'DELETE FROM', pattern: /\bdelete\s+from\b/i },
    { name: 'TRUNCATE', pattern: /\btruncate\b/i },
    { name: 'DROP POLICY', pattern: /\bdrop\s+policy\b/i },
    { name: 'ALTER POLICY', pattern: /\balter\s+policy\b/i },
    { name: 'pg_cron schedule', pattern: /\bcron\.(schedule|unschedule)\b/i },
  ];
  for (const hit of forbiddenV2.filter((item) => item.pattern.test(sql))) {
    failures.push(`v2: forbidden statement: ${hit.name}`);
  }

  // UPDATE 必須帶 WHERE（alt_settings 的 40 → 300 修正）
  const updates = sql.match(/\bupdate\s+public\.[a-z_]+/gi) || [];
  for (const statement of updates) {
    if (!/\bwhere\b/i.test(sql.slice(sql.indexOf(statement)))) {
      failures.push(`v2: UPDATE without WHERE (${statement})`);
    }
  }

  // DROP CONSTRAINT 只允許 3 個：
  //   1. 已知名稱的 alt_suggestions 舊唯一鍵
  //   2. pg_constraint 迴圈的保險
  //   3. 放寬 alt_settings.max_images_per_run 的 1–200 CHECK（改成 1–500）
  const dropConstraints = (sql.match(/\bdrop\s+constraint\b/gi) || []).length;
  if (dropConstraints > 3) {
    failures.push(`v2: too many DROP CONSTRAINT (${dropConstraints})`);
  }
  if (dropConstraints >= 1) {
    if (!/drop\s+constraint\s+if\s+exists\s+alt_suggestions_run_id_image_url_key/i.test(sql)) {
      failures.push('v2: missing guarded drop of alt_suggestions_run_id_image_url_key');
    }
    if (!/'public\.alt_suggestions'::regclass/.test(sql)) {
      failures.push('v2: DROP CONSTRAINT is not scoped to public.alt_suggestions');
    }
    if (!/from\s+pg_constraint/i.test(sql)) {
      failures.push('v2: DROP CONSTRAINT is not guarded by pg_constraint lookup');
    }
    if (!/alt_settings_max_images_per_run_check/i.test(sql)) {
      failures.push('v2: missing guarded drop of alt_settings max_images_per_run check');
    }
    if (!/'public\.alt_settings'::regclass/.test(sql)) {
      failures.push('v2: alt_settings constraint change is not scoped to public.alt_settings');
    }
  }

  const counts = {
    createTables: (sql.match(/\bcreate\s+table\s+if\s+not\s+exists\s+public\.alt_/gi) || []).length,
    addColumns: (sql.match(/\balter\s+table\s+public\.alt_[a-z_]+\s+add\s+column\s+if\s+not\s+exists/gi) || []).length,
    createPolicies: (sql.match(/\bcreate\s+policy\b/gi) || []).length,
    enableRls: (sql.match(/\balter\s+table\s+public\.alt_[a-z_]+\s+enable\s+row\s+level\s+security/gi) || []).length,
    createTriggers: (sql.match(/create\s+trigger/gi) || []).length,
    revokeAnon: (sql.match(/\brevoke\s+all\s+on\s+public\.alt_[a-z_]+\s+from\s+anon\b/gi) || []).length,
    grantDeleteToAuthenticated:
      (sql.match(/\bgrant\b[^;]*\bdelete\b[^;]*\bto\s+authenticated\b/gi) || []).length,
    uniqueInstanceIndex:
      (sql.match(/create\s+unique\s+index\s+if\s+not\s+exists\s+alt_suggestions_run_image_key_idx/gi) || []).length,
    settingsBump: (sql.match(/max_images_per_run\s*=\s*300/gi) || []).length,
  };
  const expected = {
    createTables: 3,
    createPolicies: 3,
    enableRls: 3,
    createTriggers: 3,
    revokeAnon: 3,
    grantDeleteToAuthenticated: 0,
    uniqueInstanceIndex: 1,
    settingsBump: 1,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (counts[key] !== value) failures.push(`v2 ${key}: expected ${value}, got ${counts[key]}`);
  }
  if (counts.addColumns < 25) {
    failures.push(`v2 addColumns: expected >= 25, got ${counts.addColumns}`);
  }
  if (!/references\s+public\.alt_runs/i.test(sql)) failures.push('v2: missing FK to alt_runs');
  if (!/references\s+public\.alt_suggestions/i.test(sql)) failures.push('v2: missing FK to alt_suggestions');
  if (!/references\s+public\.users/i.test(sql)) failures.push('v2: missing FK to users');
  if (!/\bis\s+not\s+null\b/i.test(sql) && !/where image_key is null/i.test(sql)) {
    failures.push('v2: legacy image_key backfill not found');
  }
  console.log('v2 audit', JSON.stringify(counts));
}

if (failures.length > 0) {
  console.error(`ALT Pilot SQL audit failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('\nALT Pilot SQL audit passed');
