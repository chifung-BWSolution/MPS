-- ============================================================
-- 社媒自動化營運 · 每組每日生成數量預設值（2026-12-07）
--
-- 上一個 migration 把 daily_generation_limit 預設成 0（不限），
-- 部署後 auto_tick 會按組獨立生成，短時間內可能比原本全域 5 篇更多。
-- 為避免上線首日爆量／模型成本失控，預設改為 2 篇／組／日；
-- 營運人員可在「編輯組」自行調高或設回 0（不限）。
-- ============================================================

ALTER TABLE public.content_social_groups
  ALTER COLUMN daily_generation_limit SET DEFAULT 2;

-- 建欄時已有的組都是 0（不限），一併收斂到 2；之後由營運人員自行調整。
UPDATE public.content_social_groups
SET daily_generation_limit = 2
WHERE daily_generation_limit = 0;

COMMENT ON COLUMN public.content_social_groups.daily_generation_limit IS
  '每日最多生成幾篇（預設 2，0 = 不限，上限 100）；手動控制每個組的產量。';
