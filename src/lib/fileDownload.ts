/**
 * 瀏覽器端「存檔案」小工具。
 *
 * 素材庫與發佈助手都要「真的下載圖片」，而不是丟一個 1 小時過期的連結給運營
 * 自己右鍵另存。做法：先 fetch 成 blob 再觸發下載；
 * 若跨網域被擋（沒有 CORS 標頭），退回新分頁開啟，至少讓使用者存得到。
 */

export type DownloadOutcome = 'downloaded' | 'opened';

export async function downloadUrlFile(url: string, filename: string): Promise<DownloadOutcome> {
  const target = (url || '').trim();
  if (!target) throw new Error('沒有可下載的網址');

  try {
    const response = await fetch(target);
    if (!response.ok) throw new Error(`下載失敗（${response.status}）`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename || 'download';
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
    return 'downloaded';
  } catch {
    window.open(target, '_blank', 'noopener,noreferrer');
    return 'opened';
  }
}

/** 檔名用的安全字串（去掉路徑分隔與非法字元） */
export function safeFileName(value: string | null | undefined, fallback = 'file'): string {
  const cleaned = (value || '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}
