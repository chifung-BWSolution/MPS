import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as icons from 'lucide-react';
import fs from 'node:fs';

const names = [
  'Wrench','Home','ChevronLeft','ChevronRight','Search','Bell','LogOut','LayoutDashboard','FileText','DollarSign','FolderKanban','Globe2','Megaphone','Video','Palette','Users','Truck','BarChart3','CreditCard','Settings','Code2','BookOpen',
  'Sparkles','Clock3','ArrowRight','ArrowUpRight','Globe','CalendarDays','Clapperboard','ScanLine','Image','Share2','Layers3','PenLine','FileCheck2','FileCode2','ScrollText','Mic2','Film','Wand2','Frame','Type','Play','Plus','Command','History','Zap','ChevronDown','SlidersHorizontal','CircleHelp'
];

const out = {};
for (const name of names) {
  const Comp = icons[name];
  if (!Comp) { console.error('missing', name); continue; }
  out[name] = renderToStaticMarkup(React.createElement(Comp, { size: 24, strokeWidth: 1.8, 'aria-hidden': 'true' }));
}
fs.writeFileSync('designs/tools-center-redesign/icons.json', JSON.stringify(out, null, 2));
console.log('wrote', Object.keys(out).length, 'icons');
