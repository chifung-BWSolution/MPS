/** Show a number with at most `maximumFractionDigits` decimal places. Trailing zeros are omitted. */
export function formatUpToFractionDigits(
  value: number,
  maximumFractionDigits = 2,
  options?: { useGrouping?: boolean },
): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits,
    useGrouping: options?.useGrouping ?? true,
  });
}

/** Prefix currency amounts with `$` for UI display. At most 2 decimal places. */
export function formatMoneyAmount(
  amount: number,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number },
): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: options?.minimumFractionDigits ?? 0,
    maximumFractionDigits: options?.maximumFractionDigits ?? 2,
  })}`;
}

export function formatMoneyFromMicros(micros: number): string {
  return formatMoneyAmount(micros / 1_000_000);
}
