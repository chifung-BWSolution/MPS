import { useState } from 'react';
import { ChevronDown, Download, Plus, RefreshCw, Search, Upload, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { cn } from '@/lib/utils';

/**
 * 暫時比較頁。網址 #dashboard/layout-lab，不進側欄。
 * 三種排法各自套到美食 KOL、藝人列表、Pitching、Google Ads。
 */

type Action = {
  label: string;
  primary?: boolean;
  danger?: boolean;
  icon?: 'plus' | 'upload' | 'x' | 'download' | 'refresh';
};

type Metric = { label: string; value: string; tone?: 'muted' | 'teal' | 'amber' };

type Scene = {
  id: string;
  title: string;
  description: string;
  footnote?: string;
  actions: Action[];
  metrics?: Metric[];
  search?: string;
  /** 少於或等於 4 個時跟搜尋同一列；更多時改成同寬格線。 */
  dropdowns: string[];
  /** 收合模式預設露出的下拉，其餘進「更多篩選」。 */
  visibleDrops?: string[];
  groups?: { label: string; items: string[] }[];
  pills?: string[];
  checkbox?: string;
  result?: string;
};

const SCENES: Scene[] = [
  {
    id: 'kol',
    title: '美食KOL',
    description: '來自 Foodies／表單的美食類 KOL，狀態為未處理。共 1648 位，本頁符合 502 位，顯示 1–100',
    actions: [
      { label: '匯入', icon: 'upload' },
      { label: '新增KOL', icon: 'plus', primary: true },
    ],
    dropdowns: [
      '名稱', '年齡層全部', '出生月全部', '地區全部', '主題全部', 'IG 最少', 'IG 最多',
      'Opentrice 不限', '發佈平台不限', '試食機率不限', '試食經驗不限', 'Model 不限', 'Wine 不限',
      '專長全部', '價格全部', '合作意向不限',
    ],
    visibleDrops: ['名稱', '地區全部', '主題全部'],
    groups: [
      { label: '基本', items: ['名稱', '年齡層全部', '出生月全部', '地區全部', '主題全部'] },
      { label: '社群', items: ['IG 最少', 'IG 最多', 'Opentrice 不限', '發佈平台不限'] },
      { label: '合作', items: ['試食機率不限', '試食經驗不限', 'Model 不限', 'Wine 不限', '專長全部', '價格全部', '合作意向不限'] },
    ],
    checkbox: '有照片',
    result: '本頁符合 502 位',
  },
  {
    id: 'talent',
    title: '藝人列表',
    description: '管理所有藝人完整資料、評分及合作狀態。',
    actions: [
      { label: '不錄用', icon: 'x', danger: true },
      { label: '新增藝人', icon: 'plus', primary: true },
    ],
    search: '搜尋姓名 / 藝名...',
    dropdowns: ['所有地區', '所有合作狀態'],
    pills: ['技能', '平面拍攝模特兒', '活動模特兒', '主持人（上台型）', 'VO（聲音演出）', '自媒體 / 直播藝人'],
    checkbox: '僅顯示有直播經驗',
    result: '顯示 193 位藝人（第 1–20 筆）',
  },
  {
    id: 'pitch',
    title: 'Pitching',
    description: '記錄所有客戶初步查詢及提案，追蹤從查詢到報價的完整歷程。',
    footnote: '最後更新：2026-12-16 10:12:04',
    actions: [{ label: '新增 Pitching', icon: 'plus', primary: true }],
    metrics: [
      { label: 'Pitching 總數', value: '1' },
      { label: '初步提案', value: '0', tone: 'muted' },
      { label: '跟進中', value: '1', tone: 'teal' },
      { label: '未中標', value: '32', tone: 'amber' },
    ],
    search: '搜尋客戶、顯示名稱、項目類型...',
    dropdowns: ['全部項目類型', '全部項目狀態', '隱藏未能成交'],
  },
  {
    id: 'ads',
    title: 'Google Ads',
    description: '依日期區間檢視 MCC Campaign 成效（每日指標彙總）。',
    actions: [
      { label: '下載 Excel', icon: 'download' },
      { label: '重新載入' },
      { label: '更新近 7 日', icon: 'refresh', primary: true },
    ],
    metrics: [
      { label: '帳戶', value: '67' },
      { label: 'Campaigns', value: '120' },
      { label: 'Spend', value: '$246,392.93' },
      { label: 'Clicks / Conv', value: '106,771 / 44,256.2' },
    ],
    search: '搜尋 campaign / 帳戶 / 網站...',
    dropdowns: ['近 30 日', '全部品牌', '全部帳戶', '全部狀態', '全部網站', '全部標籤'],
    visibleDrops: ['近 30 日', '全部品牌', '全部帳戶'],
    result: 'MCC 564-140-4438 · 報表由每日指標彙總 · 最近增量 2026/12/21 上午 8:00:47（success）',
  },
];

function ActionButton({ action }: { action: Action }) {
  const icon = action.icon === 'plus' ? <Plus size={14} />
    : action.icon === 'upload' ? <Upload size={14} />
    : action.icon === 'x' ? <X size={14} />
    : action.icon === 'download' ? <Download size={14} />
    : action.icon === 'refresh' ? <RefreshCw size={14} />
    : null;
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium',
        action.primary && 'bg-teal-600 text-white',
        !action.primary && !action.danger && 'border border-[rgba(13,26,45,0.14)] bg-white text-[#0d1a2d]',
        action.danger && 'border border-[rgba(13,26,45,0.14)] bg-white text-[#0d1a2d]',
      )}
    >
      {icon}
      {action.label}
    </button>
  );
}

