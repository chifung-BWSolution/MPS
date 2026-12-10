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
    color: '#3B6FF5',
    bg: '#EEF4FF',
    desc: '由建站、上線到搜尋能見度，把網站營運收進同一條流程。',
    tools: [
      {
        title: 'Readdy → Framer 轉換',
        sub: '網站建置 · Framer',
        desc: '把 Readdy 版面轉成可維護的 Framer 頁面；分析、選頁、預覽與寫入一次完成。',
        icon: 'Frame',
        color: '#F97316',
        bg: '#FFF4E8',
        badge: 'live',
        updated: '12 月 8 日更新',
        used: '上次使用 2 天前',
      },
      {
        title: 'ALT 助手',
        sub: 'SEO · 圖片優化',
        desc: '掃描網站圖片，生成 ALT 建議，經逐張核對後按站點與連接回填。',
        icon: 'ScanLine',
        color: '#059669',
        bg: '#ECFDF5',
        badge: 'live',
        updated: '12 月 7 日更新',
        used: '今天使用過',
      },
    ],
  },
  {
    id: 'marketing',
    name: '市場營銷',
    icon: 'Megaphone',
    color: '#EC4899',
    bg: '#FDF2F8',
    desc: '從選題、文案到跨平台發佈，讓每一份內容更快到位。',
    tools: [
      {
        title: '社媒自動化營運',
        sub: '內容營運 · 排程發佈',
        desc: '從選題、排期到審批發佈，集中管理網站與社媒的內容待辦。',
        icon: 'Share2',
        color: '#DB2777',
        bg: '#FDF2F8',
        badge: 'demo',
        updated: '12 月 7 日更新',
        used: '昨天使用過',
      },
      {
        title: 'AI跨平台一稿多發',
        sub: '社群文案 · 多平台',
        desc: '一份素材，同步產出 IG、FB、Threads、小紅書與 eDM 版本，字數與標籤一次到位。',
        icon: 'Layers3',
        color: '#2563EB',
        bg: '#EFF6FF',
        badge: 'ai',
        updated: '12 月 6 日更新',
        used: '上次使用 3 天前',
      },
      {
        title: 'AI文案工坊',
        sub: '廣告文案 · 香港用字',
        desc: '用多角度轉寫拆出廣告切角，或用港式語氣校對把文字改對。',
        icon: 'PenLine',
        color: '#7C3AED',
        bg: '#F5F3FF',
        badge: 'ai',
        updated: '12 月 5 日更新',
        used: '今天使用過',
      },
    ],
  },
  {
    id: 'event',
    name: '活動策劃',
    icon: 'CalendarDays',
    color: '#D97706',
    bg: '#FFF7E6',
    desc: '把活動與開發報價拆得清楚，交得快、也算得準。',
    tools: [
      {
        title: '活動項目清單生成',
        sub: '活動報價 · BWL',
        desc: '整理 BWL 活動項目、價目表與 AI 拆項，輸出可直接交付的報價文件。',
        icon: 'FileCheck2',
        color: '#D97706',
        bg: '#FFFBEB',
        badge: 'live',
        updated: '12 月 3 日更新',
        used: '上週使用過',
      },
      {
        title: '開發項目清單生成',
        sub: '開發報價 · BWT',
        desc: '把網站與系統開發項目收成清單，附成本明細與 PDF 報價。',
        icon: 'FileCode2',
        color: '#0891B2',
        bg: '#ECFEFF',
        badge: 'live',
        updated: '12 月 3 日更新',
        used: '尚未使用',
      },
    ],
  },
  {
    id: 'video',
    name: '影片製作',
    icon: 'Clapperboard',
    color: '#7C3AED',
    bg: '#F5F3FF',
    desc: '從腳本、分鏡到聲演提示詞，沿著創作流程往下走。',
    tools: [
      {
        title: '腳本分鏡生成',
        sub: '腳本 · 分鏡',
        desc: '把一段靈感展開成可修改的港式分鏡，確認後直接帶去拆鏡。',
        icon: 'ScrollText',
        color: '#6366F1',
        bg: '#EEF2FF',
        badge: 'new',
        updated: '12 月 8 日更新',
        used: '今天使用過',
      },
      {
        title: '分鏡提示詞生成',
        sub: 'AI 影片 · 提示詞',
        desc: '把腳本拆成有序鏡頭，輸出可貼到影片模型的完整與精簡英文提示詞。',
        icon: 'Film',
        color: '#9333EA',
        bg: '#FAF5FF',
        badge: 'new',
        updated: '12 月 4 日更新',
        used: '昨天使用過',
      },
      {
        title: '聲演提示詞生成',
        sub: '廣東話 · 聲演',
        desc: '為單人廣東話旁白加上 Eleven v3 聲演標籤，原句保持不變。',
        icon: 'Mic2',
        color: '#E11D48',
        bg: '#FFF1F2',
        badge: 'new',
        updated: '12 月 4 日更新',
        used: '尚未使用',
      },
    ],
  },
];

