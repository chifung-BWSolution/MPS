-- 社媒自動營運 V3：來源範圍、主題畫像、選題決策、窗口日誌。
-- 只做加法，既有欄位與資料保留。

-- ------------------------------------------------------------
-- content_sources：Sitemap、範圍、設定
-- ------------------------------------------------------------
ALTER TABLE public.content_sources
  DROP CONSTRAINT IF EXISTS content_sources_kind_check;
ALTER TABLE public.content_sources
  ADD CONSTRAINT content_sources_kind_check
  CHECK (kind IN ('rss', 'sitemap', 'hotlist', 'manual'));

ALTER TABLE public.content_sources
  ADD COLUMN IF NOT EXISTS scope_tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS scope_group_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by uuid;

COMMENT ON COLUMN public.content_sources.scope_tags IS
  '空陣列＝全域；有值時只供帶這些標籤的賬號分組選題';
COMMENT ON COLUMN public.content_sources.scope_group_ids IS
  '空陣列＝不按分組限制；有值時只供這些賬號分組選題';
COMMENT ON COLUMN public.content_sources.config IS
  '來源設定。selection_weight（0.4–1.6）供選題熱度加權';

ALTER TABLE public.content_hot_events
  ADD COLUMN IF NOT EXISTS source_id uuid REFERENCES public.content_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS evidence_sources text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.content_hot_events.published_at IS
  '來源公布時間（RSS pubDate／Sitemap lastmod／頁面 published_time）；選題時效用它，缺則用 created_at';
COMMENT ON COLUMN public.content_hot_events.evidence_sources IS
  '已併入此事件的來源 id；長度用來計算多源佐證分';

CREATE INDEX IF NOT EXISTS content_hot_events_source_id_idx
  ON public.content_hot_events (source_id);

-- ------------------------------------------------------------
-- 賬號分組主題畫像與 L0–L2
-- ------------------------------------------------------------
ALTER TABLE public.content_social_groups
  ADD COLUMN IF NOT EXISTS autopilot_level smallint NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS include_keywords text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS exclude_keywords text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS relevance_threshold integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS example_urls text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_autopilot_level_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_autopilot_level_check
  CHECK (autopilot_level BETWEEN 0 AND 2);

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_relevance_threshold_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_relevance_threshold_check
  CHECK (relevance_threshold BETWEEN 0 AND 100);

COMMENT ON COLUMN public.content_social_groups.autopilot_level IS
  '0 關閉 / 1 推薦選題 / 2 自動生成待審。不做免審自動發佈';

-- ------------------------------------------------------------
-- 選題決策與窗口日誌
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_event_matches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES public.content_hot_events(id) ON DELETE CASCADE,
  group_id      uuid NOT NULL REFERENCES public.content_social_groups(id) ON DELETE CASCADE,
  score         numeric NOT NULL DEFAULT 0,
  factors       jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason        text,
  status        text NOT NULL DEFAULT 'rejected'
                  CHECK (status IN (
                    'selected', 'pending_confirm', 'rejected',
                    'generated', 'generation_failed', 'skipped'
                  )),
  reject_code   text,
  window_id     uuid,
  article_id    uuid,
  post_id       uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, group_id)
);

CREATE INDEX IF NOT EXISTS content_event_matches_group_status_idx
  ON public.content_event_matches (group_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS content_event_matches_window_idx
  ON public.content_event_matches (window_id);

DROP TRIGGER IF EXISTS content_event_matches_touch_updated_at ON public.content_event_matches;
CREATE TRIGGER content_event_matches_touch_updated_at
  BEFORE UPDATE ON public.content_event_matches
  FOR EACH ROW EXECUTE FUNCTION public.content_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.content_autopilot_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  window_at    timestamptz NOT NULL,
  mode         text NOT NULL DEFAULT 'shadow'
                 CHECK (mode IN ('shadow', 'live')),
  scanned      integer NOT NULL DEFAULT 0,
  rejected_by  jsonb NOT NULL DEFAULT '{}'::jsonb,
  selected     integer NOT NULL DEFAULT 0,
  generated    integer NOT NULL DEFAULT 0,
  failed       integer NOT NULL DEFAULT 0,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_autopilot_runs_window_idx
  ON public.content_autopilot_runs (window_at DESC);

ALTER TABLE public.content_event_matches
  DROP CONSTRAINT IF EXISTS content_event_matches_window_id_fkey;
ALTER TABLE public.content_event_matches
  ADD CONSTRAINT content_event_matches_window_id_fkey
  FOREIGN KEY (window_id) REFERENCES public.content_autopilot_runs(id) ON DELETE SET NULL;

-- ------------------------------------------------------------
-- 分流駁回碼
-- ------------------------------------------------------------
ALTER TABLE public.content_social_posts
  ADD COLUMN IF NOT EXISTS reject_code text;

ALTER TABLE public.content_social_posts
  DROP CONSTRAINT IF EXISTS content_social_posts_reject_code_check;
ALTER TABLE public.content_social_posts
  ADD CONSTRAINT content_social_posts_reject_code_check
  CHECK (
    reject_code IS NULL
    OR reject_code IN ('off_topic', 'fact_issue', 'duplicate', 'low_quality', 'other')
  );

COMMENT ON COLUMN public.content_social_posts.reject_code IS
  '結構化駁回原因，回流選題權重';

-- 每日 AI 預算（USD）。NULL = 沿用既有 daily_llm_call_limit，不另設金額閘門。
ALTER TABLE public.content_settings
  ADD COLUMN IF NOT EXISTS daily_ai_budget_usd numeric;

COMMENT ON COLUMN public.content_settings.daily_ai_budget_usd IS
  '社媒自動營運每日 AI 預算上限（USD）。NULL 表示不另設金額上限';

-- RLS：與其他 content 表相同，authenticated 全開，Edge 用 service_role
DO $$
DECLARE
  target_table text;
  new_tables text[] := ARRAY['content_event_matches', 'content_autopilot_runs'];
BEGIN
  FOREACH target_table IN ARRAY new_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target_table);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = target_table
        AND policyname = 'content authenticated full access'
    ) THEN
      EXECUTE format(
        'CREATE POLICY "content authenticated full access" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
        target_table
      );
    END IF;
    EXECUTE format('GRANT ALL ON public.%I TO service_role', target_table);
    EXECUTE format('GRANT ALL ON public.%I TO authenticated', target_table);
  END LOOP;
END
$$;

-- 每日 09:00 / 15:00 HKT = UTC 01:00 / 07:00
DO $$
DECLARE
  src_cmd text;
  new_cmd text;
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'content-social-select-window') THEN
    RETURN;
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname = 'content-worker-tick';

  IF src_cmd IS NULL THEN
    RAISE NOTICE 'content-social-select-window 未建立：找不到 content-worker-tick 可複製 auth';
    RETURN;
  END IF;

  new_cmd := regexp_replace(
    src_cmd,
    'functions/v1/content-worker[^'' ]*',
    'functions/v1/content-social?action=select_window'
  );

  PERFORM cron.schedule('content-social-select-window', '0 1,7 * * *', new_cmd);
  RAISE NOTICE 'content-social-select-window 已建立（HKT 09:00 / 15:00）';
END
$$;
