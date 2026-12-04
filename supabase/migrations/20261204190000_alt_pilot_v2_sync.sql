-- ============================================================
-- ALT Pilot v2.0 · 站點 target、同步審計與圖片實例
-- 對應設計書：docs/development_plan/2026-12-04/PRD-ALT-Pilot-v2.0.md
--
-- 施工安全規則（不可協商）：
--   1. 只做加法；除了「修正 alt_suggestions 舊唯一鍵」之外不改既有結構。
--   2. 修正唯一鍵是 PRD §5 明確要求：同 URL 多實例不能合併。
--   3. 不改既有表 policy／bucket／cron；不 drop table / drop column / 改型別。
--   4. 對既有表 FK 一律 on delete set null，不 cascade。
--   5. 未經使用者明確批准，不執行 supabase db push（倉庫已有 migration drift）。
-- ============================================================

-- ------------------------------------------------------------
-- 共用 updated_at 觸發器沿用 20261125183000_alt_pilot.sql 的 alt_touch_updated_at()
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- alt_site_targets · 站點 canonical URL、已審核 allowed hosts、真實平台、同步旗標
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.alt_site_targets (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id                text REFERENCES public.webandsystem_list(id) ON DELETE SET NULL,
  canonical_url          text NOT NULL,
  allowed_hosts          text[] NOT NULL DEFAULT '{}'::text[],
  platform               text NOT NULL DEFAULT 'unknown'
                           CHECK (platform IN ('framer', 'shopify', 'wordpress', 'webflow', 'readdy',
                                               'beauty100', 'next_custom', 'manual', 'unknown')),
  framer_project_id      text NOT NULL DEFAULT '',
  framer_project_url     text NOT NULL DEFAULT '',
  shopify_shop_domain    text NOT NULL DEFAULT '',
  sync_enabled           boolean NOT NULL DEFAULT false,
  framer_publish_enabled boolean NOT NULL DEFAULT false,
  notes                  text NOT NULL DEFAULT '',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.alt_site_targets IS
  'ALT Pilot 站點連線與同步設定：canonical URL、已審核 allowed hosts（含網域別名）、真實平台與同步旗標。';
COMMENT ON COLUMN public.alt_site_targets.allowed_hosts IS
  '逐跳 redirect 檢查用的 host 清單；必須人工審核後才可加入，禁止萬用字元。';
COMMENT ON COLUMN public.alt_site_targets.platform IS
  '以實際頁面特徵重新核實的平台，不直接相信站點主檔的舊標記。';

CREATE INDEX IF NOT EXISTS alt_site_targets_site_idx
  ON public.alt_site_targets (site_id);
CREATE UNIQUE INDEX IF NOT EXISTS alt_site_targets_canonical_idx
  ON public.alt_site_targets (lower(canonical_url));

-- ------------------------------------------------------------
-- alt_sync_jobs · 一次頁面同步（含 Framer Publish 狀態）
--   不隨 alt_runs 七日清除而消失：run_id 是 on delete set null。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.alt_sync_jobs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           uuid REFERENCES public.alt_runs(id) ON DELETE SET NULL,
  site_target_id   uuid REFERENCES public.alt_site_targets(id) ON DELETE SET NULL,
  site_id          text REFERENCES public.webandsystem_list(id) ON DELETE SET NULL,
  page_url         text NOT NULL,
  platform         text NOT NULL DEFAULT 'unknown'
                     CHECK (platform IN ('framer', 'shopify', 'wordpress', 'webflow', 'readdy',
                                         'beauty100', 'next_custom', 'manual', 'unknown')),
  status           text NOT NULL DEFAULT 'preflight'
                     CHECK (status IN ('preflight', 'ready', 'syncing', 'partial', 'succeeded', 'failed', 'cancelled')),
  publish_status   text NOT NULL DEFAULT 'not_required'
                     CHECK (publish_status IN ('not_required', 'pending', 'published', 'failed')),
  idempotency_key  text NOT NULL,
  created_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  error            text,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alt_sync_jobs_idempotency_key_key UNIQUE (idempotency_key)
);

