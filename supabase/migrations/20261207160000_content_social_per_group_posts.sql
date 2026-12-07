-- ============================================================
-- 社媒自動化營運 · 每組獨立生成（2026-12-07）
--
-- 舊設計：一個熱點只有一篇稿，品牌組只是收件名單（event_id 唯一）。
-- 新設計：一個熱點 × 一個品牌組各一篇稿（(event_id, group_id) 唯一），
--         讓每組可以有自己的主站、推廣連結與每日生成上限。
--
-- 舊的 group_id = NULL 稿件保留為歷史資料，不強制回填；
-- 新生成一律帶 group_id，所以只對「兩欄都有值」建立唯一鍵。
--
-- 安全順序：先建新索引（失敗即中止），成功後才 drop 舊索引；
-- 避免舊索引已刪、新索引未建的空窗。
-- ============================================================

-- 前置檢查：同一事件同一組不可已有重複稿，否則新唯一鍵會失敗。
DO $$
DECLARE
  duplicate_count integer;
BEGIN
  SELECT count(*) INTO duplicate_count
  FROM (
    SELECT event_id, group_id
    FROM public.content_social_posts
    WHERE event_id IS NOT NULL AND group_id IS NOT NULL
    GROUP BY event_id, group_id
    HAVING count(*) > 1
  ) AS duplicates;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION 'content_social_posts 有 % 組重複的 (event_id, group_id)，中止 migration', duplicate_count;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS content_social_posts_event_group_uidx
  ON public.content_social_posts (event_id, group_id)
  WHERE event_id IS NOT NULL AND group_id IS NOT NULL;

COMMENT ON INDEX public.content_social_posts_event_group_uidx IS
  '同一個熱點在同一個品牌組只能有一篇稿；不同組各自獨立生成。';

CREATE INDEX IF NOT EXISTS content_social_posts_group_created_idx
  ON public.content_social_posts (group_id, created_at DESC)
  WHERE group_id IS NOT NULL;

-- 新索引已建立，才移除舊的「一個事件只能一篇」唯一鍵。
DROP INDEX IF EXISTS public.content_social_posts_event_uidx;
