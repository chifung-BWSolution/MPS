import XLSX from 'xlsx';

const shops = [
  ['foodchannels-kitchen.com', 'https://form.foodchannels-catering.com/inquiry/foodchannelskitchencom-105r'],
  ['foodchannels-catering.com', 'https://form.foodchannels-catering.com/inquiry/foodchannelscateringcom-sw6h'],
  ['hklunchbox.com', 'https://form.foodchannels-catering.com/inquiry/hklunchboxcom-0qxl'],
  ['hkpartyfood.com', 'https://form.foodchannels-catering.com/inquiry/hkpartyfoodcom-7t9n'],
  ['bwoffice.asia', 'https://form.bwdesign.asia/inquiry/bwofficeasia-wc7b'],
];

for (const [host] of shops) {
  const html = await fetch(`https://${host}/?t=${Date.now()}`, {
    headers: { 'cache-control': 'no-cache' },
  }).then((res) => res.text());
  const old = [...html.matchAll(/emailmeform\.com\/builder\/form\/([A-Za-z0-9]+)/g)].map((m) => m[1]);
  const neu = [...html.matchAll(/\/inquiry\/([a-z0-9-]+)/g)].map((m) => m[1]);
  const labels = [...html.matchAll(/aria-label="([^"]{0,80})"[^>]*href="https:\/\/www\.emailmeform[^"]*/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, ''),
  );
  console.log(host);
  console.log('  old', [...new Set(old)].join(', ') || 'none');
  console.log('  new', [...new Set(neu)].join(', ') || 'none');
  console.log('  old-buttons', [...new Set(labels)].join(' | ') || 'none');
}

const wb = XLSX.readFile('C:/Users/user/Downloads/emailmeform-forms.xlsx');
const rows = XLSX.utils.sheet_to_json(wb.Sheets['表單同網站'], { defval: '' });
const shopHosts = new Set(shops.map(([host]) => host));
const byHost = new Map();
for (const row of rows) {
  const host = String(row['網域'] || '').trim().toLowerCase().replace(/^www\./, '');
  if (!host) continue;
  if (!byHost.has(host)) byHost.set(host, []);
  byHost.get(host).push(String(row['表單名稱'] || '').trim());
}
console.log('--- domains', byHost.size);
for (const [host, names] of byHost) {
  console.log((shopHosts.has(host) ? 'SHOP' : 'OTHER') + '\t' + host + '\t' + names.filter(Boolean).join(' / '));
}
