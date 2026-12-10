import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const icons = JSON.parse(fs.readFileSync(path.join(__dirname, 'icons.json'), 'utf8'));

function icon(name, cls = '') {
  const svg = icons[name];
  if (!svg) throw new Error(`Missing icon: ${name}`);
  return `<span class="icon ${cls}">${svg}</span>`;
}

const topNavItems = [
  ['LayoutDashboard', '工作總覽'],
  ['FileText', '工作匯報'],
  ['DollarSign', '市場項目'],
  ['Code2', '系統開發'],
  ['Globe2', '網站系統'],
  ['Megaphone', '行銷管理'],
  ['Video', '影片製作'],
  ['Palette', '平面設計'],
  ['Users', '藝人管理'],
  ['Wrench', '工具中心'],
  ['CreditCard', '會計財務'],
  ['Settings', '系統設定'],
];

const categories = [
  {
    id: 'website',
    name: '網站營運',
    icon: 'Globe2',
    color: '#3B82F6',
    soft: '#EFF6FF',
    desc: '由建站、上線到搜尋能見度，把網站營運收進同一條流程。',
    tools: [
      {
        title: 'Readdy → Framer 轉換',
        sub: '網站建置 · Framer',
        desc: '把 Readdy 版面轉成可維護的 Framer 頁面；分析、選頁、預覽與寫入一次完成。',
        icon: 'Frame',
        tint: 'blue',
        badge: 'live',
        updated: '12 月 8 日更新',
      },
      {
        title: 'ALT 助手',
        sub: 'SEO · 圖片優化',
        desc: '掃描網站圖片，生成 ALT 建議，經逐張核對後按站點與連接回填。',
        icon: 'ScanLine',
        tint: 'teal',
        badge: 'live',
        updated: '12 月 7 日更新',
      },
    ],
  },
  {
    id: 'marketing',
    name: '市場營銷',
    icon: 'Megaphone',
    color: '#F43F5E',
    soft: '#FFF1F2',
    desc: '從選題、文案到跨平台發佈，讓每一份內容更快到位。',
    tools: [
      {
        title: '社媒自動化營運',
        sub: '內容營運 · 排程發佈',
        desc: '從選題、排期到審批發佈，集中管理網站與社媒的內容待辦。',
        icon: 'Share2',
        tint: 'rose',
        badge: 'demo',
        updated: '12 月 7 日更新',
      },
      {
        title: 'AI跨平台一稿多發',
        sub: '社群文案 · 多平台',
        desc: '一份素材，同步產出 IG、FB、Threads、小紅書與 eDM 版本，字數與標籤一次到位。',
        icon: 'Layers3',
        tint: 'blue',
        badge: 'ai',
        updated: '12 月 6 日更新',
      },
      {
        title: 'AI文案工坊',
        sub: '廣告文案 · 香港用字',
        desc: '用多角度轉寫拆出廣告切角，或用港式語氣校對把文字改對。',
        icon: 'PenLine',
        tint: 'violet',
        badge: 'ai',
        updated: '12 月 5 日更新',
      },
    ],
  },
  {
    id: 'event',
    name: '活動策劃',
    icon: 'CalendarDays',
    color: '#F59E0B',
    soft: '#FFFBEB',
    desc: '把活動與開發報價拆得清楚，交得快、也算得準。',
    tools: [
      {
        title: '活動項目清單生成',
        sub: '活動報價 · BWL',
        desc: '整理 BWL 活動項目、價目表與 AI 拆項，輸出可直接交付的報價文件。',
        icon: 'FileCheck2',
        tint: 'amber',
        badge: 'live',
        updated: '12 月 3 日更新',
      },
      {
        title: '開發項目清單生成',
        sub: '開發報價 · BWT',
        desc: '把網站與系統開發項目收成清單，附成本明細與 PDF 報價。',
        icon: 'FileCode2',
        tint: 'cyan',
        badge: 'live',
        updated: '12 月 3 日更新',
      },
    ],
  },
  {
    id: 'video',
    name: '影片製作',
    icon: 'Clapperboard',
    color: '#8B5CF6',
    soft: '#F5F3FF',
    desc: '從腳本、分鏡到聲演提示詞，沿著創作流程往下走。',
    tools: [
      {
        title: '腳本分鏡生成',
        sub: '腳本 · 分鏡',
        desc: '把一段靈感展開成可修改的港式分鏡，確認後直接帶去拆鏡。',
        icon: 'ScrollText',
        tint: 'indigo',
        badge: 'new',
        updated: '12 月 8 日更新',
      },
      {
        title: '分鏡提示詞生成',
        sub: 'AI 影片 · 提示詞',
        desc: '把腳本拆成有序鏡頭，輸出可貼到影片模型的完整與精簡英文提示詞。',
        icon: 'Film',
        tint: 'violet',
        badge: 'new',
        updated: '12 月 4 日更新',
      },
      {
        title: '聲演提示詞生成',
        sub: '廣東話 · 聲演',
        desc: '為單人廣東話旁白加上 Eleven v3 聲演標籤，原句保持不變。',
        icon: 'Mic2',
        tint: 'rose',
        badge: 'new',
        updated: '12 月 4 日更新',
      },
    ],
  },
];