function ActionRow({ actions }: { actions: Action[] }) {
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {actions.map((action) => <ActionButton key={action.label} action={action} />)}
    </div>
  );
}

function MiniHeader({
  scene,
  actions,
}: {
  scene: Scene;
  actions: Action[];
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[22px] font-bold tracking-tight text-[#0d1a2d]">{scene.title}</div>
        <p className="mt-1 text-[13px] text-muted-foreground">{scene.description}</p>
        {scene.footnote ? <p className="mt-1 text-[11px] text-muted-foreground">{scene.footnote}</p> : null}
      </div>
      <ActionRow actions={actions} />
    </div>
  );
}

function Metrics({ items, flat = false }: { items: Metric[]; flat?: boolean }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 xl:grid-cols-4', flat && 'gap-0 divide-x divide-[rgba(13,26,45,0.08)]')}>
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(
            flat ? 'px-4 py-1' : 'rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 shadow-card',
          )}
        >
          <div className="text-[12px] text-muted-foreground">{item.label}</div>
          <div className={cn(
            'mt-1 text-[22px] font-bold tabular-nums',
            item.tone === 'muted' && 'text-slate-400',
            item.tone === 'teal' && 'text-teal-600',
            item.tone === 'amber' && 'text-amber-600',
          )}>
            {item.value}
          </div>
        </div>
      ))}
    </div>
  );
}

