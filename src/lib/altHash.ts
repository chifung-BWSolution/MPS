/**
 * ALT Pilot · 穩定雜湊（瀏覽器、Node、Deno 共用）
 *
 * 用途是「同一件事產生同一個鍵」，不是密碼學雜湊：
 *   - image_key：頁面 + 圖片 URL + occurrence → 同頁多實例各有獨立鍵
 *   - page_evidence_id：頁面 + 內容簽章
 *   - idempotency_key：同步項目的去重鍵
 *
 * 為什麼不用 crypto.subtle：analyzePage 是同步純函式，Edge Function 與前端
 * 都要能呼叫。FNV-1a 以兩個不同 offset basis 各跑一次，組 32 個 hex 字元，
 * 對單頁幾百張圖的碰撞風險可忽略；它不是安全邊界，資料表另有 run_id 範圍。
 */

const FNV_OFFSET_A = 0xcbf29ce484222325n;
const FNV_OFFSET_B = 0x84222325cbf29ce4n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

const encoder = new TextEncoder();

function fnv1a64Bytes(bytes: Uint8Array, offset: bigint): bigint {
  let hash = offset;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash;
}

function toHex(value: bigint): string {
  return value.toString(16).padStart(16, '0');
}

/** 32 個 hex 字元的穩定雜湊；同一輸入永遠得到同一輸出。 */
export function stableHashHex(input: string): string {
  const bytes = encoder.encode(String(input ?? ''));
  return `${toHex(fnv1a64Bytes(bytes, FNV_OFFSET_A))}${toHex(fnv1a64Bytes(bytes, FNV_OFFSET_B))}`;
}

/** 取前 n 個 hex 字元，給人看的短鍵（UI、log）。 */
export function shortHash(input: string, length = 8): string {
  return stableHashHex(input).slice(0, Math.max(1, Math.min(32, length)));
}

/**
 * 圖片實例鍵。`occurrenceIndex` 是這張圖在同頁所有可處理實例中的順序，
 * 所以同一個 URL 出現兩次會得到兩個不同的鍵。
 */
export function buildImageKey(pageUrl: string, imageUrl: string, occurrenceIndex: number): string {
  return `ik_${stableHashHex(`${String(pageUrl ?? '').trim()}\u0001${String(imageUrl ?? '').trim()}\u0001${Math.max(0, Math.trunc(occurrenceIndex))}`).slice(0, 24)}`;
}

export function buildPageEvidenceId(pageUrl: string, contentSignature: string): string {
  return `pe_${stableHashHex(`${String(pageUrl ?? '').trim()}\u0001${String(contentSignature ?? '')}`).slice(0, 24)}`;
}

export function buildLocalEvidenceId(imageKey: string, kind: string, index: number): string {
  return `le_${stableHashHex(`${imageKey}\u0001${kind}\u0001${index}`).slice(0, 12)}${index}`;
}

export function buildKeywordCandidateId(siteId: string, keyword: string): string {
  return `kw_${stableHashHex(`${String(siteId ?? '')}\u0001${String(keyword ?? '').trim().toLowerCase()}`).slice(0, 16)}`;
}

/** 同步 idempotency key：同一頁、同一實例、同一目標 ALT 只會寫一次。 */
export function buildSyncIdempotencyKey(parts: {
  pageUrl: string;
  imageKey: string;
  targetAlt: string;
  externalObjectId?: string;
}): string {
  const raw = [
    String(parts.pageUrl ?? '').trim(),
    String(parts.imageKey ?? '').trim(),
    String(parts.targetAlt ?? '').trim(),
    String(parts.externalObjectId ?? '').trim(),
  ].join('\u0001');
  return `sync_${stableHashHex(raw).slice(0, 32)}`;
}

/** 分析基線：平台讀回的 ALT + 圖片 URL；用來偵測「分析後被別人改過」。 */
export function buildBaselineHash(input: {
  imageUrl: string;
  currentAlt: string;
  externalObjectId?: string;
}): string {
  return stableHashHex(
    [
      String(input.imageUrl ?? '').trim(),
      String(input.currentAlt ?? '').trim(),
      String(input.externalObjectId ?? '').trim(),
    ].join('\u0001'),
  ).slice(0, 32);
}