const statusMap = {
  new: { label: 'NEW', cls: 'is-new' },
  demo: { label: 'DEMO', cls: 'is-demo' },
  ai: { label: 'AI', cls: 'is-ai' },
  live: { label: '已上線', cls: 'is-live' },
};

function renderStatus(kind) {
  const s = statusMap[kind];
  return `<span class="status ${s.cls}">${kind === 'live' ? '<i></i>' : ''}${s.label}</span>`;
}

function renderTopNav() {
  return `
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">M</div>
      <span class="brand-name">行銷專案系統</span>
    </div>
    <nav class="topnav" aria-label="一級導航">
      ${topNavItems
        .map(
          ([ic, label]) => `
        <a class="topnav-item ${label === '工具中心' ? 'is-active' : ''}" href="#">
          ${icon(ic, 'topnav-icon')}
          <span>${label}</span>
        </a>`,
        )
        .join('')}
    </nav>
    <div class="top-actions">
      <div class="top-search">${icon('Search', 'top-search-icon')}<span>⌘K 搜尋</span></div>
      <button class="icon-button" type="button" aria-label="通知">
        ${icon('Bell')}
        <span class="notification-dot"></span>
      </button>
      <div class="top-user">
        <div class="avatar avatar-top">陳</div>
        <span>陳曉彤</span>
        <span class="role-chip">管理層</span>
      </div>
    </div>
  </header>`;
}

function renderSidebar(activeCategory) {
  return `
  <aside class="sidebar">
    <div class="side-head">
      <span class="side-module-icon">${icon('Wrench')}</span>
      <span class="side-title">工具中心</span>
    </div>

    <div class="side-home-wrap">
      <a class="back-home" href="#">${icon('Home')}<span>返回首頁</span></a>
    </div>

    <nav class="side-nav" aria-label="工具分類">
      ${categories
        .map(
          (cat) => `
        <a class="side-item ${activeCategory === cat.id ? 'is-active' : ''}" href="#">
          <span class="side-dot"></span>
          <span>${cat.name}</span>
        </a>`,
        )
        .join('')}
    </nav>

    <div class="side-spacer"></div>

    <div class="side-profile">
      <div class="avatar avatar-side">陳</div>
      <div class="profile-copy">
        <div class="profile-name">陳曉彤</div>
        <div class="profile-role">管理層</div>
      </div>
    </div>
    <button class="collapse-button" type="button">${icon('ChevronLeft')}<span>收起選單</span></button>
  </aside>`;
}

function renderCard(tool) {
  return `
  <a class="tool-card" href="#" aria-label="開啟 ${tool.title}">
    <div class="card-top">
      <div class="tool-icon tint-${tool.tint}">${icon(tool.icon)}</div>
      <div class="card-heading">
        <h3>${tool.title}</h3>
        <p>${tool.sub}</p>
      </div>
      ${renderStatus(tool.badge)}
    </div>
    <p class="card-desc">${tool.desc}</p>
    <div class="card-footer">
      <span class="updated">${icon('Clock3')}${tool.updated}</span>
      <span class="card-link">開啟工具 ${icon('ArrowRight')}</span>
    </div>
  </a>`;
}

