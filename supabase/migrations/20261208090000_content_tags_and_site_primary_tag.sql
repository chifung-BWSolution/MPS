-- ============================================================
-- 社媒自動化營運 V2 · 標籤字典 + 主站單一固定標籤
--
-- 背景（設計書 §4.1、§2.3 不變量 1）：
--   舊設計用 content_sites.domains 硬鎖 beauty / fashion 兩個領域，
--   無法擴展新站品類。V2 改為可管理的標籤字典：
--     · site_primary：主站固定標籤（每站恰好 1 個，分組自動繼承）
--     · group_angle ：分組可自訂的內容切角標籤
--
-- 只做加法：保留 domains 欄位作為過渡期相容（前端不再以它為準），
-- 但移除 domains 的硬編碼 CHECK，讓新領域可擴展。
-- ============================================================

-- ------------------------------------------------------------
-- 1) 標籤字典
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('site_primary', 'group_angle')),
  color_token text NOT NULL DEFAULT 'teal'
    CHECK (color_token IN ('teal', 'rose', 'indigo', 'amber', 'slate', 'emerald')),
  prompt_hint text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS content_tags_slug_uidx
  ON public.content_tags (slug);
CREATE UNIQUE INDEX IF NOT EXISTS content_tags_label_uidx
  ON public.content_tags (label);
CREATE INDEX IF NOT EXISTS content_tags_kind_idx
  ON public.content_tags (kind, archived);

COMMENT ON TABLE public.content_tags IS
  '內容標籤字典：site_primary＝主站固定標籤（每站一個），group_angle＝分組可自訂的內容切角標籤。';
COMMENT ON COLUMN public.content_tags.slug IS '正規化識別碼，例如 beauty、skincare-science。';
COMMENT ON COLUMN public.content_tags.label IS '顯示名稱，例如 美妝、成分實測。';
COMMENT ON COLUMN public.content_tags.kind IS 'site_primary 或 group_angle。';
COMMENT ON COLUMN public.content_tags.color_token IS 'UI 顏色票：teal／rose／indigo／amber／slate／emerald。';
COMMENT ON COLUMN public.content_tags.prompt_hint IS '選填：給 AI 的寫作與受眾指引。';
COMMENT ON COLUMN public.content_tags.archived IS '軟停用；不停用既有資料。';

ALTER TABLE public.content_tags ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "content authenticated full access" ON public.content_tags;
CREATE POLICY "content authenticated full access" ON public.content_tags
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_tags TO authenticated;
GRANT ALL ON public.content_tags TO service_role;

-- 種子：主站固定標籤
INSERT INTO public.content_tags (slug, label, kind, color_token, prompt_hint) VALUES
  ('beauty', '美妝', 'site_primary', 'teal', '香港女生的日常美妝與護膚，重視成分、實測與可執行性。'),
  ('fashion', '時尚', 'site_primary', 'rose', '穿搭、造型與時尚趨勢，重視香港場景與可負擔性。'),
  ('lifestyle', '生活', 'site_primary', 'indigo', '生活風格、居家與自我照顧，語氣溫暖實用。'),
  ('medical-aesthetics', '醫美', 'site_primary', 'amber', '醫美療程與專業護理，必須保守、合規、避免誇大療效。')
ON CONFLICT (slug) DO NOTHING;

-- 種子：常用分組切角標籤
INSERT INTO public.content_tags (slug, label, kind, color_token, prompt_hint) VALUES
  ('ingredient-testing', '成分實測', 'group_angle', 'teal', '著重成分表、濃度與實際使用感，語氣像編輯實測。'),
  ('counter-dupe', '專櫃平替', 'group_angle', 'rose', '比較專櫃與平價替代品，強調性價比與差異。'),
  ('zero-cost-habits', '零成本習慣', 'group_angle', 'indigo', '不花錢的日常小習慣，行動門檻低、步驟清楚。'),
  ('hk-girl-daily', '香港女生日常', 'group_angle', 'amber', '香港女生通勤、天氣與生活場景，口語自然。'),
  ('money-saving', '省錢生活', 'group_angle', 'slate', '價格敏感、優惠與預算分配，避免硬銷。'),
  ('student-acne', '學生暗瘡', 'group_angle', 'emerald', '學生族群的暗瘡與控油護理，平價溫和、避免刺激。'),
  ('sensitive-skin', '敏感肌護理', 'group_angle', 'teal', '敏感肌友善、低刺激、屏障修護，語氣謹慎。'),
  ('office-commute', '職場通勤', 'group_angle', 'indigo', '上班族快速打理、通勤場景與效率導向。'),
  ('mature-antiaging', '輕熟肌抗老', 'group_angle', 'rose', '輕熟齡抗老與保養節奏，強調長期與科學根據。')