const badgeMap = {
  new: { label: 'NEW', icon: 'Sparkles', tone: 'new' },
  demo: { label: 'DEMO', icon: null, tone: 'demo' },
  ai: { label: 'AI', icon: null, tone: 'ai' },
  live: { label: '已上線', icon: null, tone: 'live' },
};

function renderBadge(kind) {
  const b = badgeMap[kind];
  return `<span class="badge badge-${b.tone}">${b.icon ? icon(b.icon, 'badge-icon') : ''}${
    b.tone === 'live' ? '<span class="live-dot"></span>' : ''
  }${b.label}</span>`;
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
    <div class="side-head ${activeCategory ? '' : 'is-overview'}">
      <div class="side-mark">${icon('Wrench')}</div>
      <div class="side-heading">
        <div class="side-title">工具中心</div>
        <div class="side-sub">10 個工具 · 4 個分類</div>
      </div>
    </div>

    <a class="back-home" href="#">${icon('Home', 'back-icon')}<span>返回首頁</span></a>

    <div class="nav-label">工具分類</div>
    <nav class="side-nav" aria-label="工具分類">
      ${categories
        .map(
          (cat) => `
        <a class="side-item ${activeCategory === cat.id ? 'is-active' : ''}" href="#">
          <span class="side-dot"></span>
          <span class="side-label">${cat.name}</span>
          <span class="side-count">${cat.tools.length}</span>
        </a>`,
        )
        .join('')}
    </nav>

    <div class="side-tip">
      <div class="side-tip-icon">${icon('CircleHelp')}</div>
      <div>
        <div class="side-tip-title">找不到需要的工具？</div>
        <a class="side-tip-link" href="#">提出需求 ${icon('ArrowRight')}</a>
      </div>
    </div>

    <div class="side-spacer"></div>

    <div class="side-profile">
      <div class="avatar avatar-side">陳</div>
      <div class="profile-copy">
        <div class="profile-name">陳曉彤</div>
        <div class="profile-role">管理層</div>
      </div>
      ${icon('ChevronDown', 'profile-chevron')}
    </div>
    <button class="collapse-button" type="button">${icon('ChevronLeft')}<span>收起選單</span></button>
  </aside>`;
}

function renderCard(tool, index) {
  const delay = Math.min(index, 8) * 30;
  return `
  <a class="tool-card" href="#" style="--enter-delay:${delay}ms" aria-label="開啟 ${tool.title}">
    <div class="card-topline">
      <div>${renderBadge(tool.badge)}</div>
      <span class="updated">${icon('Clock3', 'meta-icon')}${tool.updated}</span>
    </div>
    <div class="card-identity">
      <div class="tool-icon" style="--tool-color:${tool.color};--tool-bg:${tool.bg}">
        ${icon(tool.icon)}
      </div>
      <div class="card-headings">
        <h3>${tool.title}</h3>
        <p>${tool.sub}</p>
      </div>
    </div>
    <p class="card-desc">${tool.desc}</p>
    <div class="card-footer">
      <span class="last-used ${tool.used === '尚未使用' ? 'is-unused' : ''}">
        ${icon('History', 'meta-icon')}${tool.used}
      </span>
      <span class="card-link">開啟工具 ${icon('ArrowRight', 'link-arrow')}</span>
    </div>
  </a>`;
}

function renderSection(cat, sectionIndex) {
  return `
  <section class="tool-section" aria-labelledby="section-${cat.id}">
    <div class="section-head">
      <div class="section-icon" style="--cat-color:${cat.color};--cat-bg:${cat.bg}">
        ${icon(cat.icon)}
      </div>
      <div class="section-copy">
        <div class="section-title-row">
          <h2 id="section-${cat.id}">${cat.name}</h2>
          <span class="section-count">${cat.tools.length} 個工具</span>
        </div>
        <p>${cat.desc}</p>
      </div>
      <div class="section-rule"></div>
      <a class="section-link" href="#" aria-label="查看 ${cat.name} 分類">
        查看分類 ${icon('ArrowRight')}
      </a>
    </div>
    <div class="tool-grid">
      ${cat.tools.map((tool, i) => renderCard(tool, sectionIndex * 4 + i)).join('')}
    </div>
  </section>`;
}

function renderHero(kind, activeCategory) {
  const isCategory = Boolean(activeCategory);
  const cat = categories.find((item) => item.id === activeCategory);
  const title = isCategory ? cat.name : '工具中心';
  const subtitle = isCategory
    ? cat.desc
    : '10 個工具，4 個工作場景。由選題、製作到交付，在同一個工作台完成。';

  return `
  <div class="hero ${isCategory ? 'hero-category' : ''}">
    <div class="hero-main">
      ${
        isCategory
          ? `<div class="breadcrumb"><a href="#">工具中心</a>${icon('ChevronRight')}<span>${cat.name}</span></div>`
          : `<div class="eyebrow"><span class="eyebrow-line"></span>工具總覽</div>`
      }
      <h1>
        <span class="title-mark ${isCategory ? 'is-category' : ''}" style="${
          isCategory ? `--cat-color:${cat.color};--cat-bg:${cat.bg}` : ''
        }">
          ${icon(isCategory ? cat.icon : 'Sparkles')}
        </span>
        ${title}
      </h1>
      <p class="hero-sub">${subtitle}</p>
      <div class="hero-meta">
        ${
          isCategory
            ? `<span><b>${cat.tools.length}</b> 個工具</span><span class="meta-sep"></span><span class="meta-updated">${icon(
                'Clock3',
                'meta-icon',
              )}12 月 9 日更新</span>`
            : `<span><b>4</b> 個分類</span><span class="meta-sep"></span><span><b>10</b> 個工具</span><span class="meta-sep"></span><span class="meta-new">${icon(
                'Sparkles',
                'meta-icon',
              )}3 個新上架</span>`
        }
      </div>
    </div>
    <div class="hero-actions">
      <label class="search-field">
        ${icon('Search', 'search-icon')}
        <input type="text" placeholder="搜尋工具、用途或關鍵字…" aria-label="搜尋工具" />
        <kbd>⌘ K</kbd>
      </label>
      <button class="filter-button" type="button">${icon('SlidersHorizontal')}<span>篩選</span></button>
    </div>
  </div>`;
}

const css = `
@font-face {
  font-family: "Noto Sans SC";
  src: url("file:///C:/Windows/Fonts/NotoSansSC-VF.ttf") format("truetype");
  font-weight: 100 900;
  font-display: swap;
}
:root {
  --ink: #0d1a2d;
  --ink-soft: #24364d;
  --muted: #66758a;
  --muted-2: #94a3b8;
  --line: rgba(13, 26, 45, 0.09);
  --line-strong: rgba(13, 26, 45, 0.14);
  --page: #f4f7fb;
  --teal: #0d9488;
  --teal-dark: #0f766e;
  --teal-soft: #f0fdfa;
  --navy: #0b1728;
  --sidebar-w: 236px;
  --radius-card: 14px;
}
* { box-sizing: border-box; }
html { background: var(--page); }
body {
  margin: 0;
  background: var(--page);
  color: var(--ink);
  font-family: "Segoe UI", "Noto Sans SC", "Microsoft JhengHei", sans-serif;
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
a { color: inherit; text-decoration: none; }
button, input { font: inherit; }
button { color: inherit; }
.icon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
.icon svg { display: block; width: 100%; height: 100%; }
::selection { background: rgba(20, 184, 166, 0.2); }

.app { width: 1600px; min-height: 100vh; margin: 0 auto; background: var(--page); position: relative; }

/* ---------- top navigation ---------- */
.topbar {
  height: 52px;
  background: var(--navy);
  display: flex;
  align-items: stretch;
  color: #fff;
  position: relative;
  z-index: 10;
}
.brand {
  width: 206px;
  flex: 0 0 206px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 18px;
  border-right: 1px solid rgba(255, 255, 255, 0.09);
}
.brand-mark {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #14b8a6, #0d9488);
  color: #fff;
  font-weight: 800;
  font-size: 12px;
  letter-spacing: -0.02em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24);
}
.brand-name {
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0.01em;
  white-space: nowrap;
  color: rgba(255, 255, 255, 0.94);
}
.topnav {
  display: flex;
  align-items: stretch;
  min-width: 0;
  flex: 1;
  overflow: hidden;
  padding-left: 4px;
}
.topnav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  flex: 0 0 auto;
  color: rgba(255, 255, 255, 0.55);
  font-size: 12px;
  font-weight: 550;
  white-space: nowrap;
  transition: color 0.18s ease, background 0.18s ease;
}
.topnav-item:hover { color: rgba(255, 255, 255, 0.86); background: rgba(255, 255, 255, 0.035); }
.topnav-item.is-active { color: #fff; }
.topnav-item.is-active::after {
  content: "";
  position: absolute;
  left: 9px;
  right: 9px;
  bottom: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: #2dd4bf;
}
.topnav-icon { width: 14px; height: 14px; opacity: 0.85; }
.topnav-item.is-active .topnav-icon { color: #5eead4; opacity: 1; }
.top-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 14px 0 12px;
  border-left: 1px solid rgba(255, 255, 255, 0.09);
  background: var(--navy);
}
.top-search {
  height: 28px;
  width: 118px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.055);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  color: rgba(255, 255, 255, 0.42);
  font-size: 10.5px;
  letter-spacing: 0.01em;
}
.top-search-icon { width: 12px; height: 12px; }
.icon-button {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: rgba(255, 255, 255, 0.68);
  cursor: pointer;
  position: relative;
}
.icon-button:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.icon-button .icon { width: 15px; height: 15px; }
.notification-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #2dd4bf;
  box-shadow: 0 0 0 2px var(--navy);
}
.top-user {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-left: 2px;
  padding-left: 9px;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
  font-size: 10.5px;
  color: rgba(255, 255, 255, 0.82);
  white-space: nowrap;
}
.avatar {
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-weight: 700;
  color: #0f766e;
  background: linear-gradient(145deg, #ccfbf1, #99f6e4);
  box-shadow: inset 0 0 0 1px rgba(13, 148, 136, 0.12);
}
.avatar-top { width: 24px; height: 24px; font-size: 9px; }
.role-chip {
  font-size: 8px;
  line-height: 1;
  padding: 3px 5px;
  border-radius: 4px;
  color: #99f6e4;
  background: rgba(20, 184, 166, 0.18);
  font-weight: 600;
}

/* ---------- shell ---------- */
.shell { display: flex; align-items: stretch; min-height: calc(100vh - 52px); }

/* ---------- sidebar ---------- */
.sidebar {
  width: var(--sidebar-w);
  flex: 0 0 var(--sidebar-w);
  background: #fff;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - 52px);
  padding: 18px 12px 12px;
  position: relative;
}
.side-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 8px 12px;
  position: relative;
}
.side-head.is-overview::before {
  content: "";
  position: absolute;
  left: -12px;
  top: 8px;
  bottom: 18px;
  width: 3px;
  border-radius: 0 4px 4px 0;
  background: var(--teal);
}
.side-mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(145deg, #f0fdfa, #ccfbf1);
  color: var(--teal-dark);
  display: grid;
  place-items: center;
  box-shadow: inset 0 0 0 1px rgba(13, 148, 136, 0.11);
}
.side-mark .icon { width: 17px; height: 17px; }
.side-title { font-size: 14px; font-weight: 750; letter-spacing: -0.01em; }
.side-sub { font-size: 10px; color: var(--muted-2); margin-top: 2px; letter-spacing: 0.01em; }
.back-home {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  margin: 0 2px 13px;
  padding: 0 9px;
  border-radius: 8px;
  color: var(--muted);
  font-size: 11.5px;
  transition: background 0.16s ease, color 0.16s ease;
}
.back-home:hover { color: var(--teal-dark); background: #f7fbfa; }
.back-icon { width: 14px; height: 14px; }
.nav-label {
  padding: 0 9px 8px;
  color: #9aa8b7;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.side-nav { display: flex; flex-direction: column; gap: 4px; }
.side-item {
  height: 39px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 9px;
  color: rgba(13, 26, 45, 0.68);
  font-size: 12.5px;
  font-weight: 550;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}
.side-item:hover { color: var(--ink); background: #f6f9fc; }
.side-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: rgba(13, 26, 45, 0.2);
  flex: 0 0 auto;
  transition: background 0.16s ease, box-shadow 0.16s ease;
}
.side-label { flex: 1; min-width: 0; }
.side-count {
  font-size: 9.5px;
  color: #94a3b8;
  background: #f5f8fb;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-variant-numeric: tabular-nums;
}
.side-item.is-active {
  color: var(--teal-dark);
  background: linear-gradient(90deg, #f0fdfa, #f7fefd);
  border-color: rgba(13, 148, 136, 0.16);
  box-shadow: inset 3px 0 0 var(--teal);
  padding-left: 10px;
  font-weight: 650;
}
.side-item.is-active .side-dot { background: var(--teal); box-shadow: 0 0 0 3px rgba(13, 148, 136, 0.09); }
.side-item.is-active .side-count { color: var(--teal-dark); background: #ccfbf1; }
.side-tip {
  display: flex;
  gap: 9px;
  margin: 24px 2px 0;
  padding: 12px 11px;
  border: 1px solid rgba(13, 26, 45, 0.07);
  border-radius: 10px;
  background: linear-gradient(145deg, #fbfdff, #f6faf9);
}
.side-tip-icon {
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  border-radius: 7px;
  display: grid;
  place-items: center;
  background: #ecfdf5;
  color: var(--teal-dark);
}
.side-tip-icon .icon { width: 13px; height: 13px; }
.side-tip-title { font-size: 10.5px; color: #59687a; line-height: 1.4; }
.side-tip-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 4px;
  font-size: 10.5px;
  font-weight: 650;
  color: var(--teal-dark);
}
.side-tip-link .icon { width: 11px; height: 11px; }
.side-spacer { flex: 1; min-height: 28px; }
.side-profile {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 8px;
  border-top: 1px solid rgba(13, 26, 45, 0.07);
}
.avatar-side { width: 32px; height: 32px; font-size: 11px; flex: 0 0 auto; }
.profile-copy { min-width: 0; flex: 1; }
.profile-name { font-size: 11.5px; font-weight: 650; }
.profile-role { font-size: 9.5px; color: var(--muted-2); margin-top: 1px; }
.profile-chevron { width: 13px; height: 13px; color: #a3b0bf; }
.collapse-button {
  border: 0;
  background: transparent;
  border-radius: 7px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #8b99aa;
  font-size: 10.5px;
  cursor: pointer;
}
.collapse-button .icon { width: 13px; height: 13px; }
.collapse-button:hover { background: #f6f9fc; color: var(--ink-soft); }

/* ---------- main ---------- */
.main {
  flex: 1;
  min-width: 0;
  padding: 28px 34px 46px;
  position: relative;
  background:
    radial-gradient(760px 360px at 88% -8%, rgba(20, 184, 166, 0.055), transparent 70%),
    radial-gradient(640px 300px at 6% 28%, rgba(59, 130, 246, 0.025), transparent 75%),
    var(--page);
}
.hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 32px;
  padding: 2px 2px 0;
}
.hero-main { min-width: 0; }
.eyebrow {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 16px;
  color: #8291a3;
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.13em;
  margin-bottom: 9px;
}
.eyebrow-line { width: 16px; height: 1px; background: rgba(13, 148, 136, 0.55); }
.breadcrumb {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 16px;
  margin-bottom: 9px;
  font-size: 10.5px;
  color: #94a3b8;
}
.breadcrumb a { color: #7a899b; transition: color 0.15s ease; }
.breadcrumb a:hover { color: var(--teal-dark); }
.breadcrumb .icon { width: 11px; height: 11px; color: #b2bdc9; }
.hero h1 {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 11px;
  font-size: 30px;
  line-height: 1.2;
  font-weight: 760;
  letter-spacing: -0.035em;
  color: var(--ink);
}
.title-mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(145deg, #2dd4bf 0%, #0d9488 72%);
  box-shadow: 0 5px 12px -5px rgba(13, 148, 136, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.title-mark .icon { width: 18px; height: 18px; }
.title-mark.is-category {
  color: var(--cat-color);
  background: var(--cat-bg);
  box-shadow: inset 0 0 0 1px rgba(13, 26, 45, 0.045);
}
.hero-sub {
  margin: 9px 0 0;
  color: #67768a;
  font-size: 13px;
  line-height: 1.65;
  letter-spacing: 0.005em;
}
.hero-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 13px;
  color: #8795a6;
  font-size: 10.5px;
}
.hero-meta b { color: #45556a; font-weight: 700; font-size: 11px; }
.meta-sep { width: 1px; height: 10px; background: rgba(13, 26, 45, 0.12); }
.meta-new { display: inline-flex; align-items: center; gap: 4px; color: var(--teal-dark); }
.meta-new b { color: var(--teal-dark); }
.meta-updated { display: inline-flex; align-items: center; gap: 4px; color: #8a98a8; }
.meta-icon { width: 11px; height: 11px; }
.hero-actions { display: flex; align-items: center; gap: 8px; padding-top: 26px; flex: 0 0 auto; }
.search-field {
  width: 312px;
  height: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 9px 0 12px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 1px 2px rgba(13, 26, 45, 0.02);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, background 0.18s ease;
}
.search-field:focus-within {
  border-color: rgba(13, 148, 136, 0.45);
  box-shadow: 0 0 0 3px rgba(13, 148, 136, 0.08);
  background: #fff;
}
.search-icon { width: 15px; height: 15px; color: #93a1b1; }
.search-field input {
  border: 0;
  outline: 0;
  background: transparent;
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--ink);
}
.search-field input::placeholder { color: #a3afbd; }
.search-field kbd {
  font-family: inherit;
  font-size: 9px;
  color: #9aa8b7;
  background: #f7f9fc;
  border: 1px solid rgba(13, 26, 45, 0.08);
  border-radius: 4px;
  padding: 2px 5px;
  white-space: nowrap;
}
.filter-button {
  height: 40px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.88);
  color: #68778a;
  font-size: 10.5px;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;
}
.filter-button:hover { border-color: rgba(13, 148, 136, 0.28); color: var(--teal-dark); background: #fff; }
.filter-button .icon { width: 13px; height: 13px; }

/* ---------- sections ---------- */
.tool-section { margin-top: 28px; }
.section-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 13px;
  padding: 0 2px;
}
.section-icon {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: var(--cat-bg);
  color: var(--cat-color);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}
.section-icon .icon { width: 16px; height: 16px; }
.section-copy { min-width: 0; }
.section-title-row { display: flex; align-items: center; gap: 8px; }
.section-title-row h2 { margin: 0; font-size: 14.5px; line-height: 1.3; font-weight: 700; letter-spacing: -0.012em; }
.section-count {
  color: #8b99aa;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(13, 26, 45, 0.065);
  border-radius: 999px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  font-size: 9px;
  font-weight: 550;
  white-space: nowrap;
}
.section-copy p { margin: 2px 0 0; font-size: 11px; color: #8a98a8; line-height: 1.4; }
.section-rule { height: 1px; flex: 1; background: linear-gradient(90deg, rgba(13, 26, 45, 0.075), transparent); margin: 0 6px; }
.section-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #8795a6;
  font-size: 10px;
  white-space: nowrap;
  transition: color 0.15s ease, gap 0.15s ease;
}
.section-link:hover { color: var(--teal-dark); gap: 6px; }
.section-link .icon { width: 11px; height: 11px; }

/* ---------- cards ---------- */
.tool-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.tool-card {
  min-height: 238px;
  background: #fff;
  border: 1px solid rgba(13, 26, 45, 0.085);
  border-radius: var(--radius-card);
  padding: 16px 18px 0;
  display: flex;
  flex-direction: column;
  box-shadow: 0 1px 2px rgba(13, 26, 45, 0.025), 0 8px 24px -22px rgba(13, 26, 45, 0.28);
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
  position: relative;
  overflow: hidden;
}
.tool-card::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(135deg, rgba(20, 184, 166, 0.045), transparent 42%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
}
.tool-card:hover {
  transform: translateY(-2px);
  border-color: rgba(13, 148, 136, 0.33);
  box-shadow: 0 2px 3px rgba(13, 26, 45, 0.025), 0 16px 34px -22px rgba(13, 26, 45, 0.38);
}
.tool-card:hover::after { opacity: 1; }
.tool-card:focus-visible { outline: 2px solid rgba(13, 148, 136, 0.5); outline-offset: 2px; }
.card-topline { display: flex; align-items: center; justify-content: space-between; min-height: 22px; gap: 8px; }
.badge {
  height: 19px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 8.5px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: 0.055em;
}
.badge-icon { width: 10px; height: 10px; }
.badge-new { color: #0f766e; background: #f0fdfa; border-color: #ccfbf1; }
.badge-demo { color: #b45309; background: #fffbeb; border-color: #fde68a; }
.badge-ai { color: #1d4ed8; background: #eff6ff; border-color: #dbeafe; }
.badge-live { color: #6b7c8e; background: #f8fafc; border-color: #e8edf3; letter-spacing: 0.02em; font-weight: 600; }
.live-dot { width: 4px; height: 4px; border-radius: 50%; background: #10b981; }
.updated {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #98a5b4;
  font-size: 9.5px;
  white-space: nowrap;
  letter-spacing: 0.005em;
}
.card-identity { display: flex; align-items: center; gap: 11px; margin-top: 13px; min-width: 0; }
.tool-icon {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  color: var(--tool-color);
  background: var(--tool-bg);
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  position: relative;
  box-shadow: inset 0 0 0 1px rgba(13, 26, 45, 0.045);
  transition: transform 0.2s ease;
}
.tool-card:hover .tool-icon { transform: scale(1.035) rotate(-1.5deg); }
.tool-icon::after {
  content: "";
  position: absolute;
  inset: 4px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.66);
  pointer-events: none;
}
.tool-icon .icon { width: 19px; height: 19px; }
.card-headings { min-width: 0; }
.card-headings h3 {
  margin: 0;
  font-size: 15.5px;
  line-height: 1.35;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: -0.015em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-headings p { margin: 2px 0 0; font-size: 10px; line-height: 1.35; color: #91a0b0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card-desc {
  margin: 13px 0 14px;
  font-size: 11.5px;
  line-height: 1.68;
  color: #65758a;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 39px;
  letter-spacing: 0.002em;
}
.card-footer {
  margin-top: auto;
  min-height: 40px;
  border-top: 1px solid rgba(13, 26, 45, 0.07);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.last-used { display: inline-flex; align-items: center; gap: 4px; color: #93a1b1; font-size: 9.5px; white-space: nowrap; }
.last-used.is-unused { color: #aab5c1; }
.last-used .meta-icon { width: 10px; height: 10px; }
.card-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--teal-dark);
  font-size: 10px;
  font-weight: 650;
  white-space: nowrap;
  transition: gap 0.16s ease, color 0.16s ease;
}
.card-link .icon { width: 11px; height: 11px; }
.tool-card:hover .card-link { gap: 7px; color: #0d9488; }

/* category view */
.category-view .hero { align-items: flex-start; }
.category-view .main { padding-top: 27px; }
.category-tools { margin-top: 28px; }
.category-tools .tool-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.category-intro-line {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 28px 2px 12px;
  color: #8b99aa;
  font-size: 10px;
}
.category-intro-line::after { content: ""; height: 1px; flex: 1; background: rgba(13, 26, 45, 0.07); }
.category-empty-space { height: 100px; }
.category-note {
  margin-top: 24px;
  padding: 17px 18px;
  border: 1px dashed rgba(13, 26, 45, 0.13);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.52);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
}
.category-note-title { font-size: 11.5px; font-weight: 650; color: #4e5e72; }
.category-note-sub { margin-top: 3px; font-size: 10px; color: #93a1b1; }
.category-note a { display: inline-flex; align-items: center; gap: 5px; font-size: 10px; font-weight: 650; color: var(--teal-dark); }
.category-note a .icon { width: 12px; height: 12px; }
`;

function page({ title, body, extraClass = '' }) {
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
    ${renderHero('overview', null)}
    ${categories.map((cat, i) => renderSection(cat, i)).join('')}
  </main>
</div>`;

const categoryBody = `
${renderTopNav()}
<div class="shell">
  ${renderSidebar('marketing')}
  <main class="main category-view">
    ${renderHero('category', 'marketing')}
    <div class="category-intro-line">全部工具 · 3</div>
    <div class="tool-grid">
      ${categories
        .find((c) => c.id === 'marketing')
        .tools.map((tool, i) => renderCard(tool, i))
        .join('')}
    </div>
    <div class="category-note">
      <div>
        <div class="category-note-title">想把新工具加進這個分類？</div>
        <div class="category-note-sub">工具中心的分類與卡片都由同一份目錄資料生成，新增工具不必再改側欄。</div>
      </div>
      <a href="#">提出工具需求 ${icon('ArrowRight')}</a>
    </div>
  </main>
</div>`;

fs.writeFileSync(
  path.join(__dirname, 'overview.html'),
  page({ title: '工具中心 · 總覽設計', body: overviewBody }),
);
fs.writeFileSync(
  path.join(__dirname, 'category.html'),
  page({ title: '工具中心 · 分類頁設計', body: categoryBody, extraClass: 'category-page' }),
);

console.log('Built overview.html and category.html');