function renderSection(cat, index) {
  return `
  <section class="tool-section" aria-labelledby="section-${cat.id}">
    <div class="section-head">
      <div class="section-title-group">
        <span class="section-dot" style="background:${cat.color}"></span>
        <h2 id="section-${cat.id}">${cat.name}</h2>
        <span class="section-count">${cat.tools.length} 個工具</span>
      </div>
      <p class="section-desc">${cat.desc}</p>
      <a class="section-link" href="#">查看全部 ${icon('ArrowRight')}</a>
    </div>
    <div class="tool-grid">
      ${cat.tools.map((tool) => renderCard(tool)).join('')}
    </div>
  </section>`;
}

function renderPageHeader({ category }) {
  const isCategory = Boolean(category);
  const title = isCategory ? category.name : '工具中心';
  // Category context is already carried by the active sidebar item and the H1;
  // keep the same single header pattern as every other module (no breadcrumb).
  const showBreadcrumb = false;
  const subtitle = isCategory
    ? category.desc
    : '10 個工具，4 個工作場景。由選題、製作到交付，在同一個工作台完成。';
  const categoryMeta = isCategory
    ? [
        `${category.tools.length} 個工具`,
        category.tools.some((t) => t.badge === 'new')
          ? `${category.tools.filter((t) => t.badge === 'new').length} 個新上架`
          : null,
        category.tools.some((t) => t.badge === 'ai')
          ? `${category.tools.filter((t) => t.badge === 'ai').length} 個 AI 工具`
          : null,
        category.tools.some((t) => t.badge === 'demo')
          ? `${category.tools.filter((t) => t.badge === 'demo').length} 個 Demo`
          : null,
        category.tools.every((t) => t.badge === 'live')
          ? `${category.tools.length} 個已上線`
          : null,
      ].filter(Boolean)
    : ['4 個分類', '10 個工具', '3 個新上架'];
  return `
  <div class="page-head">
    <div class="page-heading">
      ${isCategory && showBreadcrumb ? `<div class="breadcrumb"><a href="#">工具中心</a>${icon('ChevronRight')}<span>${category.name}</span></div>` : ''}
      <h1>${title}</h1>
      <p>${subtitle}</p>
      <div class="page-meta">
        ${categoryMeta
          .map(
            (item, index) =>
              `${index > 0 ? '<span class="meta-sep"></span>' : ''}<span>${item}</span>`,
          )
          .join('')}
      </div>
    </div>
    <div class="page-actions">
      <label class="search-field">
        ${icon('Search')}
        <input type="text" placeholder="${isCategory ? `搜尋${category.name}工具…` : '搜尋工具、用途或關鍵字…'}" aria-label="搜尋工具" />
      </label>
      <button class="filter-button" type="button">${icon('SlidersHorizontal')}<span>篩選</span></button>
    </div>
  </div>`;
}

