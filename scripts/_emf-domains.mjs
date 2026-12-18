import XLSX from 'xlsx';

const wb = XLSX.readFile('C:/Users/user/Downloads/emailmeform-forms.xlsx');
const rows = XLSX.utils.sheet_to_json(wb.Sheets['表單同網站'], { defval: '' });
const byDomain = new Map();
for (const row of rows) {
  const domain = String(row['網域'] || '').trim().toLowerCase();
  if (!domain) continue;
  const list = byDomain.get(domain) || [];
  list.push({
    form: row['表單名稱'],
    url: row['表單網址'],
    code: row['EmailMeForm編號'],
    site: row['網站名稱'],
    brand: row['品牌'],
  });
  byDomain.set(domain, list);
}
console.log('domains', byDomain.size, 'rows', rows.length);
for (const [domain, list] of byDomain) {
  const forms = [...new Set(list.map((item) => `${item.form} | ${item.code}`))].join(' || ');
  console.log(`${domain}\t${list[0].brand}\t${list[0].site}\t${forms}`);
}
