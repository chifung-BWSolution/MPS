-- ============================================================
-- 熱點雷達 v2：編輯台（榜單、判讀關卡、轉載關係、觀測、覆蓋）
--
-- 純新增：只為 hotspot_* 加表、加欄、加索引、換自己的 view。
-- 不改任何既有表結構、不刪任何資料。
--   - 新欄位一律有預設值或可 NULL，舊資料照常讀得到
--   - hotspot_feed 是本功能自己的 view，先 drop 再建（欄位順序有變）
--   - 判讀欄位全部由 Edge Function（service_role）寫入
-- ============================================================

-- ------------------------------------------------------------
-- 1) 榜單設定（計劃書 §四：六項配置）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hotspot_boards (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text NOT NULL,
  name             text NOT NULL,
  parent_slug      text,
  domain           text NOT NULL DEFAULT '',
  reader_question  text NOT NULL,
  search_terms     text[] NOT NULL DEFAULT '{}',
  seed_sources     text[] NOT NULL DEFAULT '{}',
  facts_to_verify  text[] NOT NULL DEFAULT '{}',
  positive_samples text[] NOT NULL DEFAULT '{}',
  negative_samples text[] NOT NULL DEFAULT '{}',
  active           boolean NOT NULL DEFAULT true,
  sort_order       integer NOT NULL DEFAULT 999,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotspot_boards_slug_unique UNIQUE (slug),
  CONSTRAINT hotspot_boards_slug_len CHECK (char_length(slug) BETWEEN 2 AND 60),
  CONSTRAINT hotspot_boards_reader_question_len
    CHECK (char_length(reader_question) BETWEEN 4 AND 300)
);

CREATE INDEX IF NOT EXISTS hotspot_boards_parent_idx
  ON public.hotspot_boards (parent_slug);
CREATE INDEX IF NOT EXISTS hotspot_boards_active_idx
  ON public.hotspot_boards (active, sort_order);

-- 種子榜單：美妝、時尚、家具 → 小戶型家具 → 伸縮餐桌
INSERT INTO public.hotspot_boards
  (slug, name, parent_slug, domain, reader_question, search_terms,
   seed_sources, facts_to_verify, positive_samples, negative_samples, sort_order)
VALUES
  ('beauty', '美妝', NULL, '美妝',
   '香港讀者想買這件美妝產品時，哪個色號、價位與試色渠道最值得？',
   ARRAY['粉底','遮瑕','唇膏','眼影','氣墊','胭脂','防曬','護膚','美妝'],
   ARRAY['sephorahk','hkwatsons','be_hk'],
   ARRAY['品牌','產品名','色號','香港售價','發售日','試色渠道'],
   ARRAY['新品貼文列出色號、香港售價與試色渠道'],
   ARRAY['品牌玩笑','純表情或抽獎','只有 hashtag 沒有人名或產品'],
   10),
  ('fashion', '時尚', NULL, '時尚',
   '這件單品在香港怎樣穿、哪裡買、值不值得這個價？',
   ARRAY['穿搭','手袋','鞋','外套','牛仔褲','聯乘','時裝'],
   ARRAY['hypebeasthk','hokkfabrica'],
   ARRAY['品牌','單品名','材質','香港售價','發售日','門市'],
   ARRAY['明確列出單品、價格與香港發售安排'],
   ARRAY['明星婚訊','訂餐 App 推介','純品牌口號'],
   20),
  ('furniture', '家具', NULL, '家具',
   '香港住得細，這件家具解決哪個實際收納或動線問題？',
   ARRAY['家具','傢俬','收納','電視櫃','床架','書桌'],
   ARRAY['ikeahongkong','francfranc_hk'],
   ARRAY['系列名','尺寸','材質','香港售價','組裝方式'],
   ARRAY['列出尺寸與材質的產品貼文'],
   ARRAY['放盤廣告','籠統裝修招徠'],
   30),
  ('furniture-small-space', '小戶型家具', 'furniture', '家具',
   '三百呎單位可以放下哪種尺寸、哪種變形的家具？',
   ARRAY['小戶型','蝸居','納米樓','摺疊','伸縮','多功能家具'],
   ARRAY['ikeahongkong'],
   ARRAY['收合尺寸','展開尺寸','材質','香港售價','門市示範'],
   ARRAY['同時列出收合與展開尺寸'],
   ARRAY['只寫「適合小空間」而沒有尺寸'],
   31),
  ('furniture-dining-table', '伸縮餐桌', 'furniture-small-space', '家具',
   '一張可以收合又展開的餐桌，香港細單位值得買哪一款？',
   ARRAY['伸縮餐桌','摺疊餐桌','延伸餐桌','餐桌','飯桌'],
   ARRAY['ikeahongkong'],
   ARRAY['收合尺寸','展開尺寸','材質','香港售價','發售日','門市展示'],
   ARRAY['餐桌由 80 cm 延伸至 140 cm，附展開示意'],
   ARRAY['二手放盤','沒有尺寸的「北歐風餐桌」招徠'],
   32)