const css = `
@font-face {
  font-family: "Space Grotesk";
  src: url("./assets/space-grotesk-400.ttf") format("truetype");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Space Grotesk";
  src: url("./assets/space-grotesk-500.ttf") format("truetype");
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Space Grotesk";
  src: url("./assets/space-grotesk-600.ttf") format("truetype");
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Space Grotesk";
  src: url("./assets/space-grotesk-700.ttf") format("truetype");
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}
:root {
  --ink: #0d1a2d;
  --muted: #64748b;
  --muted-2: #94a3b8;
  --border: rgba(13, 26, 45, 0.08);
  --border-strong: rgba(13, 26, 45, 0.14);
  --page: #f5f8fc;
  --teal: #0d9488;
  --teal-dark: #0f766e;
  --navy: #0d1a2d;
  --sidebar-w: 220px;
}
* { box-sizing: border-box; }
html { background: var(--page); }
body {
  margin: 0;
  background: var(--page);
  color: var(--ink);
  font-family: "Space Grotesk", "Microsoft JhengHei", sans-serif;
  font-size: 15px;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
a { color: inherit; text-decoration: none; }
button, input { font: inherit; }
button { color: inherit; }
.icon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
.icon svg { display: block; width: 100%; height: 100%; }

.app { width: 1600px; min-height: 100vh; margin: 0 auto; background: var(--page); }

/* Top navigation: same 48px dark bar and teal underline as the rest of the app. */
.topbar {
  height: 48px;
  background: var(--navy);
  display: flex;
  align-items: stretch;
  color: #fff;
  position: relative;
  z-index: 10;
  overflow: hidden;
}
.brand {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 19px;
  border-right: 1px solid rgba(255, 255, 255, 0.1);
}
.brand-mark {
  width: 28px;
  height: 28px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  background: var(--teal);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}
.brand-name { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; }
.topnav { display: flex; align-items: stretch; min-width: 0; flex: 1; overflow: hidden; padding: 0 3px; }
.topnav-item {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  color: rgba(255, 255, 255, 0.55);
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
  transition: color 0.18s ease;
}
.topnav-item:hover { color: rgba(255, 255, 255, 0.9); }
.topnav-item.is-active { color: #fff; }
.topnav-item.is-active::after {
  content: "";
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: #14b8a6;
}
.topnav-icon { width: 15px; height: 15px; opacity: 0.9; }
.topnav-item.is-active .topnav-icon { color: #5eead4; }
.top-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 14px;
  border-left: 1px solid rgba(255, 255, 255, 0.1);
}
.top-search {
  width: 118px;
  height: 27px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.4);
  font-size: 10px;
}
.top-search-icon { width: 12px; height: 12px; }
.icon-button {
  width: 27px;
  height: 27px;
  position: relative;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
}
.icon-button:hover { background: rgba(255, 255, 255, 0.08); }
.icon-button .icon { width: 15px; height: 15px; }
.notification-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #14b8a6;
  box-shadow: 0 0 0 2px var(--navy);
}
.top-user {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-left: 9px;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.8);
  font-size: 10.5px;
  white-space: nowrap;
}
.avatar {
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #ccfbf1;
  color: #0f766e;
  font-weight: 700;
}
.avatar-top { width: 24px; height: 24px; font-size: 9px; }
.role-chip {
  padding: 2px 5px;
  border-radius: 3px;
  background: rgba(20, 184, 166, 0.3);
  color: #99f6e4;
  font-size: 8px;
  font-weight: 500;
}

/* Sidebar: 220px, flat list, teal active state — same as every other module. */
.shell { display: flex; align-items: stretch; min-height: calc(100vh - 48px); }
.sidebar {
  width: var(--sidebar-w);
  flex: 0 0 var(--sidebar-w);
  min-height: calc(100vh - 48px);
  background: #fff;
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
}
.side-head {
  height: 50px;
  flex: 0 0 50px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 10px;
  border-bottom: 1px solid rgba(13, 26, 45, 0.06);
}
.side-module-icon { width: 18px; height: 18px; color: #0d9488; display: grid; place-items: center; }
.side-module-icon .icon { width: 18px; height: 18px; }
.side-title { font-size: 14px; font-weight: 600; }
.side-home-wrap { padding: 8px 8px 0; }
.back-home {
  height: 32px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  border-radius: 4px;
  color: var(--muted);
  font-size: 12px;
  transition: background 0.15s ease, color 0.15s ease;
}
.back-home:hover { color: #0d9488; background: #f0fdfa; }
.back-home .icon { width: 14px; height: 14px; }
.side-nav { padding: 12px 8px 0; display: flex; flex-direction: column; gap: 2px; }
.side-item {
  height: 32px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 4px;
  color: rgba(13, 26, 45, 0.7);
  font-size: 13px;
  font-weight: 500;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.side-item:hover { background: #f5f8fc; color: var(--ink); }
.side-dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(13, 26, 45, 0.2); flex: 0 0 auto; }
.side-item.is-active {
  background: #f0fdfa;
  color: #0f766e;
  border-color: #ccfbf1;
}
.side-item.is-active .side-dot { background: #14b8a6; }
.side-spacer { flex: 1; }
.side-profile {
  margin: 0 12px;
  padding: 12px 8px;
  border-top: 1px solid rgba(13, 26, 45, 0.06);
  display: flex;
  align-items: center;
  gap: 10px;
}
.avatar-side { width: 32px; height: 32px; font-size: 11px; flex: 0 0 auto; }
.profile-copy { min-width: 0; }
.profile-name { font-size: 13px; font-weight: 500; }
.profile-role { margin-top: 1px; font-size: 11px; color: var(--muted-2); }
.collapse-button {
  height: 32px;
  margin: 0 8px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}
.collapse-button:hover { background: #f5f8fc; }
.collapse-button .icon { width: 16px; height: 16px; }

/* Main content uses the same 24px page padding and 32/14 header as other pages. */
.main {
  flex: 1;
  min-width: 0;
  padding: 24px;
}
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 28px;
  min-height: 72px;
}
.page-heading { min-width: 0; }
.breadcrumb {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 7px;
  color: var(--muted-2);
  font-size: 11px;
}
.breadcrumb a { color: var(--muted); }
.breadcrumb a:hover { color: var(--teal-dark); }
.breadcrumb .icon { width: 11px; height: 11px; color: #b6c0cc; }
.page-head h1 {
  margin: 0;
  color: var(--ink);
  font-size: 32px;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: -0.025em;
}
.page-head p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.55;
}
.page-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 9px;
  color: var(--muted-2);
  font-size: 11px;
}
.meta-sep { width: 1px; height: 10px; background: var(--border-strong); }
.page-actions { display: flex; align-items: center; gap: 8px; padding-top: 28px; flex: 0 0 auto; }
.search-field {
  height: 34px;
  width: 286px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  background: #fff;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.search-field:focus-within { border-color: #5eead4; box-shadow: 0 0 0 2px rgba(20, 184, 166, 0.1); }
.search-field .icon { width: 14px; height: 14px; color: var(--muted-2); }
.search-field input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  font-size: 12.5px;
  color: var(--ink);
}
.search-field input::placeholder { color: var(--muted-2); }
.filter-button {
  height: 34px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 11px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: #fff;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.filter-button:hover { border-color: #5eead4; color: var(--teal-dark); }
.filter-button .icon { width: 13px; height: 13px; }

.tool-section { margin-top: 30px; }
.section-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.section-title-group { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.section-dot { width: 6px; height: 6px; border-radius: 50%; }
.section-title-group h2 {
  margin: 0;
  color: var(--ink);
  font-size: 18px;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: -0.02em;
  white-space: nowrap;
}
.section-count { color: var(--muted-2); font-size: 11px; white-space: nowrap; }
.section-desc {
  margin: 0;
  min-width: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.section-head::after {
  content: "";
  order: 3;
  height: 1px;
  flex: 1;
  background: rgba(13, 26, 45, 0.06);
}
.section-link {
  order: 4;
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  color: var(--teal-dark);
  font-size: 12px;
  font-weight: 500;
}
.section-link:hover { text-decoration: underline; }
.section-link .icon { width: 12px; height: 12px; }

.tool-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.tool-card {
  min-height: 204px;
  display: flex;
  flex-direction: column;
  padding: 18px 18px 0;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 6px;
  box-shadow: 0 2px 6px rgba(0, 20, 40, 0.05);
  transition: box-shadow 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
}
.tool-card:hover {
  border-color: rgba(13, 148, 136, 0.24);
  box-shadow: 0 4px 12px rgba(0, 20, 40, 0.1);
  transform: translateY(-1px);
}
.tool-card:active { transform: scale(0.997); }
.tool-card:focus-visible { outline: 2px solid rgba(13, 148, 136, 0.5); outline-offset: 2px; }
.card-top { display: flex; align-items: flex-start; gap: 11px; min-width: 0; }
.tool-icon {
  width: 40px;
  height: 40px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.tool-icon .icon { width: 19px; height: 19px; }
.tint-blue { background: #eff6ff; color: #2563eb; }
.tint-teal { background: #f0fdfa; color: #0d9488; }
.tint-rose { background: #fff1f2; color: #e11d48; }
.tint-violet { background: #f5f3ff; color: #7c3aed; }
.tint-amber { background: #fffbeb; color: #d97706; }
.tint-cyan { background: #ecfeff; color: #0891b2; }
.tint-indigo { background: #eef2ff; color: #4f46e5; }
.card-heading { min-width: 0; flex: 1; padding-top: 1px; }
.card-heading h3 {
  margin: 0;
  color: var(--ink);
  font-size: 15.5px;
  line-height: 1.35;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-heading p {
  margin: 2px 0 0;
  color: var(--muted-2);
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status {
  height: 19px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  font-size: 9.5px;
  line-height: 1;
  font-weight: 500;
  white-space: nowrap;
}
.status i { width: 4px; height: 4px; border-radius: 50%; background: #10b981; }
.status.is-new { color: #0f766e; background: #f0fdfa; border-color: #ccfbf1; }
.status.is-demo { color: #b45309; background: #fffbeb; border-color: #fde68a; }
.status.is-ai { color: #1d4ed8; background: #eff6ff; border-color: #dbeafe; }
.status.is-live { color: var(--muted); background: #f8fafc; border-color: #e8edf3; }
.card-desc {
  margin: 14px 0 15px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.64;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 41px;
}
.card-footer {
  margin-top: auto;
  min-height: 43px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid rgba(13, 26, 45, 0.07);
}
.updated { display: inline-flex; align-items: center; gap: 4px; color: var(--muted-2); font-size: 10.5px; white-space: nowrap; }
.updated .icon { width: 11px; height: 11px; }
.card-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--teal-dark);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.card-link .icon { width: 11px; height: 11px; transition: transform 0.15s ease; }
.tool-card:hover .card-link .icon { transform: translateX(2px); }

/* Category page */
.category-view .tool-section { margin-top: 30px; }
.category-note {
  margin-top: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}
.category-note a { color: var(--teal-dark); font-weight: 500; }
.category-note a:hover { text-decoration: underline; }
`;

