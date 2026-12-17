import fs from 'node:fs';
import XLSX from 'xlsx';

const raw = fs.readFileSync('C:/Users/user/.grok/agent-host-daemon/projects/C-Users-user-cursor-project-MPS/agent-tools/b0d0fe36-acfc-41b5-8436-3df5c03c7fba.txt', 'utf8');
const start = raw.indexOf('{');
const end = raw.lastIndexOf('}');
const parsed = JSON.parse(raw.slice(start, end + 1));
const rows = parsed.rows;

const wb = XLSX.readFile('C:/Users/user/Downloads/emailmeform-forms.xlsx');
const excel = XLSX.utils.sheet_to_json(wb.Sheets['表單同網站'], { defval: '' });

const byHost = new Map();
for (const row of rows) {
  const host = String(row.host || '').replace(/^www\./, '');
  if (!host) continue;
  const list = byHost.get(host) || [];
  list.push(row);
  byHost.set(host, list);
}

const shopify = [];
const other = [];
const missing = [];
for (const item of excel) {
  const host = String(item['網域'] || '').trim().toLowerCase().replace(/^www\./, '');
  const matches = byHost.get(host) || [];
  const platform = matches[0]?.platform || '';
  const forms = matches
    .filter((row) => row.slug)
    .map((row) => ({
      name: row.form_name,
      url: row.public_host && row.slug ? `https://${row.public_host}/inquiry/${row.slug}` : '',
      department: row.department,
    }));
  const record = {
    host,
    site: item['網站名稱'],
    brand: item['品牌'],
    oldForm: item['表單名稱'],
    oldUrl: item['表單網址'],
    platform: platform || '找不到網站',
    newForms: forms,
  };
  if (!matches.length) missing.push(record);
  else if (String(platform).toLowerCase() === 'shopify') shopify.push(record);
  else other.push(record);
}

function brief(list) {
  console.log(list.map((item) => `${item.host}\t${item.platform}\t${item.oldForm}\t${item.newForms.map((form) => form.url).join(' | ') || 'NO NEW LINK'}`).join('\n'));
}
console.log('SHOPIFY', shopify.length);
brief(shopify);
console.log('\nOTHER', other.length);
brief(other);
console.log('\nMISSING', missing.length);
brief(missing);
