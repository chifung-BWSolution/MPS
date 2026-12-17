/**
 * 全局搜尋的純邏輯：把四個資料來源正規化成同一種結果列，再做分組與關鍵字過濾。
 *
 * 這個檔不碰 React、Supabase 或 window，方便用 Node 直接跑測試；
 * 實際取數與跳轉由 GlobalSearchPalette 負責。
 */

export type GlobalSearchGroup = 'projects' | 'quotes' | 'tools';

export const GLOBAL_SEARCH_GROUPS: readonly GlobalSearchGroup[] = ['projects', 'quotes', 'tools'];

export const GLOBAL_SEARCH_GROUP_LABELS: Record<GlobalSearchGroup, string> = {
  projects: '項目',
  quotes: '報價',
  tools: '工具',
};

export type GlobalSearchTarget =
  | { kind: 'hash'; hash: string }
  | { kind: 'external'; url: string };

export type GlobalSearchEntry = {
  /** 跨來源唯一，例如 `master:xxx`、`client:xxx`。 */
  id: string;
  group: GlobalSearchGroup;
  /** 右側的來源標籤：我的項目、市場項目、活動報價、工具… */
  typeLabel: string;
  label: string;
  sublabel: string;
  /** 狀態或附加資訊；空字串不顯示。 */
  meta: string;
  /** 已轉小寫的完整可搜尋文字。 */
  haystack: string;
  target: GlobalSearchTarget;
};

export type GlobalSearchSection = {
  group: GlobalSearchGroup;
  label: string;
  items: GlobalSearchEntry[];
};

export type GlobalSearchProjectType = {
  id: string;
  code?: string | null;
  display?: string | null;
  section: string;
};

export type MasterProjectSearchInput = {
  id: string;
  name: string;
  clientName?: string | null;
  status?: string | null;
  relatedType?: string | null;
  kindLabel?: string | null;
};

export type ClientProjectSearchInput = {
  id: string;
  pitchingId?: string | null;
  displayName: string;
  clientName?: string | null;
  companyNameZh?: string | null;
  companyNameEn?: string | null;
  webandsystemName?: string | null;
  projectTypeId?: string | null;
  status?: string | null;
};

export type QuotationDocSearchInput = {
  id: string;
  fileName: string;
  projectDisplayName?: string | null;
  projectClientName?: string | null;
  docTypeDisplay?: string | null;
  fileUrl?: string | null;
};

export type EventQuoteSearchInput = {
  id?: string | null;
  quoteNo?: string | null;
  title?: string | null;
  customerName?: string | null;
  status?: string | null;
};

export type WebQuoteSearchInput = {
  id?: string | null;
  no?: string | null;
  title?: string | null;
  client?: string | null;
  status?: string | null;
};

export type ToolSearchInput = {
  id: string;
  label: string;
  subtitle?: string | null;
  description?: string | null;
};

export type GlobalSearchInput = {
  masterProjects?: readonly MasterProjectSearchInput[];
  clientProjects?: readonly ClientProjectSearchInput[];
  projectTypes?: readonly GlobalSearchProjectType[];
  quotationDocs?: readonly QuotationDocSearchInput[];
  eventQuotes?: readonly EventQuoteSearchInput[];
  webQuotes?: readonly WebQuoteSearchInput[];
  tools?: readonly ToolSearchInput[];
};

export type ClientProjectSection = 'quotation' | 'system-dev';
export type ClientProjectPage = 'pitching' | 'projects';

const RELATED_TYPE_LABELS: Record<string, string> = {
  webandsystem: '網站／系統',
  quotation_client: '客戶項目',
  vchannel: '影片頻道',
  manual: '自訂',
};

const PITCHING_STATUS_LABELS: Record<string, string> = {
  initial: '初步',
  following_up: '跟進中',
  confirmed: '已確認',
  closed: '已結案',
};

const QUOTE_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  sent: '已發送',
  declined: '已拒絕',
  revision: '待修改',
  customer_signed: '客戶已簽署',
  completed: '雙方已簽署',
  voided: '已作廢',
  superseded: '已取代',
};

const SECTION_LABELS: Record<ClientProjectSection, string> = {
  quotation: '市場項目',
  'system-dev': '開發項目',
};

function clean(value: string | null | undefined): string {
  const text = (value ?? '').trim();
  return text === '—' ? '' : text;
}

function joinParts(parts: Array<string | null | undefined>): string {
  return parts.map(clean).filter(Boolean).join(' · ');
}

