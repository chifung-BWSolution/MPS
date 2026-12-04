import { useToolResultRoute } from '@/hooks/useToolResultRoute';
import { CROSSPOST_BASE_HASH, CROSSPOST_PATH } from '@/lib/crosspostRoute';

/** AI跨平台一稿多發的「輸入表單 ↔ 結果頁」切換。 */
export function useCrosspostRoute() {
  return useToolResultRoute(CROSSPOST_PATH, CROSSPOST_BASE_HASH);
}
