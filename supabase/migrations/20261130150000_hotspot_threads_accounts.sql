-- 熱點雷達：平台加上 Threads，並補上已實測的公開帳號。
--
-- 只允許 instagram / facebook / threads。
-- 新增列用 ON CONFLICT DO NOTHING，不改既有目標的名稱或啟用狀態。

DO $$
DECLARE
  cons record;
BEGIN
  FOR cons IN
    SELECT con.conname, rel.relname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname IN ('hotspot_targets', 'hotspot_items')
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%platform%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', cons.relname, cons.conname);
  END LOOP;
END $$;

ALTER TABLE public.hotspot_targets
  ADD CONSTRAINT hotspot_targets_platform_check
  CHECK (platform IN ('instagram', 'facebook', 'threads'));

ALTER TABLE public.hotspot_items
  ADD CONSTRAINT hotspot_items_platform_check
  CHECK (platform IN ('instagram', 'facebook', 'threads'));

INSERT INTO public.hotspot_targets (kind, platform, value, value_normalized, label, notes, active)
VALUES
  ('account', 'threads', 'sephorahk', 'sephorahk', 'Sephora HK', 'Threads 公開時間線，2026-11-30 實測有近文', true),
  ('account', 'threads', 'hkwatsons', 'hkwatsons', '屈臣氏', 'Threads 公開時間線，2026-11-30 實測有近文', true),
  ('account', 'threads', 'be_hk', 'be_hk', 'BE', 'Threads 公開時間線，2026-11-30 實測有近文', true),
  ('account', 'threads', 'yandyhk', 'yandyhk', 'yandyhk', 'Threads 公開時間線，2026-11-30 實測有近文', true),
  ('account', 'threads', 'ukilaw', 'ukilaw', 'ukilaw', 'Threads 公開時間線，2026-11-30 實測有近文', true),
  ('account', 'threads', 'sephora', 'sephora', 'Sephora', 'Threads 公開時間線，2026-11-30 實測有近文', true)
ON CONFLICT ON CONSTRAINT hotspot_targets_unique_value DO NOTHING;
