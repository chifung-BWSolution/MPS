import { useToolResultRoute } from '@/hooks/useToolResultRoute';
import { filmPromptRouteConfig, type FilmPromptKind } from '@/lib/filmPromptRoute';

/**
 * 分鏡／聲演提示詞的「輸入表單 ↔ 結果頁」切換。
 * 實際解析與組裝由共用的 useToolResultRoute 負責。
 */
export function useFilmPromptRoute(kind: FilmPromptKind) {
  const config = filmPromptRouteConfig(kind);
  return useToolResultRoute(config.path, config.baseHash);
}
