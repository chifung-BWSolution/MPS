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
    desc: '由建站、上線到搜尋能見度，把網站營運收進同一條流程。',
    hint: ['Framer', 'ALT', '網站'],
    tools: [
      {
        title: 'Readdy → Framer 轉換',
        sub: '網站建置 · Framer',
        desc: '把 Readdy 版面轉成可維護的 Framer 頁面；分析、選頁、預覽與寫入一次完成。',
        icon: 'Frame',
        color: '#F97316',
        badge: 'live',
        updated: '12 月 8 日更新',
      },
      {
        title: 'ALT 助手',
        sub: 'SEO · 圖片優化',
        desc: '掃描網站圖片，生成 ALT 建議，經逐張核對後按站點與連接回填。',
        icon: 'ScanLine',
        color: '#10B981',
        badge: 'live',
        updated: '12 月 7 日更新',
      },
    ],
  },
  {
    id: 'marketing',
    name: '市場營銷',
    icon: 'Megaphone',
    color: '#F25C8A',
    desc: '從選題、文案到跨平台發佈，讓每一份內容更快到位。',
    hint: ['文案', '社群', '排程'],
    tools: [
      {
        title: '社媒自動化營運',
        sub: '內容營運 · 排程發佈',
        desc: '從選題、排期到審批發佈，集中管理網站與社媒的內容待辦。',
        icon: 'Share2',
        color: '#EC4899',
        badge: 'demo',
        updated: '12 月 7 日更新',
      },
      {
        title: 'AI跨平台一稿多發',
        sub: '社群文案 · 多平台',
        desc: '一份素材，同步產出 IG、FB、Threads、小紅書與 eDM 版本，字數與標籤一次到位。',
        icon: 'Layers3',
        color: '#3B82F6',
        badge: 'ai',
        updated: '12 月 6 日更新',
      },
      {
        title: 'AI文案工坊',
        sub: '廣告文案 · 香港用字',
        desc: '用多角度轉寫拆出廣告切角，或用港式語氣校對把文字改對。',
        icon: 'PenLine',
        color: '#8B5CF6',
        badge: 'ai',
        updated: '12 月 5 日更新',
      },
    ],
  },
  {
    id: 'event',
    name: '活動策劃',
    icon: 'CalendarDays',
    color: '#EEA02C',
    desc: '把活動與開發報價拆得清楚，交得快、也算得準。',
    hint: ['BWL', 'BWT', '報價'],
    tools: [
      {
        title: '活動項目清單生成',
        sub: '活動報價 · BWL',
        desc: '整理 BWL 活動項目、價目表與 AI 拆項，輸出可直接交付的報價文件。',
        icon: 'FileCheck2',
        color: '#F59E0B',
        badge: 'live',
        updated: '12 月 3 日更新',
      },
      {
        title: '開發項目清單生成',
        sub: '開發報價 · BWT',
        desc: '把網站與系統開發項目收成清單，附成本明細與 PDF 報價。',
        icon: 'FileCode2',
        color: '#06B6D4',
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
    desc: '從腳本、分鏡到聲演提示詞，沿著創作流程往下走。',
    hint: ['腳本', 'VO', 'Higgsfield'],
    tools: [
      {
        title: '腳本分鏡生成',
        sub: '腳本 · 分鏡',
        desc: '把一段靈感展開成可修改的港式分鏡，確認後直接帶去拆鏡。',
        icon: 'ScrollText',
        color: '#6366F1',
        badge: 'new',
        updated: '12 月 8 日更新',
      },
      {
        title: '分鏡提示詞生成',
        sub: 'AI 影片 · 提示詞',
        desc: '把腳本拆成有序鏡頭，輸出可貼到影片模型的完整與精簡英文提示詞。',
        icon: 'Film',
        color: '#A855F7',
        badge: 'new',
        updated: '12 月 4 日更新',
      },
      {
        title: '聲演提示詞生成',
        sub: '廣東話 · 聲演',
        desc: '為單人廣東話旁白加上 Eleven v3 聲演標籤，原句保持不變。',
        icon: 'Mic2',
        color: '#F43F5E',
        badge: 'new',
        updated: '12 月 4 日更新',
      },
    ],
  },
];

const statusMap = {
  new: { label: 'NEW', cls: 'status-new' },
  demo: { label: 'DEMO', cls: 'status-demo' },
  ai: { label: 'AI', cls: 'status-ai' },
  live: { label: '已上線', cls: 'status-live' },
};

function renderStatus(kind) {
  const s = statusMap[kind];
  return `<span class="status ${s.cls}">${kind === 'live' ? '<i class="status-dot"></i>' : ''}${s.label}</span>`;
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
      <div class="side-mark">${icon('Wrench')}</div>
      <div class="side-heading">
        <div class="side-title">工具中心</div>
        <div class="side-sub">10 個工具 · 4 個分類</div>
      </div>
    </div>

    <a class="back-home" href="#">${icon('Home', 'back-icon')}<span>返回首頁</span></a>

    <div class="nav-label"><span>工具分類</span><span class="nav-label-count">04</span></div>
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

    <div class="side-spacer"></div>

    <a class="side-request" href="#">
      <span class="request-icon">${icon('Plus')}</span>
      <span>
        <strong>需要新工具？</strong>
        <small>留下你的想法</small>
      </span>
      ${icon('ArrowUpRight', 'request-arrow')}
    </a>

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
  return `
  <a class="tool-card" href="#" style="--tool-color:${tool.color};--enter-delay:${Math.min(index, 8) * 35}ms" aria-label="開啟 ${tool.title}">
    <span class="card-orb"></span>
    <div class="card-top">
      <div class="app-icon">${icon(tool.icon)}</div>
      ${renderStatus(tool.badge)}
    </div>
    <div class="card-copy">
      <h3>${tool.title}</h3>
      <p class="card-sub">${tool.sub}</p>
      <p class="card-desc">${tool.desc}</p>
    </div>
    <div class="card-foot">
      <span class="card-updated">${icon('Clock3', 'meta-icon')}${tool.updated}</span>
      <span class="open-circle">${icon('ArrowUpRight')}</span>
    </div>
  </a>`;
}

function renderSection(cat, index) {
  return `
  <section class="tool-section" aria-labelledby="section-${cat.id}">
    <div class="section-head">
      <div class="section-heading">
        <span class="section-num" style="--cat-color:${cat.color}">${String(index + 1).padStart(2, '0')}</span>
        <h2 id="section-${cat.id}">${cat.name}</h2>
        <span class="section-count">${cat.tools.length}</span>
        <span class="section-divider"></span>
        <p>${cat.desc}</p>
      </div>
      <a class="section-link" href="#">查看全部 ${icon('ArrowUpRight')}</a>
    </div>
    <div class="tool-grid">
      ${cat.tools.map((tool, i) => renderCard(tool, index * 4 + i)).join('')}
    </div>
  </section>`;
}

function renderHero(activeCategory) {
  const cat = categories.find((item) => item.id === activeCategory);
  const isCategory = Boolean(cat);
  const totalTools = isCategory
    ? cat.tools.length
    : categories.reduce((sum, item) => sum + item.tools.length, 0);
  const newCount = (isCategory ? cat.tools : categories.flatMap((item) => item.tools)).filter(
    (tool) => tool.badge === 'new',
  ).length;
  const aiCount = (isCategory ? cat.tools : categories.flatMap((item) => item.tools)).filter(
    (tool) => tool.badge === 'ai',
  ).length;
  const demoCount = (isCategory ? cat.tools : categories.flatMap((item) => item.tools)).filter(
    (tool) => tool.badge === 'demo',
  ).length;
  const liveCount = (isCategory ? cat.tools : categories.flatMap((item) => item.tools)).filter(
    (tool) => tool.badge === 'live',
  ).length;
  const hints = isCategory ? cat.hint : ['Framer', 'BWL', 'VO'];
  const secondaryStats = isCategory
    ? [
        newCount > 0 ? { label: '新上架', value: newCount, lime: true } : null,
        aiCount > 0 ? { label: 'AI 工具', value: aiCount, lime: false } : null,
        demoCount > 0 ? { label: 'Demo', value: demoCount, lime: false } : null,
        liveCount > 0 ? { label: '已上線', value: liveCount, lime: false } : null,
      ]
        .filter(Boolean)
        .slice(0, 2)
    : [
        { label: '分類', value: 4, lime: false },
        { label: '新上架', value: newCount, lime: true },
      ];

  return `
  <section class="hero ${isCategory ? 'hero-category' : ''}">
    <div class="hero-copy">
      <div class="kicker">
        <span class="kicker-dot"></span>
        ${isCategory ? `工具中心 <span class="kicker-slash">/</span> ${cat.name}` : '工具中心 <span class="kicker-slash">/</span> 工作空間'}
        <span class="kicker-code">${isCategory ? 'CATEGORY' : '04 CATEGORIES'}</span>
      </div>
      <h1 style="${isCategory ? `--cat-color:${cat.color}` : ''}">
        ${isCategory ? cat.name : '工具中心'}<span class="title-dot" style="${
          isCategory ? `background:${cat.color};box-shadow:0 0 0 7px ${cat.color}1a` : ''
        }"></span>
      </h1>
      <p class="hero-sub">${
        isCategory
          ? cat.desc
          : '10 個工具，4 個工作場景。由選題、製作到交付，在同一個工作台完成。'
      }</p>
      <div class="hero-stats">
        <div class="stat"><b>${totalTools}</b><span>個工具</span></div>
        ${secondaryStats
          .map(
            (stat) => `
          <div class="stat-rule"></div>
          <div class="stat"><b class="${stat.lime ? 'is-lime' : ''}">${stat.value}</b><span>${
            stat.label === 'Demo' ? '個 Demo' : `個${stat.label}`
          }</span></div>`,
          )
          .join('')}
      </div>
    </div>

    <div class="search-dock ${isCategory ? 'is-category' : ''}">
      <span class="dock-glow" style="${isCategory ? `background:${cat.color}` : ''}"></span>
      <div class="dock-top">
        <span class="dock-label"><i></i>快速尋找</span>
        <kbd>⌘ K</kbd>
      </div>
      <label class="dock-input">
        ${icon('Search', 'dock-search-icon')}
        <input type="text" placeholder="${
          isCategory ? `在${cat.name}中搜尋…` : '搜尋工具、用途或關鍵字…'
        }" aria-label="搜尋工具" />
        <span class="dock-enter">↵</span>
      </label>
      <div class="dock-hints">
        <span>熱門</span>
        ${hints.map((hint) => `<a href="#">${hint}</a>`).join('')}
      </div>
    </div>
  </section>`;
}

const css = `
@font-face {
  font-family: "Manrope";
  src: url("./assets/manrope-400.ttf") format("truetype");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Manrope";
  src: url("./assets/manrope-500.ttf") format("truetype");
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Manrope";
  src: url("./assets/manrope-600.ttf") format("truetype");
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Manrope";
  src: url("./assets/manrope-700.ttf") format("truetype");
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Manrope";
  src: url("./assets/manrope-800.ttf") format("truetype");
  font-weight: 800;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Noto Sans SC";
  src: url("file:///C:/Windows/Fonts/NotoSansSC-VF.ttf") format("truetype");
  font-weight: 100 900;
  font-display: swap;
}
:root {
  --ink: #0b1220;
  --ink-soft: #1c2a3e;
  --muted: #64748b;
  --muted-2: #94a3b8;
  --line: rgba(15, 23, 42, 0.075);
  --line-strong: rgba(15, 23, 42, 0.13);
  --page: #f3f5f9;
  --teal: #0d9488;
  --teal-dark: #0f766e;
  --lime: #d8f36b;
  --navy: #080d18;
  --sidebar-w: 236px;
}
* { box-sizing: border-box; }
html { background: var(--page); }
body {
  margin: 0;
  background: var(--page);
  color: var(--ink);
  font-family: Manrope, "Noto Sans SC", "Microsoft JhengHei", sans-serif;
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
a { color: inherit; text-decoration: none; }
button, input { font: inherit; }
button { color: inherit; }
.icon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
.icon svg { display: block; width: 100%; height: 100%; }
::selection { background: rgba(216, 243, 107, 0.6); }

.app { width: 1600px; min-height: 100vh; margin: 0 auto; background: var(--page); }

/* top navigation */
.topbar {
  height: 52px;
  background: var(--navy);
  display: flex;
  align-items: stretch;
  color: #fff;
  position: relative;
  z-index: 10;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.brand {
  width: 206px;
  flex: 0 0 206px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 18px;
  border-right: 1px solid rgba(255, 255, 255, 0.08);
}
.brand-mark {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #d8f36b 0%, #68d8bf 52%, #0d9488 100%);
  color: #061b1a;
  font-weight: 800;
  font-size: 12px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}
.brand-name { font-size: 13px; font-weight: 650; letter-spacing: 0.01em; white-space: nowrap; color: rgba(255, 255, 255, 0.93); }
.topnav { display: flex; align-items: center; gap: 1px; min-width: 0; flex: 1; overflow: hidden; padding: 0 7px; }
.topnav-item {
  height: 34px;
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 9px;
  flex: 0 0 auto;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.53);
  font-size: 12px;
  font-weight: 550;
  white-space: nowrap;
  transition: color 0.16s ease, background 0.16s ease;
}
.topnav-item:hover { color: rgba(255, 255, 255, 0.9); background: rgba(255, 255, 255, 0.055); }
.topnav-item.is-active { color: #fff; background: rgba(255, 255, 255, 0.085); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06); }
.topnav-icon { width: 14px; height: 14px; opacity: 0.82; }
.topnav-item.is-active .topnav-icon { color: #d8f36b; opacity: 1; }
.top-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 14px 0 12px;
  border-left: 1px solid rgba(255, 255, 255, 0.08);
}
.top-search {
  height: 27px;
  width: 114px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.045);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  color: rgba(255, 255, 255, 0.4);
  font-size: 10px;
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
  color: rgba(255, 255, 255, 0.66);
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
  background: var(--lime);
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
  font-weight: 750;
  color: #0f766e;
  background: linear-gradient(145deg, #d8f36b, #81e6d9);
  box-shadow: inset 0 0 0 1px rgba(13, 148, 136, 0.1);
}
.avatar-top { width: 24px; height: 24px; font-size: 9px; }
.role-chip {
  font-size: 8px;
  line-height: 1;
  padding: 3px 5px;
  border-radius: 4px;
  color: #d8f36b;
  background: rgba(216, 243, 107, 0.1);
  font-weight: 700;
}

/* shell + sidebar */
.shell { display: flex; align-items: stretch; min-height: calc(100vh - 52px); }
.sidebar {
  width: var(--sidebar-w);
  flex: 0 0 var(--sidebar-w);
  background: #fff;
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - 52px);
  padding: 18px 13px 12px;
}
.side-head { display: flex; align-items: center; gap: 10px; padding: 3px 7px 13px; }
.side-mark {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: var(--navy);
  color: var(--lime);
  display: grid;
  place-items: center;
  box-shadow: 0 6px 14px -9px rgba(8, 13, 24, 0.8);
}
.side-mark .icon { width: 17px; height: 17px; }
.side-title { font-size: 14px; font-weight: 750; letter-spacing: -0.01em; }
.side-sub { font-size: 9.5px; color: var(--muted-2); margin-top: 3px; }
.back-home {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  margin: 0 2px 14px;
  padding: 0 8px;
  border-radius: 8px;
  color: #7b899b;
  font-size: 11px;
  transition: background 0.16s ease, color 0.16s ease;
}
.back-home:hover { color: var(--ink); background: #f5f8fb; }
.back-icon { width: 14px; height: 14px; }
.nav-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 9px 8px;
  color: #9aa8b7;
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.12em;
}
.nav-label-count { font-family: Manrope, sans-serif; font-weight: 700; color: #b3bfcc; letter-spacing: 0.04em; }
.side-nav { display: flex; flex-direction: column; gap: 4px; }
.side-item {
  height: 41px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 10px;
  border-radius: 10px;
  color: rgba(11, 18, 32, 0.66);
  font-size: 12.5px;
  font-weight: 550;
  transition: background 0.16s ease, color 0.16s ease, transform 0.16s ease;
}
.side-item:hover { color: var(--ink); background: #f5f8fb; }
.side-dot { width: 5px; height: 5px; border-radius: 50%; background: #c0cbd6; flex: 0 0 auto; transition: background 0.16s ease, box-shadow 0.16s ease; }
.side-label { flex: 1; min-width: 0; }
.side-count {
  font-family: Manrope, sans-serif;
  font-size: 9.5px;
  color: #8d9aab;
  background: #f4f7fa;
  min-width: 19px;
  height: 19px;
  padding: 0 5px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-weight: 650;
}
.side-item.is-active {
  color: #fff;
  background: var(--navy);
  box-shadow: 0 9px 22px -15px rgba(8, 13, 24, 0.85);
  font-weight: 650;
}
.side-item.is-active .side-dot { background: var(--lime); box-shadow: 0 0 0 3px rgba(216, 243, 107, 0.14); }
.side-item.is-active .side-count { color: var(--lime); background: rgba(255, 255, 255, 0.09); }
.side-spacer { flex: 1; min-height: 24px; }
.side-request {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0 1px 12px;
  padding: 10px 8px;
  border-top: 1px solid var(--line);
  color: #78879a;
  font-size: 10px;
}
.side-request:hover { color: var(--ink); }
.request-icon {
  width: 22px;
  height: 22px;
  border-radius: 7px;
  display: grid;
  place-items: center;
  background: #f3f6fa;
  color: #6b7c8e;
  flex: 0 0 auto;
}
.request-icon .icon { width: 12px; height: 12px; }
.side-request strong { display: block; font-size: 10px; font-weight: 650; color: #5f7085; }
.side-request small { display: block; margin-top: 1px; font-size: 8.5px; color: #a0adbc; }
.request-arrow { width: 11px; height: 11px; margin-left: auto; color: #a7b3c1; }
.side-profile {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 8px;
  border-top: 1px solid var(--line);
}
.avatar-side { width: 31px; height: 31px; font-size: 10.5px; flex: 0 0 auto; }
.profile-copy { min-width: 0; flex: 1; }
.profile-name { font-size: 11px; font-weight: 650; }
.profile-role { font-size: 9px; color: var(--muted-2); margin-top: 1px; }
.profile-chevron { width: 13px; height: 13px; color: #a3b0bf; }
.collapse-button {
  border: 0;
  background: transparent;
  border-radius: 7px;
  height: 31px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: #8b99aa;
  font-size: 10px;
  cursor: pointer;
}
.collapse-button .icon { width: 13px; height: 13px; }
.collapse-button:hover { background: #f5f8fb; color: var(--ink-soft); }

/* main canvas */
.main {
  flex: 1;
  min-width: 0;
  padding: 28px 34px 44px;
  position: relative;
  overflow: hidden;
  background-color: var(--page);
  background-image:
    radial-gradient(780px 430px at 92% -8%, rgba(45, 212, 191, 0.09), transparent 66%),
    radial-gradient(640px 360px at 4% 34%, rgba(216, 243, 107, 0.05), transparent 68%);
}
.main::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0.55;
  background-image:
    linear-gradient(rgba(15, 23, 42, 0.022) 1px, transparent 1px),
    linear-gradient(90deg, rgba(15, 23, 42, 0.022) 1px, transparent 1px);
  background-size: 28px 28px;
  mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.55), transparent 58%);
}
.main > * { position: relative; z-index: 1; }

/* hero */
.hero { display: flex; align-items: stretch; justify-content: space-between; gap: 36px; padding: 5px 1px 0; }
.hero-copy { min-width: 0; padding-top: 3px; }
.kicker {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 17px;
  color: #77869a;
  font-size: 9px;
  font-weight: 650;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}
.kicker-dot { width: 5px; height: 5px; border-radius: 50%; background: #94a3b8; box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.1); }
.kicker-slash { color: #bcc6d1; padding: 0 1px; }
.kicker-code { margin-left: 4px; color: #a1adbb; font-family: Manrope, sans-serif; font-weight: 600; letter-spacing: 0.12em; font-size: 8.5px; }
.hero h1 {
  margin: 12px 0 0;
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink);
  font-size: 43px;
  line-height: 1.1;
  font-weight: 800;
  letter-spacing: -0.055em;
}
.title-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--lime);
  margin-left: 2px;
  margin-top: 17px;
  box-shadow: 0 0 0 7px rgba(216, 243, 107, 0.13);
}
.hero-sub { margin: 11px 0 0; color: #64748b; font-size: 12.5px; line-height: 1.6; letter-spacing: 0.005em; max-width: 560px; }
.hero-stats { display: flex; align-items: center; gap: 12px; margin-top: 18px; }
.stat { display: flex; align-items: baseline; gap: 5px; }
.stat b { font-family: Manrope, sans-serif; font-size: 19px; line-height: 1; font-weight: 800; letter-spacing: -0.04em; color: var(--ink); }
.stat b.is-lime { color: #6f8f00; }
.stat span { color: #8c99aa; font-size: 9.5px; }
.stat-rule { width: 1px; height: 15px; background: rgba(15, 23, 42, 0.11); }

/* dark search dock */
.search-dock {
  width: 384px;
  flex: 0 0 384px;
  min-height: 153px;
  position: relative;
  overflow: hidden;
  border-radius: 22px;
  padding: 17px 18px 15px;
  background: linear-gradient(145deg, #0a111e 0%, #0c1a2b 52%, #0a2325 100%);
  box-shadow: 0 24px 44px -30px rgba(8, 13, 24, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  color: #fff;
}
.dock-glow {
  position: absolute;
  width: 220px;
  height: 220px;
  right: -98px;
  top: -126px;
  border-radius: 50%;
  background: #2dd4bf;
  opacity: 0.22;
  filter: blur(34px);
  pointer-events: none;
}
.search-dock.is-category .dock-glow { opacity: 0.24; }
.dock-top { display: flex; align-items: center; justify-content: space-between; position: relative; }
.dock-label { display: flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 650; letter-spacing: 0.02em; color: rgba(255, 255, 255, 0.62); }
.dock-label i { width: 5px; height: 5px; border-radius: 50%; background: var(--lime); box-shadow: 0 0 8px rgba(216, 243, 107, 0.8); }
.dock-top kbd {
  font-family: Manrope, sans-serif;
  font-size: 8.5px;
  color: rgba(255, 255, 255, 0.46);
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(255, 255, 255, 0.05);
  border-radius: 5px;
  padding: 3px 5px;
  letter-spacing: 0.04em;
}
.dock-input {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 39px;
  margin-top: 13px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(255, 255, 255, 0.075);
  padding: 0 10px;
  transition: border-color 0.16s ease, background 0.16s ease;
}
.dock-input:focus-within { border-color: rgba(216, 243, 107, 0.5); background: rgba(255, 255, 255, 0.1); box-shadow: 0 0 0 3px rgba(216, 243, 107, 0.08); }
.dock-search-icon { width: 14px; height: 14px; color: rgba(255, 255, 255, 0.42); }
.dock-input input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font-size: 11px; }
.dock-input input::placeholder { color: rgba(255, 255, 255, 0.36); }
.dock-enter {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  font-family: Manrope, sans-serif;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.42);
  background: rgba(255, 255, 255, 0.06);
}
.dock-hints { display: flex; align-items: center; gap: 5px; margin-top: 12px; font-size: 9px; color: rgba(255, 255, 255, 0.33); }
.dock-hints span { margin-right: 2px; }
.dock-hints a {
  color: rgba(255, 255, 255, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.04);
  border-radius: 999px;
  padding: 3px 7px;
  transition: color 0.15s ease, border-color 0.15s ease;
}
.dock-hints a:hover { color: var(--lime); border-color: rgba(216, 243, 107, 0.32); }

/* sections */
.tool-section { margin-top: 32px; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 13px; padding: 0 2px; }
.section-heading { display: flex; align-items: center; gap: 9px; min-width: 0; }
.section-num { font-family: Manrope, sans-serif; font-size: 9px; font-weight: 800; letter-spacing: 0.08em; color: var(--cat-color); }
.section-heading h2 { margin: 0; font-size: 18px; font-weight: 750; letter-spacing: -0.03em; line-height: 1.2; white-space: nowrap; }
.section-count {
  min-width: 19px;
  height: 19px;
  padding: 0 5px;
  display: inline-grid;
  place-items: center;
  border-radius: 999px;
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.08);
  color: #7d8b9d;
  font-family: Manrope, sans-serif;
  font-size: 9px;
  font-weight: 700;
}
.section-divider { width: 26px; height: 1px; background: rgba(15, 23, 42, 0.12); margin: 0 1px; flex: 0 0 auto; }
.section-heading p { margin: 0; color: #8c99aa; font-size: 10.5px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.section-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  color: #8896a8;
  font-size: 9.5px;
  font-weight: 550;
  transition: color 0.16s ease, gap 0.16s ease;
}
.section-link .icon { width: 11px; height: 11px; }
.section-link:hover { color: var(--ink); gap: 6px; }

/* cards */
.tool-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.tool-card {
  min-height: 246px;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: 20px 20px 17px;
  border-radius: 21px;
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.055);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.02), 0 16px 35px -30px rgba(15, 23, 42, 0.4);
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s ease, border-color 0.22s ease;
}
.card-orb {
  position: absolute;
  width: 150px;
  height: 150px;
  right: -84px;
  bottom: -96px;
  border-radius: 50%;
  background: var(--tool-color);
  opacity: 0.075;
  filter: blur(10px);
  pointer-events: none;
  transition: opacity 0.22s ease, transform 0.3s ease;
}
.tool-card:hover {
  transform: translateY(-3px);
  border-color: rgba(15, 23, 42, 0.09);
  box-shadow: 0 4px 5px rgba(15, 23, 42, 0.02), 0 26px 46px -30px color-mix(in srgb, var(--tool-color) 38%, transparent);
}
.tool-card:hover .card-orb { opacity: 0.14; transform: scale(1.14); }
.tool-card:hover .app-icon { transform: rotate(-3deg) scale(1.03); }
.tool-card:hover .open-circle { background: var(--ink); color: var(--lime); border-color: var(--ink); transform: rotate(0deg); }
.tool-card:focus-visible { outline: 2px solid rgba(13, 148, 136, 0.55); outline-offset: 3px; }
.card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.app-icon {
  width: 50px;
  height: 50px;
  flex: 0 0 auto;
  border-radius: 15px;
  display: grid;
  place-items: center;
  color: #fff;
  background: linear-gradient(145deg, var(--tool-color) 0%, color-mix(in srgb, var(--tool-color) 63%, #081120) 100%);
  box-shadow: 0 11px 20px -13px color-mix(in srgb, var(--tool-color) 72%, transparent), inset 0 1px 0 rgba(255, 255, 255, 0.24);
  transition: transform 0.22s ease;
}
.app-icon .icon { width: 22px; height: 22px; }
.status {
  height: 20px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border-radius: 999px;
  font-family: Manrope, sans-serif;
  font-size: 8px;
  line-height: 1;
  font-weight: 800;
  letter-spacing: 0.075em;
  white-space: nowrap;
}
.status-new { color: #24340a; background: var(--lime); box-shadow: 0 4px 10px -6px rgba(130, 160, 20, 0.55); }
.status-demo { color: #b42348; background: #fff0f4; box-shadow: inset 0 0 0 1px #ffd8e2; }
.status-ai { color: #2856d8; background: #edf3ff; box-shadow: inset 0 0 0 1px #dbe7ff; }
.status-live { color: #8d9baa; background: #f7f9fb; font-weight: 600; letter-spacing: 0.02em; padding-left: 6px; }
.status-dot { width: 4px; height: 4px; border-radius: 50%; background: #12b76a; }
.card-copy { margin-top: 16px; min-width: 0; }
.card-copy h3 {
  margin: 0;
  color: var(--ink);
  font-size: 17.5px;
  line-height: 1.3;
  font-weight: 750;
  letter-spacing: -0.025em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-sub { margin: 3px 0 0; color: #99a6b5; font-size: 9.5px; font-weight: 500; letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card-desc {
  margin: 13px 0 0;
  color: #66758a;
  font-size: 11.5px;
  line-height: 1.7;
  letter-spacing: 0.002em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 39px;
}
.card-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: auto; padding-top: 12px; }
.card-updated { display: inline-flex; align-items: center; gap: 4px; color: #9aa7b6; font-size: 9px; white-space: nowrap; }
.meta-icon { width: 10px; height: 10px; }
.open-circle {
  width: 29px;
  height: 29px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  border: 1px solid rgba(15, 23, 42, 0.11);
  color: #68778a;
  background: transparent;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}
.open-circle .icon { width: 13px; height: 13px; }

/* category page */
.category-view .main { padding-top: 27px; }
.category-cards { margin-top: 30px; }
.category-cards .tool-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.wish-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 24px;
  padding: 15px 17px;
  border-radius: 16px;
  border: 1px solid rgba(15, 23, 42, 0.065);
  background: rgba(255, 255, 255, 0.65);
  backdrop-filter: blur(6px);
}
.wish-icon { width: 30px; height: 30px; flex: 0 0 auto; border-radius: 10px; display: grid; place-items: center; background: #eaf7f4; color: var(--teal-dark); }
.wish-icon .icon { width: 14px; height: 14px; }
.wish-copy { flex: 1; }
.wish-copy strong { display: block; color: #4a5a6f; font-size: 10.5px; font-weight: 650; }
.wish-copy span { display: block; margin-top: 2px; color: #96a3b2; font-size: 9.5px; }
.wish-link { display: inline-flex; align-items: center; gap: 4px; color: #59697d; font-size: 9.5px; font-weight: 600; white-space: nowrap; }
.wish-link:hover { color: var(--teal-dark); }
.wish-link .icon { width: 11px; height: 11px; }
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
    ${renderHero(null)}
    ${categories.map((cat, i) => renderSection(cat, i)).join('')}
  </main>
</div>`;

const marketing = categories.find((cat) => cat.id === 'marketing');
const categoryBody = `
${renderTopNav()}
<div class="shell">
  ${renderSidebar('marketing')}
  <main class="main category-view">
    ${renderHero('marketing')}
    <div class="category-cards">
      <div class="tool-grid">
        ${marketing.tools.map((tool, i) => renderCard(tool, i)).join('')}
      </div>
    </div>
    <div class="wish-strip">
      <span class="wish-icon">${icon('Plus')}</span>
      <span class="wish-copy">
        <strong>想把新工具加進市場營銷？</strong>
        <span>留下你的使用場景，我們會評估排入下一輪工具目錄。</span>
      </span>
      <a class="wish-link" href="#">提出工具需求 ${icon('ArrowUpRight')}</a>
    </div>
  </main>
</div>`;

fs.writeFileSync(path.join(__dirname, 'overview-modern.html'), page('工具中心 · 現代版總覽', overviewBody));
fs.writeFileSync(
  path.join(__dirname, 'category-modern.html'),
  page('工具中心 · 現代版分類頁', categoryBody, 'category-page'),
);

console.log('Built overview-modern.html and category-modern.html');
