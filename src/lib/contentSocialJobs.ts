/**
 * 社媒自動化營運 · Stage 2 保險 job 的純函式 payload。
 *
 * 這個檔同時被 Edge Function（contentSocialPipeline）與 Node 自測載入，
 * 不得 import 任何 Deno／瀏覽器 API。
 */

export interface DeriveSocialDistributionsJobPayload {
  article_id: string;
  /** content_jobs_dedupe_idx 用；同一篇文章只保留一個 queued／running job */
  dedupe_key: string;
  /** 保險 job 只補缺的分流包，不重寫已存在的組 */
  only_missing: true;
  /** 有值時只補這些分組；省略＝該主站全部未歸檔分組 */
  group_ids?: string[];
}

export function buildDeriveSocialDistributionsJobPayload(
  articleId: string,
  groupIds?: readonly string[],
): DeriveSocialDistributionsJobPayload {
  const id = articleId.trim();
  if (!groupIds) {
    return {
      article_id: id,
      dedupe_key: `derive:${id}`,
      only_missing: true,
    };
  }
  const ids = [...new Set(groupIds.map((groupId) => groupId.trim()).filter(Boolean))].sort();
  return {
    article_id: id,
    dedupe_key: `derive:${id}:${ids.join(",")}`,
    only_missing: true,
    group_ids: ids,
  };
}