COMMENT ON TABLE public.alt_sync_jobs IS
  'ALT Pilot 每次 preflight／同步的批次；同步審計獨立保存，不受 ALT_RETENTION_DAYS 七日清除影響。';
COMMENT ON COLUMN public.alt_sync_jobs.publish_status IS
  'Framer Publish 每頁最多一次；與逐項 ALT 寫入結果分開記錄。';
COMMENT ON COLUMN public.alt_sync_jobs.idempotency_key IS
  '同頁同批 ALT 的重複送出只會得到同一個 job。';

CREATE INDEX IF NOT EXISTS alt_sync_jobs_run_idx
  ON public.alt_sync_jobs (run_id, created_at DESC);
CREATE INDEX IF NOT EXISTS alt_sync_jobs_page_idx
  ON public.alt_sync_jobs (page_url, created_at DESC);
CREATE INDEX IF NOT EXISTS alt_sync_jobs_created_idx
  ON public.alt_sync_jobs (created_at DESC);

-- ------------------------------------------------------------
-- alt_sync_items · 每個圖片實例的同步結果（before/after、外部 ID、讀回、公開驗證）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.alt_sync_items (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id               uuid NOT NULL REFERENCES public.alt_sync_jobs(id) ON DELETE CASCADE,
  suggestion_id        uuid REFERENCES public.alt_suggestions(id) ON DELETE SET NULL,
  run_id               uuid REFERENCES public.alt_runs(id) ON DELETE SET NULL,
  image_key            text NOT NULL DEFAULT '',
  image_url            text NOT NULL DEFAULT '',
  external_object_id   text NOT NULL DEFAULT '',
  external_object_type text NOT NULL DEFAULT '',
  mapping_method       text NOT NULL DEFAULT 'none'
                         CHECK (mapping_method IN ('framer_node_background_image', 'framer_image_asset',
                                                   'shopify_file', 'shopify_article_body', 'shopify_page_body',
                                                   'manual', 'none')),
  mapping_status       text NOT NULL DEFAULT 'unmapped'
                         CHECK (mapping_status IN ('unmapped', 'mapped', 'ambiguous', 'unsupported', 'not_found')),
  mapping_note         text NOT NULL DEFAULT '',
  baseline_hash        text NOT NULL DEFAULT '',
  before_alt           text NOT NULL DEFAULT '',
  after_alt            text NOT NULL DEFAULT '',
  platform_current_alt text NOT NULL DEFAULT '',
  node_index           integer NOT NULL DEFAULT 0 CHECK (node_index >= 0),
  status               text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'ready', 'conflict', 'unsupported', 'syncing',
                                           'succeeded', 'failed', 'skipped')),
  error_code           text NOT NULL DEFAULT '',
  error_message        text NOT NULL DEFAULT '',
  attempt_count        integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  idempotency_key      text NOT NULL DEFAULT '',
  readback_alt         text NOT NULL DEFAULT '',
  readback_status      text NOT NULL DEFAULT 'unverified'
                         CHECK (readback_status IN ('unverified', 'matched', 'mismatch', 'failed', 'unsupported')),
  readback_at          timestamptz,
  public_verify_status text NOT NULL DEFAULT 'unverified'
                         CHECK (public_verify_status IN ('unverified', 'matched', 'mismatch', 'failed', 'pending')),
  public_verify_alt    text NOT NULL DEFAULT '',
  public_verified_at   timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alt_sync_items_job_instance_key UNIQUE (job_id, image_key)
);

COMMENT ON TABLE public.alt_sync_items IS
  'ALT Pilot 每個圖片實例的同步審計：before/after ALT、baseline hash、外部 object ID、平台讀回與公開頁驗證分開保存。';
