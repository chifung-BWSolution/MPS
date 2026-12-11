import type {
  AltImageCandidate,
  AltPageContext,
  AltRow,
  AltRunRow,
  AltSuggestionRow,
} from '@/lib/altTypes.ts';

const ALT_PILOT_HASH = '#tools-center/alt-pilot';

export function readAltPilotHash(): URLSearchParams {
  const raw = window.location.hash.replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex < 0) return new URLSearchParams();
  return new URLSearchParams(raw.slice(queryIndex + 1));
}

function writeAltPilotHash(params: URLSearchParams): void {
  const query = params.toString();
  const next = query ? `${ALT_PILOT_HASH}?${query}` : ALT_PILOT_HASH;
  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next);
  }
}

export function readRunIdFromHash(): string | null {
  return readAltPilotHash().get('run');
}

export function replaceRunHash(runId: string | null): void {
  const params = readAltPilotHash();
  if (runId) params.set('run', runId);
  else params.delete('run');
  writeAltPilotHash(params);
}

export function readAltPilotView(): 'single' | 'batch' {
  return readAltPilotHash().get('view') === 'batch' ? 'batch' : 'single';
}

export function replaceAltPilotView(view: 'single' | 'batch'): void {
  const params = readAltPilotHash();
  if (view === 'batch') params.set('view', 'batch');
  else params.delete('view');
  writeAltPilotHash(params);
}

export function readBatchRunIdsFromHash(): string[] {
  const raw = readAltPilotHash().get('batch') || '';
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 10);
}

export function replaceBatchRunHash(runIds: readonly string[]): void {
  const params = readAltPilotHash();
  const ids = runIds.map((id) => id.trim()).filter(Boolean).slice(0, 10);
  if (ids.length > 0) params.set('batch', ids.join(','));
  else params.delete('batch');
  writeAltPilotHash(params);
}

/** 依建立時間把同一輪盤點收成最多 10 頁；中間停超過 2 分鐘就視為另一次分析。 */
export function latestBatchRunIds(runs: readonly AltRunRow[]): string[] {
  const sorted = [...runs].sort(
    (left, right) => Date.parse(right.created_at) - Date.parse(left.created_at),
  );
  const ids: string[] = [];
  let previous = 0;
  for (const run of sorted) {
    const at = Date.parse(run.created_at);
    if (!Number.isFinite(at)) continue;
    if (ids.length > 0 && previous - at > 2 * 60 * 1000) break;
    ids.push(run.id);
    previous = at;
    if (ids.length >= 10) break;
  }
  return ids.reverse();
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat('zh-HK', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return value;
  }
}

