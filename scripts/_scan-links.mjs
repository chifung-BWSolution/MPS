const url = process.argv[2];
const data = await fetch(url, { headers: { 'cache-control': 'no-cache' } }).then((res) => res.text());
const re = /https?:\/\/[^"'>\s]*(?:emailmeform|inquiry\/)[^"'>\s]*/g;
let match;
let n = 0;
while ((match = re.exec(data))) {
  n += 1;
  const start = Math.max(0, match.index - 140);
  const snippet = data.slice(start, match.index + match[0].length).replace(/\s+/g, ' ');
  console.log(n, snippet.slice(-220));
}
if (!n) console.log('none');