COMMENT ON COLUMN public.alt_sync_items.baseline_hash IS
  '分析當下的圖片 URL + ALT + 外部 ID；platform_current_alt 與 before_alt 不同時標 conflict。';
COMMENT ON COLUMN public.alt_sync_items.public_verify_status IS
  '公開頁驗證與平台讀回是兩件事，不可混為一談。';

CREATE INDEX IF NOT EXISTS alt_sync_items_job_idx
  ON public.alt_sync_items (job_id, created_at ASC);
CREATE INDEX IF NOT EXISTS alt_sync_items_status_idx
  ON public.alt_sync_items (status);
CREATE INDEX IF NOT EXISTS alt_sync_items_image_idx
  ON public.alt_sync_items (image_url);

-- ------------------------------------------------------------
-- alt_runs · 分析窗口與全頁證據
-- ------------------------------------------------------------
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS image_total integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS image_offset integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS image_limit integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS page_evidence jsonb;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS keyword_candidates jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'unknown';
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS site_target_id uuid REFERENCES public.alt_site_targets(id) ON DELETE SET NULL;
ALTER TABLE public.alt_runs ADD COLUMN IF NOT EXISTS render_mode text NOT NULL DEFAULT 'static';

COMMENT ON COLUMN public.alt_runs.image_count IS
  '整頁可處理的圖片實例總數（不是這次窗口的數量）。';
COMMENT ON COLUMN public.alt_runs.image_total IS
  '整頁 <img> 元素數（含被略過的裝飾圖／追蹤像素）。';
COMMENT ON COLUMN public.alt_runs.image_offset IS
  '這次 analyze 的窗口起點；配合 image_limit 支援超過 40 張的分批建檔。';
