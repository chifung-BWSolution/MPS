/**
 * 報價單強制關聯客戶項目 · 純規則（無 React／supabase 依賴，可直接被 node 測試 import）。
 *
 * 報價單的 project_id → quotation_client_project.id。所有入口都必須先取得非空
 * project_id；這個檔集中放「是否已關聯」「篩選項目」「深連結參數」等可測規則。
 */

export type QuoteProjectKind = 'event' | 'web';
export type QuoteProjectPickerMode = 'create' | 'import' | 'duplicate' | 'bind';
export type QuoteProjectSection = 'quotation' | 'system-dev';

export const QUOTE_PROJECT_REQUIRED_MESSAGE = '請先關聯客戶項目';

export function normalizeQuoteProjectId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isQuoteProjectLinked(value: unknown): boolean {
  return normalizeQuoteProjectId(value).length > 0;
}

/** 取得合法 project_id；空白、null、undefined 一律 throw。 */
export function requireQuoteProjectId(
  value: unknown,
  message: string = QUOTE_PROJECT_REQUIRED_MESSAGE,
): string {
  const id = normalizeQuoteProjectId(value);
  if (!id) throw new Error(message);
  return id;
}

/** 已有關聯的報價不允許被改寫成空值（解除關聯）。 */
export function canWriteQuoteProjectId(previousProjectId: unknown, nextProjectId: unknown): boolean {
  if (!isQuoteProjectLinked(nextProjectId)) return false;
  if (isQuoteProjectLinked(previousProjectId) && !isQuoteProjectLinked(nextProjectId)) return false;
  return true;
}

export function quoteProjectSectionForKind(kind: QuoteProjectKind): QuoteProjectSection {
  return kind === 'web' ? 'system-dev' : 'quotation';
}

export type QuoteProjectScopeRecord = {
  projectTypeId?: string | null;
  projectTypes?: readonly string[] | null;
};

function projectTypeRefs(record: QuoteProjectScopeRecord): string[] {
  const raw =
    record.projectTypes && record.projectTypes.length > 0
      ? record.projectTypes
      : record.projectTypeId
        ? [record.projectTypeId]
        : [];
  return raw.map((item) => String(item).trim()).filter(Boolean);
}

/** 沒有專案類型的舊資料視為可歸類，兩邊都看得到。 */
export function matchesQuoteProjectScope(
  record: QuoteProjectScopeRecord,
  allowed: readonly string[],
): boolean {
  const refs = projectTypeRefs(record);
  if (refs.length === 0) return true;
  const allowedSet = new Set(allowed.map((item) => String(item).trim()).filter(Boolean));
  if (allowedSet.size === 0) return true;
  return refs.some((ref) => allowedSet.has(ref));
}

export function filterProjectsForQuoteKind<T extends QuoteProjectScopeRecord>(
  records: readonly T[],
  allowed: readonly string[],
  showAll = false,
): T[] {
  if (showAll) return [...records];
  return records.filter((record) => matchesQuoteProjectScope(record, allowed));
}

export function quoteProjectPickerCopy(
  mode: QuoteProjectPickerMode,
  kind: QuoteProjectKind,
): { title: string; confirmLabel: string; description: string } {
  const kindLabel = kind === 'web' ? '開發報價單' : '活動報價單';
  if (mode === 'import') {
    return {
      title: '選擇匯入目標客戶項目',
      confirmLabel: '匯入到此項目',
      description: '匯入的報價單必須歸屬到一個客戶項目。',
    };
  }
  if (mode === 'duplicate') {
    return {
      title: '選擇複製目標客戶項目',
      confirmLabel: '複製到此項目',
      description: '複製出的報價單會關聯到你選擇的客戶項目。',
    };
  }
  if (mode === 'bind') {
    return {
      title: '選擇關聯客戶項目',
      confirmLabel: '關聯到此事項',
      description: '選擇要補綁的客戶項目。',
    };
  }
  return {
    title: `選擇客戶項目並建立${kindLabel}`,
    confirmLabel: '選擇項目並建立報價單',
    description: '每張報價單都必須關聯客戶項目；也可以直接新增客戶項目。',
  };
}

export function readQuoteToolParam(name: string, hash?: string): string {
  const value = hash ?? (typeof window === 'undefined' ? '' : window.location.hash);
  const raw = (value || '').replace(/^#/, '');
  const index = raw.indexOf('?');
  if (index === -1) return '';
  return new URLSearchParams(raw.slice(index + 1)).get(name)?.trim() ?? '';
}

export function buildQuoteToolEditHash(kind: QuoteProjectKind, quoteId: string): string {
  const id = quoteId.trim();
  const path = kind === 'event' ? 'tools-center/quote-event' : 'tools-center/quote-web';
  return id ? `#${path}?edit=${encodeURIComponent(id)}` : `#${path}`;
}

/**
 * 解析 `#tools-center/quote-event?pitching=<id>&edit=<id>` 類型的深連結。
 * 同時存在時以 `edit` 優先（直接開既有報價單）。
 */
export function parseQuoteToolLink(hash: string): { pitchingId: string; editId: string } {
  return {
    pitchingId: readQuoteToolParam('pitching', hash),
    editId: readQuoteToolParam('edit', hash),
  };
}
