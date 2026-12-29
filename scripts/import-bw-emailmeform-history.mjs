#!/usr/bin/env node
/**
 * Import BW EmailMeForm export rows used by 查詢統計.
 * Stores form id, entry number, date, and referrer only.
 *
 *   node scripts/import-bw-emailmeform-history.mjs "C:/Users/user/Downloads/BW-EmailMeForm-data.xlsx"
 */

import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const ROOT = path.resolve(import.meta.dirname, '..');
const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/import-bw-emailmeform-history.mjs <xlsx>');
  process.exit(1);
}

const FORM_ID_BY_NAME = {
  'School Project 香港學校工程及設計中心': 'RambKrjwDZcsadUF4',
  'School Project 香港學校工程及設計中心 - 網上報價': 'RambKrjwDZcsadUF4',
  '品牌設計及升級服務 - 網上報價查詢': '7Na37Rhruaf2v4',
  'Branding Works - Contact Form 網上查詢表格': 'Hizf4e6ej6TWdabSG1kswy',
  'Branding Works - Contact For': 'Hizf4e6ej6TWdabSG1kswy',
};

const MONTHS = {
  Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6,
  Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12,
};

function sqlText(value) {
  return `'${String(value ?? '').replace(/'/g, "''")}'`;
}

function parseSubmitted(raw) {
  const text = String(raw || '').trim();
  const match = /^([A-Za-z]{3}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/.exec(text);
  if (!match) return null;
  const month = MONTHS[match[1]];
  if (!month) return null;
  let hour = Number(match[4]) % 12;
  if (match[7] === 'PM') hour += 12;
  const day = String(match[2]).padStart(2, '0');
  const monthText = String(month).padStart(2, '0');
  const hourText = String(hour).padStart(2, '0');
  const stamp = `${match[3]}-${monthText}-${day} ${hourText}:${match[5]}:${match[6]}+08`;
  return { stamp, day: `${match[3]}-${monthText}-${day}` };
}

const workbook = XLSX.readFile(file);
const indexRows = XLSX.utils.sheet_to_json(workbook.Sheets['目錄'], { defval: '' });
const entries = [];
const skipped = [];

for (let i = 0; i < indexRows.length; i += 1) {
  const meta = indexRows[i];
  const sheetName = workbook.SheetNames[i + 1];
  const formName = String(meta['表單名稱'] || '').trim();
  const formId = String(meta['EmailMeForm編號'] || '').trim() || FORM_ID_BY_NAME[formName] || '';
  if (!/^[A-Za-z0-9]{4,80}$/.test(formId)) {
    skipped.push(`${formName || sheetName}: 沒有表格編號`);
    continue;
  }
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
  for (const row of rows) {
    const entry = String(row['Entry Number'] || '').trim();
    const created = String(row['Date Created'] || '').trim();
    if (!entry && !created) continue;
    const parsed = parseSubmitted(row['Date Created']);
    if (!/^[0-9]{1,12}$/.test(entry) || !parsed) {
      skipped.push(`${formName} #${entry || '?'}: 日期或編號不完整`);
      continue;
    }
    entries.push({
      formId,
      entry,
      formName,
      stamp: parsed.stamp,
      day: parsed.day,
      referrer: String(row['Referrer URL'] || '').trim(),
    });
  }
}

const unique = new Map();
for (const entry of entries) unique.set(`${entry.formId}:${entry.entry}`, entry);
const rows = [...unique.values()];

console.log(`準備匯入 ${rows.length} 筆，略過 ${skipped.length} 筆。`);
if (skipped.length) {
  for (const line of skipped.slice(0, 20)) console.log(`  ${line}`);
}

const batchSize = 200;
for (let offset = 0; offset < rows.length; offset += batchSize) {
  const batch = rows.slice(offset, offset + batchSize);
  const values = batch.map((row) => (
    `(${sqlText(row.formId)}, ${sqlText(row.entry)}, ${sqlText(row.formName)}, ${sqlText(row.stamp)}::timestamptz, ${sqlText(row.day)}::date, ${sqlText(row.referrer)})`
  )).join(',\n');
  const sql = `
insert into public.inquiry_emailmeform_entries
  (form_id, entry_number, form_name, submitted_at, submitted_on, referrer_url)
values
${values}
on conflict (form_id, entry_number) do update set
  form_name = excluded.form_name,
  submitted_at = excluded.submitted_at,
  submitted_on = excluded.submitted_on,
  referrer_url = excluded.referrer_url;
`;
  const sqlPath = path.join(ROOT, 'scripts', 'tmp-emf-import.sql');
  writeFileSync(sqlPath, sql, 'utf8');
  const result = spawnSync(process.execPath, ['scripts/content-run-sql.mjs', 'scripts/tmp-emf-import.sql'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  try { unlinkSync(sqlPath); } catch { /* ignore */ }
  if (result.status !== 0) process.exit(result.status || 1);
  console.log(`已寫入 ${Math.min(offset + batch.length, rows.length)} / ${rows.length}`);
}

console.log('匯入完成。');
