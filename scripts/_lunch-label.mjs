import fs from 'node:fs';

const file = process.env.TEMP + '/mps-shopify-themes/lunch/sections/gp-global-section-610301259861197527.liquid';
const text = fs.readFileSync(file, 'utf8');
const at = text.indexOf('dUbApVLX123dsi3DcTdm');
const slice = text.slice(at, at + 2500);
const labels = [...slice.matchAll(/aria-label="([^"]{0,120})"/g)].map((match) =>
  match[1].replace(/<[^>]+>/g, ''),
);
console.log(labels.join(' | ') || 'no label');
