import { contentErrorMessage, isContentSchemaMissing } from '@/lib/contentApi';

export const QUOTE_SCHEMA_MISSING_MESSAGE =
  '功能尚未啟用：報價工具資料表尚未建立，請先執行 migration 後重新載入。';

/** 工具內統一的錯誤文案；資料表未建立時回傳 missingSchema 讓外殼顯示降級畫面 */
export function quoteToolErrorMessage(error: unknown): {
  message: string;
  missingSchema: boolean;
} {
  if (isContentSchemaMissing(error)) {
    return { message: QUOTE_SCHEMA_MISSING_MESSAGE, missingSchema: true };
  }
  return { message: contentErrorMessage(error), missingSchema: false };
}
