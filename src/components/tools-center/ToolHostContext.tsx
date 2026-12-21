import { createContext, useContext } from 'react';

/**
 * 工具頁的「宿主模塊」。
 *
 * 腳本分鏡生成、分鏡提示詞生成、聲演提示詞生成目前都在工具中心打開。
 * 工具內部的「輸入 ↔ 結果」網址與交接跳轉跟著宿主模塊走。
 *
 * 預設值是工具中心，讓既有呼叫端不受影響。
 */
export interface ToolHost {
  /** 目前承載工具的模塊 id，例如 `tools-center`。 */
  module: string;
}

export const ToolHostContext = createContext<ToolHost>({ module: 'tools-center' });

export function useToolHost(): ToolHost {
  return useContext(ToolHostContext);
}
