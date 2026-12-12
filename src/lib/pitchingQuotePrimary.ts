/**
 * 主要報價（Primary Quote）指標與選擇規則。
 *
 * 純函數、零依賴，方便 node 直接測試；IO 在 `pitchingQuoteSync`，
 * 聚合在 `usePitchingQuoteSummary`。
 */

/** 主要報價指標；兩欄一起有值，null 代表未指定。 */
export type PrimaryQuoteRef = { kind: string; id: string } | null;

/**
 * 在報價清單裡選主要報價。
 *
 * `quotes` 必須已按更新時間新到舊排好——未指定或指定的報價已不存在時回第一筆。
 */
export function pickPrimaryQuote<T extends { kind: string; id: string }>(
  quotes: readonly T[],
  primary?: PrimaryQuoteRef,
): T | null {
  if (!quotes.length) return null;
  if (primary?.id) {
    const matched = quotes.find((quote) => quote.kind === primary.kind && quote.id === primary.id);
    if (matched) return matched;
  }
  return quotes[0] ?? null;
}