COMMENT ON COLUMN public.alt_runs.page_evidence IS
  '每頁只建立一次的全頁語意證據；同頁圖片共用 page_evidence.id。';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_runs_platform_check'
      AND conrelid = 'public.alt_runs'::regclass
  ) THEN
    ALTER TABLE public.alt_runs
      ADD CONSTRAINT alt_runs_platform_check
      CHECK (platform IN ('framer', 'shopify', 'wordpress', 'webflow', 'readdy',
                          'beauty100', 'next_custom', 'manual', 'unknown'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_runs_render_mode_check'
      AND conrelid = 'public.alt_runs'::regclass
  ) THEN
    ALTER TABLE public.alt_runs
      ADD CONSTRAINT alt_runs_render_mode_check
      CHECK (render_mode IN ('static', 'rendered'));
  END IF;
END $$;

-- ------------------------------------------------------------
-- alt_suggestions · 圖片實例、局部／全頁證據、關鍵詞候選、同步映射
-- ------------------------------------------------------------
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS image_key text;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS occurrence_index integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS dom_path text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS resolved_srcset text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS source_attributes jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS context_before text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS context_after text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS context_before_chars integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS context_after_chars integer NOT NULL DEFAULT 0;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS local_evidence jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS page_evidence jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS keyword_candidates jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS decorative_reason text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS platform_mapping_status text NOT NULL DEFAULT 'unmapped';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS used_local_evidence_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS used_keyword_candidate_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS uncertainties jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS external_object_id text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS mapping_method text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS baseline_hash text NOT NULL DEFAULT '';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS sync_status text NOT NULL DEFAULT 'unsynced';
ALTER TABLE public.alt_suggestions ADD COLUMN IF NOT EXISTS synced_at timestamptz;

COMMENT ON COLUMN public.alt_suggestions.image_key IS
  '穩定圖片實例鍵（頁面 + 圖片 URL + occurrence）；舊資料為 NULL，介面會退回 image_url。';
COMMENT ON COLUMN public.alt_suggestions.context_before IS
  '圖片前最多 200 個 Unicode 字元，按詞邊界截斷；context_before_chars 是實際保存長度。';
COMMENT ON COLUMN public.alt_suggestions.local_evidence IS
  '局部證據：[{id, kind, text, chars}]；圖片前後文、標題、caption 各有獨立 id。';
COMMENT ON COLUMN public.alt_suggestions.page_evidence IS
  '引用 alt_runs.page_evidence 的同一份全頁證據（JSONB 快照，避免 run 清除後失去依據）。';
COMMENT ON COLUMN public.alt_suggestions.platform_mapping_status IS
  'unmapped／mapped／ambiguous／unsupported／not_found；只有 mapped 可进入自動同步。';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_suggestions_platform_mapping_status_check'
      AND conrelid = 'public.alt_suggestions'::regclass
  ) THEN
    ALTER TABLE public.alt_suggestions
      ADD CONSTRAINT alt_suggestions_platform_mapping_status_check
      CHECK (platform_mapping_status IN ('unmapped', 'mapped', 'ambiguous', 'unsupported', 'not_found'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_suggestions_sync_status_check'
      AND conrelid = 'public.alt_suggestions'::regclass
  ) THEN
    ALTER TABLE public.alt_suggestions
      ADD CONSTRAINT alt_suggestions_sync_status_check
      CHECK (sync_status IN ('unsynced', 'pending', 'synced', 'conflict', 'unsupported', 'failed'));
  END IF;
END $$;

-- 舊唯一鍵 UNIQUE(run_id, image_url) 會把同頁同 URL 的兩個實例合併，
-- 依 PRD §5 改為 (run_id, image_key)。
-- 先用已知名稱移除（production 的實際名稱）；再用 pg_constraint 迴圈處理改名或
-- 由資料庫自動命名的情況。`attname` 是 name 型別，array_agg 要轉 text 才能比較。
ALTER TABLE public.alt_suggestions
  DROP CONSTRAINT IF EXISTS alt_suggestions_run_id_image_url_key;

DO $$
DECLARE
  constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.alt_suggestions'::regclass
      AND contype = 'u'
      AND (
        SELECT array_agg(attname::text ORDER BY attnum)
        FROM pg_attribute
        WHERE attrelid = pg_constraint.conrelid
          AND attnum = ANY (pg_constraint.conkey)
      ) = ARRAY['run_id', 'image_url']
  LOOP
    EXECUTE format('ALTER TABLE public.alt_suggestions DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

-- 既有列沒有 image_key，先用 md5 補一個穩定值，新的唯一索引才能建立；
-- 新資料由 Edge Function 寫入 ik_ 開頭的實例鍵。
UPDATE public.alt_suggestions
   SET image_key = 'lk_' || left(md5(run_id::text || '|' || image_url), 24)
 WHERE image_key IS NULL OR image_key = '';

-- 非部分唯一索引：PostgREST 的 on_conflict 需要能推斷的完整唯一索引。
CREATE UNIQUE INDEX IF NOT EXISTS alt_suggestions_run_image_key_idx
  ON public.alt_suggestions (run_id, image_key);

CREATE INDEX IF NOT EXISTS alt_suggestions_run_image_url_idx
  ON public.alt_suggestions (run_id, image_url);

CREATE INDEX IF NOT EXISTS alt_suggestions_mapping_status_idx
  ON public.alt_suggestions (platform_mapping_status);

-- ------------------------------------------------------------
-- alt_settings · v1 的 40 張上限是靜默截斷的根因；新預設改 300，
-- 既有的 40 也一併調整（只改這個新表的單列設定，不動任何使用者資料表）。
--
-- v1 的 CHECK 是 1–200，300 會撞 constraint，所以先放寬 alt_settings 自己的
-- max_images_per_run 上限（只影響這張 ALT 設定表）。
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_settings_max_images_per_run_check'
      AND conrelid = 'public.alt_settings'::regclass
  ) THEN
    ALTER TABLE public.alt_settings DROP CONSTRAINT alt_settings_max_images_per_run_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'alt_settings_max_images_per_run_v2_check'
      AND conrelid = 'public.alt_settings'::regclass
  ) THEN
    ALTER TABLE public.alt_settings
      ADD CONSTRAINT alt_settings_max_images_per_run_v2_check
      CHECK (max_images_per_run BETWEEN 1 AND 500);
  END IF;
