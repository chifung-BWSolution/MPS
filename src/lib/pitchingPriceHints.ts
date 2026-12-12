/**
 * 歷史報價的價格區間聚合（純函數）。
 *
 * 用途：AI 估價時把同類型專案過去成交的單價區間丟給模型當參考，
 * 避免每次都憑空給價。樣本太少的分組直接丟棄，不用單一報價冒充行情。
 */

export type PriceHintSample = {
  name: string;
  category?: string;
  price: number;
};

export type PriceHint = {
  name: string;
  category: string;
  min: number;
  median: number;
  max: number;
  sample: number;
};

export type BuildPriceHintsOptions = {
  /** 樣本數低於這個值就不採用。預設 2。 */
  minSamples?: number;
  /** 最多輸出幾組。預設 30。 */
  maxItems?: number;
};

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function median(sorted: number[]): number {
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

/** 按「分類 + 項目名稱」分組，算最低／中位／最高與樣本數。 */
export function buildPriceHints(
  samples: ReadonlyArray<PriceHintSample>,
  options: BuildPriceHintsOptions = {},
): PriceHint[] {
  const minSamples = Math.max(1, options.minSamples ?? 2);
  const maxItems = Math.max(1, options.maxItems ?? 30);

  const buckets = new Map<string, { name: string; category: string; prices: number[] }>();
  for (const sample of samples) {
    const name = (sample.name || '').trim();
    const price = Number(sample.price);
    if (!name || !Number.isFinite(price) || price <= 0) continue;
    const category = (sample.category || '').trim();
    const key = `${category.toLowerCase()}||${normalizeName(name)}`;
    const bucket = buckets.get(key) ?? { name, category, prices: [] };
    bucket.prices.push(Math.round(price));
    buckets.set(key, bucket);
  }

  const hints: PriceHint[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.prices.length < minSamples) continue;
    const sorted = [...bucket.prices].sort((a, b) => a - b);
    hints.push({
      name: bucket.name,
      category: bucket.category,
      min: sorted[0],
      median: median(sorted),
      max: sorted[sorted.length - 1],
      sample: sorted.length,
    });
  }

  return hints
    .sort((a, b) => b.sample - a.sample || a.name.localeCompare(b.name))
    .slice(0, maxItems);
}