function hashTarget(hash: string): GlobalSearchTarget {
  return { kind: 'hash', hash };
}

function makeEntry(input: {
  id: string;
  group: GlobalSearchGroup;
  typeLabel: string;
  label: string;
  sublabel?: string;
  meta?: string;
  keywords: Array<string | null | undefined>;
  target: GlobalSearchTarget;
}): GlobalSearchEntry {
  const label = clean(input.label) || '未命名';
  const sublabel = clean(input.sublabel);
  const meta = clean(input.meta);
  const typeLabel = clean(input.typeLabel);
  const haystack = [label, sublabel, meta, typeLabel, ...input.keywords.map(clean)]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return {
    id: input.id,
    group: input.group,
    typeLabel,
    label,
    sublabel,
    meta,
    haystack,
    target: input.target,
  };
}

/** 依項目類型目錄判斷客戶項目屬於市場項目還是開發項目；查不到時退回代碼前綴。 */
export function resolveClientProjectSection(
  projectTypeRef: string | null | undefined,
  types: readonly GlobalSearchProjectType[] = [],
): ClientProjectSection {
  const ref = clean(projectTypeRef);
  if (!ref) return 'quotation';
  const type = types.find((item) => item.id === ref || clean(item.code) === ref);
  if (type) return type.section === 'system-dev' ? 'system-dev' : 'quotation';
  return ref.toLowerCase().startsWith('bwt_') ? 'system-dev' : 'quotation';
}

/** 與 quotationProjectSubModule 相同：已確認／已結案進 Project，其餘進 Pitching。 */
export function resolveClientProjectPage(status: string | null | undefined): ClientProjectPage {
  const value = clean(status);
  return value === 'confirmed' || value === 'closed' ? 'projects' : 'pitching';
}

export function buildClientProjectHash(
  projectId: string,
  status: string | null | undefined,
  projectTypeRef: string | null | undefined,
  types: readonly GlobalSearchProjectType[] = [],
): string {
  const section = resolveClientProjectSection(projectTypeRef, types);
  const page = resolveClientProjectPage(status);
  return `${section}/${page}?id=${encodeURIComponent(projectId.trim())}`;
}