function page(title, body, extraClass = '') {
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<div class="app ${extraClass}">
${body}
</div>
</body>
</html>`;
}

const overviewBody = `
${renderTopNav()}
<div class="shell">
  ${renderSidebar(null)}
  <main class="main">
    ${renderPageHeader({ category: null })}
    ${categories.map((cat, i) => renderSection(cat, i)).join('')}
  </main>
</div>`;

const marketing = categories.find((cat) => cat.id === 'marketing');
const categoryBody = `
${renderTopNav()}
<div class="shell">
  ${renderSidebar('marketing')}
  <main class="main category-view">
    ${renderPageHeader({ category: marketing })}
    <section class="tool-section" aria-labelledby="section-all">
      <div class="section-head">
        <div class="section-title-group">
          <span class="section-dot" style="background:${marketing.color}"></span>
          <h2 id="section-all">全部工具</h2>
          <span class="section-count">${marketing.tools.length} 個工具</span>
        </div>
        <p class="section-desc">此分類下的所有工具；點擊卡片即可開啟。</p>
      </div>
      <div class="tool-grid">
        ${marketing.tools.map((tool) => renderCard(tool)).join('')}
      </div>
    </section>
    <div class="category-note">
      ${icon('CircleHelp')}
      <span>找不到需要的工具？</span>
      <a href="#">提出工具需求</a>
    </div>
  </main>
</div>`;

fs.writeFileSync(path.join(__dirname, 'overview-system.html'), page('工具中心 · 系統一致版', overviewBody));
fs.writeFileSync(
  path.join(__dirname, 'category-system.html'),
  page('工具中心 · 系統一致分類頁', categoryBody, 'category-page'),
);

console.log('Built overview-system.html and category-system.html');
