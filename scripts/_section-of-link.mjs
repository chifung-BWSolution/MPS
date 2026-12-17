const url = process.argv[2];
const needle = process.argv[3] || 'emailmeform';
const data = await fetch(url, { headers: { 'cache-control': 'no-cache' } }).then((res) => res.text());
let from = 0;
while (true) {
  const at = data.indexOf(needle, from);
  if (at < 0) break;
  const before = data.slice(Math.max(0, at - 4000), at);
  const ids = [...before.matchAll(/id="(shopify-section-[^"]+)"/g)].map((match) => match[1]);
  console.log(ids.at(-1) || 'no-section', data.slice(at, at + 90).replace(/\s+/g, ' '));
  from = at + needle.length;
}
