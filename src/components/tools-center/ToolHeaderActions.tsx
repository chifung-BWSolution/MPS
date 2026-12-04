import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * 工具頁的「頁首動作」插槽（PRD：控制項統一放頁面右上角）。
 *
 * ToolsCenterModule 在標題列右側留一個容器並放進 context；
 * 各工具把自己的提示文字／模型用量／歷史紀錄按鈕 portal 上去，
 * 這樣狀態仍留在工具內，版面卻跟頁首對齊。
 */
export const ToolHeaderActionsContext = createContext<HTMLElement | null>(null);

export function ToolHeaderActions({ children }: { children: ReactNode }) {
  const target = useContext(ToolHeaderActionsContext);
  // 插槽未掛載（或工具被獨立渲染）時先不輸出，避免控制項先在頁面內閃一下再跳到頁首
  if (!target) return null;
  return createPortal(children, target);
}