function SearchField({ placeholder }: { placeholder: string }) {
  return (
    <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5">
      <Search size={14} className="shrink-0 text-muted-foreground" />
      <input
        placeholder={placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
      />
    </label>
  );
}

function Drop({ label }: { label: string }) {
  return (
    <div className="flex h-9 min-w-[140px] items-center justify-between gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[13px] text-[#0d1a2d]">
      <span className="truncate">{label}</span>
      <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
    </div>
  );
}

function DropGrid({ labels }: { labels: string[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
      {labels.map((label) => <Drop key={label} label={label} />)}
    </div>
  );
}

function PillRow({
  labels,
  active,
  onToggle,
}: {
  labels: string[];
  active: string | null;
  onToggle: (label: string) => void;
}) {
  return (
    <PagePillGroup>
      {labels.map((label) => (
        <button
          key={label}
          type="button"
          onClick={() => onToggle(label)}
          className={pagePillClass(active === label)}
        >
          {label}
        </button>
      ))}
    </PagePillGroup>
  );
}

function CheckRow({
  label,
  checked,
  onChange,
  onClear,
}: {
  label?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  onClear?: () => void;
}) {
  if (!label && !onClear) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {label ? (
        <label className="inline-flex h-9 items-center gap-2 text-[13px] text-[#0d1a2d]">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="h-3.5 w-3.5 accent-teal-600"
          />
          {label}
        </label>
      ) : null}
      {onClear ? (
        <button type="button" onClick={onClear} className="text-[12px] text-rose-600 hover:underline">
          清除
        </button>
      ) : null}
    </div>
  );
}

function ResultLine({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="text-[12px] text-muted-foreground">{text}</p>;
}

function FewDrops({ labels }: { labels: string[] }) {
  return (
    <>
      {labels.map((label) => <Drop key={label} label={label} />)}
    </>
  );
}

function GridFilters({ scene, checked, setChecked, pill, setPill, onClear }: FilterProps) {
  const many = scene.dropdowns.length > 4;
  return (
    <div className="space-y-3">
      {scene.metrics ? <Metrics items={scene.metrics} /> : null}
      {many ? (
        <div className="space-y-3">
          {scene.search ? <SearchField placeholder={scene.search} /> : null}
          {scene.groups ? scene.groups.map((group) => (
            <div key={group.label} className="space-y-1.5">
              <div className="text-[12px] font-medium text-muted-foreground">{group.label}</div>
              <DropGrid labels={group.items} />
            </div>
          )) : <DropGrid labels={scene.dropdowns} />}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {scene.search ? <SearchField placeholder={scene.search} /> : null}
          <FewDrops labels={scene.dropdowns} />
          {scene.checkbox ? (
            <CheckRow label={scene.checkbox} checked={checked} onChange={setChecked} />
          ) : null}
        </div>
      )}
      {scene.pills ? <PillRow labels={scene.pills} active={pill} onToggle={setPill} /> : null}
      {many ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CheckRow label={scene.checkbox} checked={checked} onChange={setChecked} onClear={onClear} />
          <ResultLine text={scene.result} />
        </div>
      ) : (
        <ResultLine text={scene.result} />
      )}
    </div>
  );
}

function CardFilters({ scene, checked, setChecked, pill, setPill, onClear, extraActions }: FilterProps & { extraActions: Action[] }) {
  return (
    <div className="space-y-3 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
      {extraActions.length > 0 ? (
        <div className="flex justify-end">
          <ActionRow actions={extraActions} />
        </div>
      ) : null}
      {scene.metrics ? <Metrics items={scene.metrics} flat /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {scene.search ? <SearchField placeholder={scene.search} /> : null}
        {scene.dropdowns.length <= 4 ? <FewDrops labels={scene.dropdowns} /> : null}
      </div>
      {scene.dropdowns.length > 4 ? <DropGrid labels={scene.dropdowns} /> : null}
      {scene.pills ? <PillRow labels={scene.pills} active={pill} onToggle={setPill} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CheckRow
          label={scene.checkbox}
          checked={checked}
          onChange={setChecked}
          onClear={scene.dropdowns.length > 4 || scene.checkbox ? onClear : undefined}
        />
        <ResultLine text={scene.result} />
      </div>
    </div>
  );
}

function FoldFilters({
  scene,
  checked,
  setChecked,
  pill,
  setPill,
  open,
  setOpen,
}: FilterProps & { open: boolean; setOpen: (value: boolean) => void }) {
  const visible = scene.visibleDrops ?? scene.dropdowns;
  const hidden = scene.dropdowns.filter((label) => !visible.includes(label));
  return (
    <div className="space-y-3">
      {scene.metrics ? <Metrics items={scene.metrics} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        {scene.search ? <SearchField placeholder={scene.search} /> : null}
        <FewDrops labels={visible} />
        {scene.checkbox ? <CheckRow label={scene.checkbox} checked={checked} onChange={setChecked} /> : null}
        {hidden.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className={cn(
              'inline-flex h-9 items-center rounded-md border px-3 text-[13px] font-medium',
              open ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-[rgba(13,26,45,0.14)] bg-white text-[#0d1a2d]',
            )}
          >
            {open ? '收起篩選' : `更多篩選 (${hidden.length})`}
          </button>
        ) : null}
      </div>
      {open && hidden.length > 0 ? <DropGrid labels={hidden} /> : null}
      {scene.pills ? <PillRow labels={scene.pills} active={pill} onToggle={setPill} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {scene.dropdowns.length > 4 ? (
          <button type="button" className="text-[12px] text-rose-600 hover:underline">清除</button>
        ) : <span />}
        <ResultLine text={scene.result} />
      </div>
    </div>
  );
}

type FilterProps = {
  scene: Scene;
  checked: boolean;
  setChecked: (value: boolean) => void;
  pill: string | null;
  setPill: (label: string) => void;
  onClear?: () => void;
};

function ScenePreview({ scene, variant }: { scene: Scene; variant: 'grid' | 'card' | 'fold' }) {
  const [checked, setChecked] = useState(false);
  const [pill, setPill] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const togglePill = (label: string) => setPill((current) => (current === label ? null : label));
  const clear = () => {
    setChecked(false);
    setPill(null);
    setOpen(false);
  };

  const headerActions = variant === 'card' ? scene.actions.filter((action) => action.primary) : scene.actions;
  const cardActions = variant === 'card' ? scene.actions.filter((action) => !action.primary) : [];

  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-[#f5f8fc] px-4 py-4">
      <MiniHeader scene={scene} actions={headerActions} />
      <div className="mt-4">
        {variant === 'grid' ? (
          <GridFilters scene={scene} checked={checked} setChecked={setChecked} pill={pill} setPill={togglePill} onClear={clear} />
        ) : null}
        {variant === 'card' ? (
          <CardFilters
            scene={scene}
            checked={checked}
            setChecked={setChecked}
            pill={pill}
            setPill={togglePill}
            onClear={clear}
            extraActions={cardActions}
          />
        ) : null}
        {variant === 'fold' ? (
          <FoldFilters
            scene={scene}
            checked={checked}
            setChecked={setChecked}
            pill={pill}
            setPill={togglePill}
            open={open}
            setOpen={setOpen}
          />
        ) : null}
      </div>
    </div>
  );
}

function Option({
  id,
  title,
  summary,
  variant,
}: {
  id: string;
  title: string;
  summary: string;
  variant: 'grid' | 'card' | 'fold';
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4">
      <div>
        <h2 className="text-[20px] font-bold tracking-tight">
          <span className="mr-2 text-teal-700">{id}</span>
          {title}
        </h2>
        <p className="mt-1 max-w-3xl text-[14px] leading-6 text-muted-foreground">{summary}</p>
      </div>
      <div className="space-y-4">
        {SCENES.map((scene) => <ScenePreview key={scene.id} scene={scene} variant={variant} />)}
      </div>
    </section>
  );
}

export function LayoutChromeLabPage() {
  return (
    <div className="space-y-8 pb-16">
      <PageHeader
        kicker="暫時頁"
        title="指標、篩選與按鈕"
        description="同一套規則套在四種頁上：篩選很多的美食 KOL、搜尋加分類 pill 的藝人列表、有指標卡的 Pitching，以及按鈕在工具列的 Google Ads。頁首標題在正式頁是 32px，這裡縮成 22px，方便一次看完。"
      />

      <div className="flex flex-wrap gap-2">
        {[
          ['A', '格線篩選'],
          ['B', '一張工作卡'],
          ['C', '常用一列，其餘收起'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="inline-flex h-8 items-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-3 text-[12px] font-medium text-[#0d1a2d] hover:border-teal-300"
          >
            <span className="mr-1.5 text-teal-700">{id}</span>
            {label}
          </button>
        ))}
      </div>

      <Option
        id="A"
        variant="grid"
        title="動作在頁首，篩選用格線"
        summary="新增、匯入、下載、更新都留在頁首右側。四個以內的下拉跟搜尋同一列。超過四個就改成同寬格線，美食 KOL 再分成基本、社群、合作。指標卡只在有數字的頁出現。Pill、核取方塊和清除永遠在篩選下面，不跟下拉搶高度。"
      />
      <Option
        id="B"
        variant="card"
        title="新增留在頁首，其餘收進一張卡"
        summary="只有「新增」這種主動作留在頁首。匯入、不錄用、下載、更新放進白卡右上，跟篩選在一起。指標在卡裡改成一條矮列。下拉多的時候仍然用同寬格線。整頁只會多出一塊工作區。"
      />
      <Option
        id="C"
        variant="fold"
        title="常用一列，其餘收起"
        summary="頁首一樣放全部按鈕。搜尋、最多三個常用下拉、核取方塊排成一列。美食 KOL 和 Google Ads 其餘的下拉放在「更多篩選」裡，預設收起，可以點開。藝人列表和 Pitching 本來就少，不會出現那個按鈕。分類 pill 永遠露在外面。"
      />
    </div>
  );
}
