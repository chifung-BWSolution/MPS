import fs from 'node:fs';
import XLSX from 'xlsx';

const raw = fs.readFileSync('C:/Users/user/.grok/agent-host-daemon/projects/C-Users-user-cursor-project-MPS/agent-tools/b0d0fe36-acfc-41b5-8436-3df5c03c7fba.txt', 'utf8');
const parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
const hosts = new Set(['foodchannels-kitchen.com','foodchannels-catering.com','bwoffice.asia','hklunchbox.com','hkpartyfood.com','hkfoodcatering.com','attitude-beauty.com','attitude-laser.com','attitude-hairless.com']);
for (const row of parsed.rows) {
  const host = String(row.host || '').replace(/^www\./, '');
  if (!hosts.has(host)) continue;
  if (!row.slug && !row.form_name) continue;
  console.log([host, row.platform, row.form_name, row.department, row.slug ? `https://${row.public_host}/inquiry/${row.slug}` : ''].join('\t'));
}
console.log('--- excel ---');
const wb = XLSX.readFile('C:/Users/user/Downloads/emailmeform-forms.xlsx');
for (const item of XLSX.utils.sheet_to_json(wb.Sheets['表單同網站'], { defval: '' })) {
  const host = String(item['網域'] || '').trim().toLowerCase();
  if (!hosts.has(host)) continue;
  console.log([host, item['表單名稱'], item['表單網址'], item['EmailMeForm編號']].join('\t'));
}
