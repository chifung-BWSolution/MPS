-- ============================================================
-- 社媒自動化營運 · 移除已淘汰的分組「每日最多自動產幾篇」
--
-- 背景：
--   V2 起每組每日產量由 `daily_distribution_limit` 控制；舊的
--   `daily_generation_limit` 只是過渡欄位，後端 update_group 已不寫入，
--   前端也不再顯示。先保留資料回填，再安全移除欄位與 CHECK。
--
-- 執行順序（重要）：
--   先部署已移除舊欄位引用的 content-social 與前端，再套此 migration。
--   舊版 content-social 仍會 select 此欄位；太早 drop 會令 list 失敗。
-- ============================================================

DO $$
DECLARE
  constraint_name text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'content_social_groups'
      AND column_name = 'daily_generation_limit'
  ) THEN
    -- 保留舊資料語義：尚未設定分流上限的組，沿用舊值（0 = 跟隨主站全部）。
    EXECUTE $sql$
      UPDATE public.content_social_groups
      SET daily_distribution_limit = LEAST(daily_generation_limit, 100)
      WHERE daily_distribution_limit = 0
        AND daily_generation_limit > 0
    $sql$;

    -- 找到實際 constraint 名稱再刪，避免依賴自動命名。
    FOR constraint_name IN
      SELECT con.conname
      FROM pg_constraint con
      WHERE con.conrelid = 'public.content_social_groups'::regclass
        AND con.contype = 'c'
        AND pg_get_constraintdef(con.oid) LIKE '%daily_generation_limit%'
    LOOP
      EXECUTE format(
        'ALTER TABLE public.content_social_groups DROP CONSTRAINT %I',
        constraint_name
      );
    END LOOP;

    ALTER TABLE public.content_social_groups
      DROP COLUMN IF EXISTS daily_generation_limit;
  END IF;
END $$;

COMMENT ON COLUMN public.content_social_groups.daily_distribution_limit IS
  '每組每日最多從主文承接幾篇分流；0 = 跟隨主站全部。這是唯一的分組每日篇數控制欄位。';