ON CONFLICT (slug) DO NOTHING;

-- ------------------------------------------------------------
-- 2) 內容判讀欄位（可開稿／待補／排除）
-- ------------------------------------------------------------
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS board_id uuid REFERENCES public.hotspot_boards(id) ON DELETE SET NULL;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS verdict text NOT NULL DEFAULT 'needs_evidence';
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS verdict_reason text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS reviewed_verdict text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS reader_question text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS draft_title text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS verified_points jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS outline jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS open_questions jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS evidence jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS gate_version text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS gate_at timestamptz;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS gate_caption_hash text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS content_fingerprint text;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS origin_item_id uuid REFERENCES public.hotspot_items(id) ON DELETE SET NULL;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS repost_count integer NOT NULL DEFAULT 1;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS first_posted_at timestamptz;
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS backfilled boolean NOT NULL DEFAULT false;
-- 計劃書 §三「採集後保留原文，譯文另存」：caption 永遠是原文，譯文放這一欄
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS caption_translated text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.hotspot_items'::regclass
      AND conname = 'hotspot_items_verdict_check'
  ) THEN
    ALTER TABLE public.hotspot_items
      ADD CONSTRAINT hotspot_items_verdict_check
      CHECK (verdict IN ('publishable', 'needs_evidence', 'excluded'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.hotspot_items'::regclass
      AND conname = 'hotspot_items_reviewed_verdict_check'
  ) THEN
    ALTER TABLE public.hotspot_items
      ADD CONSTRAINT hotspot_items_reviewed_verdict_check
      CHECK (reviewed_verdict IS NULL
             OR reviewed_verdict IN ('publishable', 'needs_evidence', 'excluded'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.hotspot_items'::regclass
      AND conname = 'hotspot_items_repost_count_check'
  ) THEN
    ALTER TABLE public.hotspot_items
      ADD CONSTRAINT hotspot_items_repost_count_check CHECK (repost_count >= 1);
  END IF;
END $$;

-- 實際顯示用結論：人工更正優先（generated 欄位，查詢／排序都用它）
ALTER TABLE public.hotspot_items
  ADD COLUMN IF NOT EXISTS effective_verdict text
  GENERATED ALWAYS AS (COALESCE(reviewed_verdict, verdict)) STORED;

CREATE INDEX IF NOT EXISTS hotspot_items_verdict_idx
  ON public.hotspot_items (effective_verdict, posted_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS hotspot_items_gate_idx
  ON public.hotspot_items (gate_version, gate_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS hotspot_items_fingerprint_idx
  ON public.hotspot_items (content_fingerprint)
  WHERE content_fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS hotspot_items_origin_idx
  ON public.hotspot_items (origin_item_id);
CREATE INDEX IF NOT EXISTS hotspot_items_board_idx
  ON public.hotspot_items (board_id, posted_at DESC NULLS LAST);

-- ------------------------------------------------------------
-- 3) 同源轉載的來源關係
--    同一則內容被多個帳號發布：主列保留一份，來源關係留在這張表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hotspot_item_sources (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id       uuid NOT NULL REFERENCES public.hotspot_items(id) ON DELETE CASCADE,
  platform      text NOT NULL
                CHECK (platform IN ('instagram', 'facebook', 'threads', 'youtube')),
  external_id   text NOT NULL,
  url           text NOT NULL,
  author_handle text,
  target_id     uuid REFERENCES public.hotspot_targets(id) ON DELETE SET NULL,
  is_origin     boolean NOT NULL DEFAULT false,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotspot_item_sources_unique UNIQUE (platform, external_id)
);

CREATE INDEX IF NOT EXISTS hotspot_item_sources_item_idx
  ON public.hotspot_item_sources (item_id);
CREATE INDEX IF NOT EXISTS hotspot_item_sources_target_idx
  ON public.hotspot_item_sources (target_id);

-- ------------------------------------------------------------
-- 4) 觀測快照（兩次可比觀測才算日內增速）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hotspot_observations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES public.hotspot_items(id) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL DEFAULT now(),
  engagement  integer NOT NULL DEFAULT 0 CHECK (engagement >= 0),
  likes       integer NOT NULL DEFAULT 0 CHECK (likes >= 0),
  comments    integer NOT NULL DEFAULT 0 CHECK (comments >= 0),
  plays       integer CHECK (plays IS NULL OR plays >= 0),
  source      text NOT NULL DEFAULT 'scan' CHECK (source IN ('scan', 'manual')),
  CONSTRAINT hotspot_observations_unique UNIQUE (item_id, observed_at)
);

CREATE INDEX IF NOT EXISTS hotspot_observations_item_idx
  ON public.hotspot_observations (item_id, observed_at DESC);

-- ------------------------------------------------------------
-- 5) 抓取紀錄：部分成功、失敗目標、未覆蓋目標、逐平台覆蓋
-- ------------------------------------------------------------
ALTER TABLE public.hotspot_runs
  ADD COLUMN IF NOT EXISTS targets_attempted integer NOT NULL DEFAULT 0;