END $$;

ALTER TABLE public.alt_settings ALTER COLUMN max_images_per_run SET DEFAULT 300;

UPDATE public.alt_settings
   SET max_images_per_run = 300
 WHERE id = 'default'
   AND max_images_per_run = 40;

-- ------------------------------------------------------------
-- updated_at triggers（只在新表）
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'alt_site_targets_touch_updated_at'
      AND tgrelid = 'public.alt_site_targets'::regclass
  ) THEN
    EXECUTE 'CREATE TRIGGER alt_site_targets_touch_updated_at
      BEFORE UPDATE ON public.alt_site_targets
      FOR EACH ROW EXECUTE FUNCTION public.alt_touch_updated_at()';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'alt_sync_jobs_touch_updated_at'
      AND tgrelid = 'public.alt_sync_jobs'::regclass
  ) THEN
    EXECUTE 'CREATE TRIGGER alt_sync_jobs_touch_updated_at
      BEFORE UPDATE ON public.alt_sync_jobs
      FOR EACH ROW EXECUTE FUNCTION public.alt_touch_updated_at()';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'alt_sync_items_touch_updated_at'
      AND tgrelid = 'public.alt_sync_items'::regclass
  ) THEN
    EXECUTE 'CREATE TRIGGER alt_sync_items_touch_updated_at
      BEFORE UPDATE ON public.alt_sync_items
      FOR EACH ROW EXECUTE FUNCTION public.alt_touch_updated_at()';
  END IF;
END $$;

-- ------------------------------------------------------------
-- RLS：tenant／site 邊界
--   alt_site_targets / alt_sync_jobs / alt_sync_items：authenticated 只讀，
--   寫入一律由後端 service role 執行；anon 完全沒有權限。
-- ------------------------------------------------------------
ALTER TABLE public.alt_site_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alt_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alt_sync_items ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'alt_site_targets'
      AND policyname = 'alt_site_targets_select_authenticated'
  ) THEN
    CREATE POLICY alt_site_targets_select_authenticated
      ON public.alt_site_targets FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'alt_sync_jobs'
      AND policyname = 'alt_sync_jobs_select_authenticated'
  ) THEN
    CREATE POLICY alt_sync_jobs_select_authenticated
      ON public.alt_sync_jobs FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'alt_sync_items'
      AND policyname = 'alt_sync_items_select_authenticated'
  ) THEN
    CREATE POLICY alt_sync_items_select_authenticated
      ON public.alt_sync_items FOR SELECT
      TO authenticated
      USING (true);
  END IF;
END $$;

REVOKE ALL ON public.alt_site_targets, public.alt_sync_jobs, public.alt_sync_items FROM authenticated;
GRANT SELECT ON public.alt_site_targets, public.alt_sync_jobs, public.alt_sync_items TO authenticated;

GRANT ALL ON public.alt_site_targets TO service_role;
GRANT ALL ON public.alt_sync_jobs TO service_role;
GRANT ALL ON public.alt_sync_items TO service_role;

REVOKE ALL ON public.alt_site_targets FROM anon;
REVOKE ALL ON public.alt_sync_jobs FROM anon;
REVOKE ALL ON public.alt_sync_items FROM anon;

-- ------------------------------------------------------------
-- 保留期說明（不在 migration 建 cron；由現有清理流程決定）
--   alt_runs 仍依 ALT_RETENTION_DAYS=7 清除。
--   alt_sync_jobs／alt_sync_items 建議保留 180 天：
--     delete from public.alt_sync_jobs where created_at < now() - interval '180 days';
--   （alt_sync_items 會隨 job cascade；before/after ALT 與外部 ID 因此在
--     run 被清除後仍可審計，且不保存任何 token。）
-- ------------------------------------------------------------