ON CONFLICT (slug) DO NOTHING;

-- ------------------------------------------------------------
-- 2) 站點：單一主站固定標籤 + 每日主文上限 + 受眾適配規則
-- ------------------------------------------------------------
ALTER TABLE public.content_sites
  ADD COLUMN IF NOT EXISTS primary_tag text,
  ADD COLUMN IF NOT EXISTS daily_article_limit integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS site_fit_rules text,
  ADD COLUMN IF NOT EXISTS default_promotion_url text;

COMMENT ON COLUMN public.content_sites.primary_tag IS
  '主站固定標籤（內容標籤字典 label），每站恰好 1 個；所屬分組自動鎖定繼承。';
COMMENT ON COLUMN public.content_sites.daily_article_limit IS
  '每日從熱點自動生成的主站文章上限（0 = 不限）。';
COMMENT ON COLUMN public.content_sites.site_fit_rules IS
  '選填：同主標籤下的受眾適配規則，例如「只接青少年暗瘡、控油、平價溫和保養」。';
COMMENT ON COLUMN public.content_sites.default_promotion_url IS
  '選填：官網主文若要帶站內統一商業導流時使用；分組推廣連結只注入社媒文案。';

-- 回填：beauty → 美妝、fashion → 時尚；名稱含美妝／暗瘡／beauty 的站也歸美妝。
UPDATE public.content_sites AS s
SET primary_tag = CASE
  WHEN s.domains[1] = 'beauty' THEN '美妝'
  WHEN s.domains[1] = 'fashion' THEN '時尚'
  WHEN coalesce(w.website_name, '') ~ '(美妝|美容|暗瘡|beauty|Beauty)' THEN '美妝'
  WHEN coalesce(w.website_name, '') ~ '(時尚|穿搭|fashion|Fashion)' THEN '時尚'
  ELSE NULL
END
FROM public.webandsystem_list AS w
WHERE w.id = s.website_profile_id
  AND s.primary_tag IS NULL;

-- 仍無法判斷的 active 站點：先以「生活」承接，避免 CHECK 擋住上線；
-- 營運人員可在站點設定改成正確的主站標籤。
UPDATE public.content_sites
SET primary_tag = '生活'
WHERE primary_tag IS NULL AND status = 'active';

ALTER TABLE public.content_sites
  DROP CONSTRAINT IF EXISTS content_sites_daily_article_limit_check;
ALTER TABLE public.content_sites
  ADD CONSTRAINT content_sites_daily_article_limit_check
  CHECK (daily_article_limit >= 0 AND daily_article_limit <= 50);

ALTER TABLE public.content_sites
  DROP CONSTRAINT IF EXISTS content_sites_default_promotion_url_check;
ALTER TABLE public.content_sites
  ADD CONSTRAINT content_sites_default_promotion_url_check
  CHECK (default_promotion_url IS NULL OR default_promotion_url ~* '^https?://');

ALTER TABLE public.content_sites
  DROP CONSTRAINT IF EXISTS content_sites_primary_tag_check;
ALTER TABLE public.content_sites
  ADD CONSTRAINT content_sites_primary_tag_check
  CHECK (primary_tag IS NULL OR length(btrim(primary_tag)) BETWEEN 1 AND 20);

-- 啟用中的站點必須有主站固定標籤（V2 不變量）。
DO $$
DECLARE
  missing int;
BEGIN
  SELECT count(*) INTO missing
  FROM public.content_sites
  WHERE status = 'active' AND (primary_tag IS NULL OR btrim(primary_tag) = '');
  IF missing > 0 THEN
    RAISE EXCEPTION '有 % 個啟用中站點沒有 primary_tag，請先補齊再套用 V2 migration', missing;
  END IF;
END $$;

ALTER TABLE public.content_sites
  DROP CONSTRAINT IF EXISTS content_sites_primary_tag_required_check;
ALTER TABLE public.content_sites
  ADD CONSTRAINT content_sites_primary_tag_required_check
  CHECK (status <> 'active' OR (primary_tag IS NOT NULL AND btrim(primary_tag) <> ''));

-- 移除硬編碼領域限制（domains 欄位保留給舊資料與歷史查詢）。
ALTER TABLE public.content_sites
  DROP CONSTRAINT IF EXISTS content_sites_domains_check;

-- 依主站標籤找站點（同標籤多站時再做受眾適配）。
CREATE INDEX IF NOT EXISTS content_sites_primary_tag_idx
  ON public.content_sites (primary_tag)
  WHERE status = 'active';