ALTER TABLE public.hotspot_runs
  ADD COLUMN IF NOT EXISTS targets_failed integer NOT NULL DEFAULT 0;
ALTER TABLE public.hotspot_runs
  ADD COLUMN IF NOT EXISTS uncovered_targets integer NOT NULL DEFAULT 0;
ALTER TABLE public.hotspot_runs
  ADD COLUMN IF NOT EXISTS coverage jsonb;
ALTER TABLE public.hotspot_runs
  ADD COLUMN IF NOT EXISTS failure_summary jsonb;

DO $$
BEGIN
  -- status 由 running/success/error 擴為 running/success/partial/error
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.hotspot_runs'::regclass
      AND conname = 'hotspot_runs_status_check'
  ) THEN
    ALTER TABLE public.hotspot_runs DROP CONSTRAINT hotspot_runs_status_check;
  END IF;

  ALTER TABLE public.hotspot_runs
    ADD CONSTRAINT hotspot_runs_status_check
    CHECK (status IN ('running', 'success', 'partial', 'error'));
END $$;

-- ------------------------------------------------------------
-- 6) 監測目標：失敗退避與榜單歸屬
-- ------------------------------------------------------------
ALTER TABLE public.hotspot_targets
  ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.hotspot_targets
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
ALTER TABLE public.hotspot_targets
  ADD COLUMN IF NOT EXISTS last_error_kind text;
ALTER TABLE public.hotspot_targets
  ADD COLUMN IF NOT EXISTS board_id uuid REFERENCES public.hotspot_boards(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS hotspot_targets_retry_idx
  ON public.hotspot_targets (active, next_retry_at);

-- ------------------------------------------------------------
-- 7) 列表 view（重建：加入判讀欄位與顯示用結論）
-- ------------------------------------------------------------
DROP VIEW IF EXISTS public.hotspot_feed;

