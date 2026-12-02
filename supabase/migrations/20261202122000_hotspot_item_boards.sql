-- ============================================================
-- 熱點雷達 v2.1：同帖跨榜獨立判讀
--
-- 計劃書 §四：「原帖按平台及貼文 ID 去重，可供多榜獨立判讀。每榜保存自己的入選理由。」
--
-- 做法：
--   - hotspot_items 仍是「一則內容一列」（(platform, external_id) 去重，收藏／更正留在主列）
--   - hotspot_item_boards 存「同一則內容在各榜的判讀」：每個榜自己的結論、理由、擬題、
--     要點、骨架、待查；is_primary 標記主榜（主列欄位＝主榜判讀）
--   - hotspot_board_feed 把主列與榜單判讀併成「每個榜一列」，前端選了領域就查這個 view，
--     篩選、計數、排序全部用該榜的結論，不會把 A 榜的可開稿算進 B 榜
--
-- 純新增：新表＋新 view，不改既有欄位、不刪任何資料。
-- ============================================================

CREATE TABLE IF NOT EXISTS public.hotspot_item_boards (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id          uuid NOT NULL REFERENCES public.hotspot_items(id) ON DELETE CASCADE,
  board_id         uuid NOT NULL REFERENCES public.hotspot_boards(id) ON DELETE CASCADE,
  verdict          text NOT NULL
                   CHECK (verdict IN ('publishable', 'needs_evidence', 'excluded')),
  verdict_reason   text,
  subject          text,
  reader_question  text,
  draft_title      text,
  verified_points  jsonb NOT NULL DEFAULT '[]'::jsonb,
  outline          jsonb NOT NULL DEFAULT '[]'::jsonb,
  open_questions   jsonb NOT NULL DEFAULT '[]'::jsonb,
  gate_version     text,
  gated_at         timestamptz,
  is_primary       boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotspot_item_boards_unique UNIQUE (item_id, board_id)
);

CREATE INDEX IF NOT EXISTS hotspot_item_boards_item_idx
  ON public.hotspot_item_boards (item_id);
CREATE INDEX IF NOT EXISTS hotspot_item_boards_board_idx
  ON public.hotspot_item_boards (board_id, verdict, gated_at DESC);

-- ------------------------------------------------------------
-- 榜單視圖：每個（內容, 榜單）一列，欄位名與 hotspot_feed 完全一致
-- 前端只要按「有沒有選領域」切換 view，排序與計數不用改。
-- ------------------------------------------------------------
DROP VIEW IF EXISTS public.hotspot_board_feed;

CREATE VIEW public.hotspot_board_feed
WITH (security_invoker = true) AS
SELECT
  f.id,
  f.platform,
  f.source_kind,
  f.target_id,
  f.external_id,
  f.url,
  f.media_type,
  f.caption,
  f.caption_translated,
  f.thumbnail_url,
  f.author_handle,
  f.author_name,
  f.author_followers,
  f.posted_at,
  f.likes,
  f.comments,
  f.plays,
  f.engagement,
  f.account_median_engagement,
  f.relative_heat,
  f.sample_size,
  f.low_sample,
  f.ad_started_at,
  f.ad_active_days,
  f.ad_status,
  f.first_seen_at,
  f.last_seen_at,
  f.captured_at,
  f.raw,
  ib.board_id,
  b.slug AS board_slug,
  -- 榜單判讀優先；未判讀這一榜時退回主列判讀（不會讓卡消失）
  COALESCE(ib.verdict, f.verdict) AS verdict,
  f.reviewed_verdict,
  COALESCE(f.reviewed_verdict, ib.verdict, f.verdict) AS effective_verdict,
  COALESCE(ib.verdict_reason, f.verdict_reason) AS verdict_reason,
  f.review_note,
  f.reviewed_by,
  f.reviewed_at,
  COALESCE(ib.subject, f.subject) AS subject,
  COALESCE(ib.reader_question, f.reader_question) AS reader_question,
  COALESCE(ib.draft_title, f.draft_title) AS draft_title,
  COALESCE(ib.verified_points, f.verified_points) AS verified_points,
  COALESCE(ib.outline, f.outline) AS outline,
  COALESCE(ib.open_questions, f.open_questions) AS open_questions,
  f.evidence,
  COALESCE(ib.gate_version, f.gate_version) AS gate_version,
  COALESCE(ib.gated_at, f.gate_at) AS gate_at,
  f.gate_caption_hash,
  f.content_fingerprint,
  f.origin_item_id,
  f.repost_count,
  f.first_posted_at,
  f.backfilled,
  f.favorite_id,
  f.favorite_status,
  f.favorite_note,
  f.favorite_created_by,
  f.favorite_created_at,
  f.favorite_updated_at,
  CASE COALESCE(f.reviewed_verdict, ib.verdict, f.verdict)
    WHEN 'publishable' THEN 0
    WHEN 'needs_evidence' THEN 1
    ELSE 2
  END::smallint AS verdict_layer,
  f.heat_layer,
  f.ad_rank,
  f.rank_metric,
  f.relative_tie,
  f.velocity
FROM public.hotspot_feed f
JOIN public.hotspot_item_boards ib ON ib.item_id = f.id
JOIN public.hotspot_boards b ON b.id = ib.board_id
WHERE b.active;

COMMENT ON VIEW public.hotspot_board_feed IS
  '熱點雷達榜單視圖：每個（內容, 榜單）一列，欄位名與 hotspot_feed 相同。security_invoker 沿用底表 RLS。';

REVOKE ALL ON public.hotspot_board_feed FROM PUBLIC, anon;
GRANT SELECT ON public.hotspot_board_feed TO authenticated, service_role;

-- ------------------------------------------------------------
-- RLS：新表只開 SELECT，寫入只經 Edge Function（service_role）
-- ------------------------------------------------------------
ALTER TABLE public.hotspot_item_boards ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'hotspot_item_boards'
      AND policyname = 'hotspot_item_boards_read'
  ) THEN
    CREATE POLICY "hotspot_item_boards_read"
      ON public.hotspot_item_boards FOR SELECT TO authenticated USING (true);
  END IF;
END $$;

GRANT SELECT ON public.hotspot_item_boards TO authenticated;
GRANT ALL    ON public.hotspot_item_boards TO service_role;

NOTIFY pgrst, 'reload schema';
