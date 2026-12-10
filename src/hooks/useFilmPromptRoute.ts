import { useToolResultRoute } from '@/hooks/useToolResultRoute';
import { filmPromptRouteConfig, type FilmPromptKind } from '@/lib/filmPromptRoute';
import { useToolHost } from '@/components/tools-center/ToolHostContext';

/**
 * 分鏡／聲演提示詞的「輸入表單 ↔ 結果頁」切換。
 * 實際解析與組裝由共用的 useToolResultRoute 負責；
 * 網址前綴跟著工具目前的宿主模塊（工具中心或影片製作）。
 */
export function useFilmPromptRoute(kind: FilmPromptKind) {
  const { module } = useToolHost();
  const config = filmPromptRouteConfig(kind, module);
  return useToolResultRoute(config.path, config.baseHash);
}