export function buildGlobalSearchEntries(input: GlobalSearchInput): GlobalSearchEntry[] {
  const entries: GlobalSearchEntry[] = [];
  const types = input.projectTypes ?? [];

  for (const project of input.masterProjects ?? []) {
    const id = clean(project.id);
    const name = clean(project.name);
    if (!id || !name) continue;
    const related = clean(project.relatedType);
    const kindLabel = clean(project.kindLabel) || RELATED_TYPE_LABELS[related] || related;
    entries.push(
      makeEntry({
        id: `master:${id}`,
        group: 'projects',
        typeLabel: '我的項目',
        label: name,
        sublabel: clean(project.clientName),
        meta: kindLabel,
        keywords: [project.id, project.status, project.clientName, related, kindLabel],
        target: hashTarget(`dashboard/project-detail?id=${encodeURIComponent(id)}`),
      }),
    );
  }

  for (const project of input.clientProjects ?? []) {
    const id = clean(project.id);
    if (!id) continue;
    const section = resolveClientProjectSection(project.projectTypeId, types);
    const statusLabel = PITCHING_STATUS_LABELS[clean(project.status)] || clean(project.status);
    const client =
      clean(project.clientName) || clean(project.companyNameZh) || clean(project.companyNameEn);
    entries.push(
      makeEntry({
        id: `client:${id}`,
        group: 'projects',
        typeLabel: SECTION_LABELS[section],
        label: clean(project.displayName),
        sublabel: joinParts([client, project.pitchingId]),
        meta: statusLabel,
        keywords: [
          project.id,
          project.pitchingId,
          project.clientName,
          project.companyNameZh,
          project.companyNameEn,
          project.webandsystemName,
          project.status,
          statusLabel,
          SECTION_LABELS[section],
        ],
        target: hashTarget(
          buildClientProjectHash(id, project.status, project.projectTypeId, types),
        ),
      }),
    );
  }

  for (const doc of input.quotationDocs ?? []) {
    const id = clean(doc.id);
    const fileUrl = clean(doc.fileUrl);
    const fileName = clean(doc.fileName);
    if (!id || !fileName || !fileUrl) continue;
    const docType = clean(doc.docTypeDisplay) || '報價單';
    entries.push(
      makeEntry({
        id: `doc:${id}`,
        group: 'quotes',
        typeLabel: docType,
        label: fileName,
        sublabel: joinParts([doc.projectDisplayName, doc.projectClientName]),
        keywords: [
          doc.id,
          doc.projectDisplayName,
          doc.projectClientName,
          doc.docTypeDisplay,
          docType,
        ],
        target: { kind: 'external', url: fileUrl },
      }),
    );
  }

  for (const quote of input.eventQuotes ?? []) {
    const id = clean(quote.id);
    if (!id) continue;
    const no = clean(quote.quoteNo);
    const customer = clean(quote.customerName);
    const statusLabel = QUOTE_STATUS_LABELS[clean(quote.status)] || clean(quote.status);
    entries.push(
      makeEntry({
        id: `event-quote:${id}`,
        group: 'quotes',
        typeLabel: '活動報價',
        label: clean(quote.title) || no || '未命名報價',
        sublabel: joinParts([no, customer]),
        meta: statusLabel,
        keywords: [quote.id, no, quote.title, quote.customerName, quote.status, statusLabel, '活動報價'],
        target: hashTarget(`tools-center/quote-event?edit=${encodeURIComponent(id)}`),
      }),
    );
  }

  for (const quote of input.webQuotes ?? []) {
    const id = clean(quote.id);
    if (!id) continue;
    const no = clean(quote.no);
    const client = clean(quote.client);
    const statusLabel = QUOTE_STATUS_LABELS[clean(quote.status)] || clean(quote.status);
    entries.push(
      makeEntry({
        id: `web-quote:${id}`,
        group: 'quotes',
        typeLabel: '開發報價',
        label: clean(quote.title) || clean(quote.client) || no || '未命名報價',
        sublabel: joinParts([no, client]),
        meta: statusLabel,
        keywords: [quote.id, no, quote.title, quote.client, quote.status, statusLabel, '開發報價'],
        target: hashTarget(`tools-center/quote-web?edit=${encodeURIComponent(id)}`),
      }),
    );
  }

  for (const tool of input.tools ?? []) {
    const id = clean(tool.id);
    const label = clean(tool.label);
    if (!id || !label) continue;
    entries.push(
      makeEntry({
        id: `tool:${id}`,
        group: 'tools',
        typeLabel: '工具',
        label,
        sublabel: clean(tool.subtitle),
        keywords: [id, tool.subtitle, tool.description],
        target: hashTarget(`tools-center/${encodeURIComponent(id)}`),
      }),
    );
  }

  return entries;
}

function matchScore(entry: GlobalSearchEntry, query: string): number {
  const label = entry.label.toLowerCase();
  if (label === query) return 3;
  if (label.startsWith(query)) return 2;
  if (label.includes(query)) return 1;
  return 0;
}

/**
 * 逐字詞 AND 比對；空查詢保留各組原始順序。
 * 每組最多回傳 limitPerGroup 筆，避免一次列出整個資料庫。
 */
export function filterGlobalSearchEntries(
  entries: readonly GlobalSearchEntry[],
  query: string,
  limitPerGroup = 8,
): GlobalSearchEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const buckets: Record<GlobalSearchGroup, GlobalSearchEntry[]> = {
    projects: [],
    quotes: [],
    tools: [],
  };

  for (const entry of entries) {
    if (tokens.length === 0 || tokens.every((token) => entry.haystack.includes(token))) {
      buckets[entry.group].push(entry);
    }
  }

  if (tokens.length > 0) {
    const phrase = tokens.join(' ');
    for (const group of GLOBAL_SEARCH_GROUPS) {
      buckets[group].sort((a, b) => matchScore(b, phrase) - matchScore(a, phrase));
    }
  }

  const limit = Math.max(0, Math.floor(limitPerGroup));
  return GLOBAL_SEARCH_GROUPS.flatMap((group) => buckets[group].slice(0, limit));
}

export function groupGlobalSearchResults(
  entries: readonly GlobalSearchEntry[],
  query: string,
  limitPerGroup = 8,
): GlobalSearchSection[] {
  const filtered = filterGlobalSearchEntries(entries, query, limitPerGroup);
  const sections: GlobalSearchSection[] = [];
  for (const group of GLOBAL_SEARCH_GROUPS) {
    const items = filtered.filter((entry) => entry.group === group);
    if (items.length === 0) continue;
    sections.push({ group, label: GLOBAL_SEARCH_GROUP_LABELS[group], items });
  }
  return sections;
}
