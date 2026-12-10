import { createContext, useContext } from 'react';

/**
 * 工具頁的「宿主模塊」。
 *
 * 同一個工具（腳本分鏡生成、分鏡提示詞生成、聲演提示詞生成）可以在工具中心打開，
 * 也可以在影片製作的側欄原地打開。工具內部的「輸入 ↔ 結果」網址與交接跳轉
 * 都要跟著宿主模塊走，否則在影片製作按下確認會被帶去工具中心。
 *
 * 預設值是工具中心，讓既有呼叫端不受影響。
 */
export interface ToolHost {
  /** 目前承載工具的模塊 id，例如 `tools-center` 或 `video`。 */
  module: string;
}

export const ToolHostContext = createContext<ToolHost>({ module: 'tools-center' });

export function useToolHost(): ToolHost {
  return useContext(ToolHostContext);
}