CREATE VIEW public.hotspot_feed
WITH (security_invoker = true) AS
SELECT
  i.id,
  i.platform,
  i.source_kind,
  i.target_id,
  i.external_id,
  i.url,
  i.media_type,
  i.caption,
  i.caption_translated,
  i.thumbnail_url,
  i.author_handle,
  i.author_name,
  i.author_followers,
  i.posted_at,
  i.likes,
  i.comments,
  i.plays,
  i.engagement,
  i.account_median_engagement,
  i.relative_heat,
  i.sample_size,
  i.low_sample,
  i.ad_started_at,
  i.ad_active_days,
  i.ad_status,
  i.first_seen_at,
  i.last_seen_at,
  i.captured_at,
  i.raw,
  i.board_id,
  b.slug AS board_slug,
  i.verdict,
  i.reviewed_verdict,
  i.effective_verdict,
  i.verdict_reason,
  i.review_note,
  i.reviewed_by,
  i.reviewed_at,
  i.subject,
  i.reader_question,
  i.draft_title,
  i.verified_points,
  i.outline,
  i.open_questions,
  i.evidence,
  i.gate_version,
  i.gate_at,
  i.gate_caption_hash,
  i.content_fingerprint,
  i.origin_item_id,
  i.repost_count,
  i.first_posted_at,
  i.backfilled,
  f.id AS favorite_id,
  f.status AS favorite_status,
  f.note AS favorite_note,
  f.created_by AS favorite_created_by,
  f.created_at AS favorite_created_at,
  f.updated_at AS favorite_updated_at,
  -- 出卡分層：可開稿 0、待補 1、排除 2
  CASE COALESCE(i.reviewed_verdict, i.verdict)
    WHEN 'publishable' THEN 0
    WHEN 'needs_evidence' THEN 1
    ELSE 2
  END::smallint AS verdict_layer,
  -- 相對熱度分層：≥3 → 0；≥2 → 1；≥1.5 → 2；其餘（含 NULL）→ 3
  CASE
    WHEN i.relative_heat >= 3 THEN 0
    WHEN i.relative_heat >= 2 THEN 1
    WHEN i.relative_heat >= 1.5 THEN 2
    ELSE 3
  END::smallint AS heat_layer,
  CASE WHEN i.source_kind = 'ad_keyword' THEN 1 ELSE 0 END::smallint AS ad_rank,
  CASE
    WHEN i.source_kind = 'ad_keyword' THEN COALESCE(i.ad_active_days, 0)
    ELSE i.engagement
  END AS rank_metric,
  CASE
    WHEN i.relative_heat IS NULL THEN 0
    ELSE i.engagement
  END AS relative_tie,
  CASE
    WHEN i.posted_at IS NULL THEN NULL
    ELSE i.engagement / GREATEST(EXTRACT(EPOCH FROM (now() - i.posted_at)) / 3600.0, 1)
  END AS velocity
FROM public.hotspot_items i
LEFT JOIN public.hotspot_boards b ON b.id = i.board_id
LEFT JOIN public.hotspot_favorites f ON f.item_id = i.id
-- 同源轉載已在寫入時合併：只顯示原始發布那一列，其餘留在 hotspot_item_sources
WHERE i.origin_item_id IS NULL;

COMMENT ON VIEW public.hotspot_feed IS
  '熱點雷達列表。verdict_layer 是出卡順序；security_invoker 沿用底表 RLS。';

REVOKE ALL ON public.hotspot_feed FROM PUBLIC, anon;
GRANT SELECT ON public.hotspot_feed TO authenticated, service_role;

-- ------------------------------------------------------------
-- 8) RLS：新表只開 SELECT，寫入只經 Edge Function（service_role）
-- ------------------------------------------------------------
ALTER TABLE public.hotspot_boards       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotspot_item_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotspot_observations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'hotspot_boards'
      AND policyname = 'hotspot_boards_read'
  ) THEN
    CREATE POLICY "hotspot_boards_read"
      ON public.hotspot_boards FOR SELECT TO authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'hotspot_item_sources'
      AND policyname = 'hotspot_item_sources_read'
  ) THEN
    CREATE POLICY "hotspot_item_sources_read"
      ON public.hotspot_item_sources FOR SELECT TO authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'hotspot_observations'
      AND policyname = 'hotspot_observations_read'
  ) THEN
    CREATE POLICY "hotspot_observations_read"
      ON public.hotspot_observations FOR SELECT TO authenticated USING (true);
  END IF;
END $$;

GRANT SELECT ON public.hotspot_boards       TO authenticated;
GRANT SELECT ON public.hotspot_item_sources TO authenticated;
GRANT SELECT ON public.hotspot_observations TO authenticated;
GRANT ALL    ON public.hotspot_boards       TO service_role;
GRANT ALL    ON public.hotspot_item_sources TO service_role;
GRANT ALL    ON public.hotspot_observations TO service_role;

NOTIFY pgrst, 'reload schema';
