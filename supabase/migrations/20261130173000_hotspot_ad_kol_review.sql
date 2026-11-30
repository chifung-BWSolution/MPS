-- 熱點雷達：依近文覆核商業網紅。
-- 停用近文以生活、投票、飼養為主的帳號。
-- 新增近文裡有品牌合作、折扣碼或產品推廣的帳號。
-- 不改其他目標，不刪已抓到的內容。

UPDATE public.hotspot_targets
SET active = false,
    notes = coalesce(notes, '') || '；2026-11-30 覆核近文不是商業內容，已停用',
    updated_at = now()
WHERE kind = 'account'
  AND platform = 'instagram'
  AND value IN ('amandaensing', 'bianca', 'bretmanrock', 'ericataylor2347')
  AND active = true;

INSERT INTO public.hotspot_targets (kind, platform, value, value_normalized, label, notes, active)
VALUES
  ('account', 'instagram', 'nabilla', 'nabilla', '網紅 · Nabilla', '2026-11-30 覆核近文有 L''Oréal Pro、Maybelline 合作', true),
  ('account', 'instagram', 'avani', 'avani', '網紅 · Avani', '2026-11-30 覆核近文有 Sephora、Valentino Beauty 合作', true),
  ('account', 'instagram', 'paige_desorbo', 'paige_desorbo', '網紅 · Paige DeSorbo', '2026-11-30 覆核近文有 #ad 與 YSL Beauty 合作', true),
  ('account', 'instagram', 'narins_beauty', 'narins_beauty', '網紅 · Narins Beauty', '2026-11-30 覆核近文有腮紅與香水產品發布', true),
  ('account', 'instagram', 'jackieaina', 'jackieaina', '網紅 · Jackie Aina', '2026-11-30 覆核近文有 Olay、L''Oréal、Sephora 合作', true),
  ('account', 'instagram', 'glamlifeguru', 'glamlifeguru', '網紅 · Tati Westbrook', '2026-11-30 覆核近文有折扣碼與 Dior、Sephora 產品', true),
  ('account', 'instagram', 'vivi', 'vivi', '網紅 · Vivi', '2026-11-30 覆核近文有 Kiko、彩妝廠與包材市場內容', true)
ON CONFLICT ON CONSTRAINT hotspot_targets_unique_value DO NOTHING;