export function formatPercent(value: number): string {
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

export function pageFromRunRow(run: AltRunRow): AltPageContext {
  return {
    url: run.page_url,
    host: run.page_host,
    title: run.page_title,
    description: '',
    lang: run.page_lang,
    canonical: '',
    ogTitle: '',
    ogDescription: '',
    h1: '',
    h2s: [],
    h3s: [],
    paragraphs: [],
    wordCount: 0,
    summary: run.context_summary,
    imageCount: run.image_count,
    skippedImageCount: 0,
    backgroundImageCount: 0,
    truncated: false,
    evidence: run.page_evidence ?? null,
    renderMode: run.render_mode === 'rendered' ? 'rendered' : 'static',
  };
}

export function imageFromSuggestion(suggestion: AltSuggestionRow): AltImageCandidate {
  return {
    url: suggestion.image_url,
    filename: suggestion.filename,
    location: suggestion.location,
    currentAlt: suggestion.current_alt,
    hasAltAttr: suggestion.current_alt.length > 0,
    width: null,
    height: null,
    ariaHidden: false,
    role: '',
    decorative: suggestion.decorative,
    skipReason: null,
    nearbyHeading: '',
    nearbyCaption: '',
    nearbyParagraph: suggestion.context_excerpt,
    imageKey: suggestion.image_key || suggestion.image_url,
    occurrenceIndex: suggestion.occurrence_index,
    domPath: suggestion.dom_path,
    sourceAttributes: suggestion.source_attributes,
    resolvedSrcset: suggestion.resolved_srcset,
    contextBefore: suggestion.context_before,
    contextAfter: suggestion.context_after,
    contextBeforeChars: suggestion.context_before_chars,
    contextAfterChars: suggestion.context_after_chars,
    localContextLimited: !suggestion.context_before && !suggestion.context_after &&
      !suggestion.context_excerpt,
    localEvidence: suggestion.local_evidence,
    localEvidenceIds: suggestion.local_evidence.map((evidence) => evidence.id),
    pageEvidenceId: suggestion.page_evidence?.id || '',
    keywordCandidateIds: suggestion.keyword_candidates.map((candidate) => candidate.id),
    decorativeReason: suggestion.decorative_reason,
    platformMappingStatus: suggestion.platform_mapping_status,
    platformHint: '',
  };
}

/** 圖片實例的 UI 身分：優先 image_key（同 URL 多實例才不會互相覆蓋）。 */
export function imageIdentity(image: Pick<AltImageCandidate, 'imageKey' | 'url'>): string {
  return image.imageKey || image.url;
}

const WEAK_ALT_PATTERN =
  /^(alt(\s*image)?|image|img|photo|picture|pic|screenshot|banner|icon|logo|圖|圖片|圖檔|照片)$/i;

/**
 * 「ALT 品質不佳」：空的、佔位詞（Alt image／image／photo）、或短到沒有描述力。
 * 這一條決定掃描後預設勾選誰——已寫妥的 ALT 不該被全選覆蓋。
 */
export function isWeakAlt(alt: string | null | undefined): boolean {
  const value = (alt || '').trim();
  if (!value) return true;
  return WEAK_ALT_PATTERN.test(value) || value.length < 4;
}

/** 掃描完成後預設勾選的圖片：未寫 ALT 或 ALT 品質不佳；已寫好的與純裝飾圖不動。 */
export function shouldSelectByDefault(image: AltImageCandidate): boolean {
  if (image.decorative || image.skipReason) return false;
  return isWeakAlt(image.currentAlt);
}

export function suggestionIdentity(suggestion: Pick<AltSuggestionRow, 'image_key' | 'image_url'>): string {
  return suggestion.image_key || suggestion.image_url;
}

export function rowsFromSuggestions(suggestions: AltSuggestionRow[]): AltRow[] {
  return suggestions.map((suggestion) => ({
    image: imageFromSuggestion(suggestion),
    suggestion,
  }));
}

export function isSelectableRow(row: AltRow): boolean {
  return (
    !row.image.skipReason &&
    row.suggestion?.status !== 'approved' &&
    row.suggestion?.status !== 'rejected'
  );
}

export function isPendingRow(row: AltRow): boolean {
  return Boolean(
    row.suggestion &&
      (row.suggestion.status === 'pending' || row.suggestion.status === 'failed'),
  );
}

export function displayAlt(suggestion: AltSuggestionRow | null): string {
  if (!suggestion) return '';
  return (suggestion.final_alt || suggestion.suggested_alt || '').trim();
}

/** 分析快照只有圖片、還沒寫出 ALT。pending 且沒有模型結果時不算已生成。 */
export function hasGeneratedAlt(suggestion: AltSuggestionRow | null | undefined): boolean {
  if (!suggestion) return false;
  if (suggestion.status !== 'pending') return true;
  if ((suggestion.provider || '').trim()) return true;
  return displayAlt(suggestion).length > 0;
}

/** 營運流程不需要「批准」：已生成且有名稱／裝飾圖空 alt 就可以直接匯出。 */
export function isExportableSuggestion(suggestion: AltSuggestionRow | null): boolean {
  if (!suggestion) return false;
  if (suggestion.status !== 'pending' && suggestion.status !== 'approved' && suggestion.status !== 'exported') {
    return false;
  }
  return suggestion.decorative || displayAlt(suggestion).length > 0;
}
