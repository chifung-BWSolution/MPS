-- 熱點雷達：補上內容偏商業合作的美妝網紅。
-- 名單來自 GitHub 公開資料：influencer-marketing-finder 的美妝結果，
-- 以及 AlessiaDG/Data-science-for-Citizens 的 Beauty 分類。
-- 只新增 Instagram 帳號。ON CONFLICT DO NOTHING，不改既有目標。

INSERT INTO public.hotspot_targets (kind, platform, value, value_normalized, label, notes, active)
VALUES
  ('account', 'instagram', 'mikaylajmakeup', 'mikaylajmakeup', '網紅 · Mikayla Nogueira', 'GitHub 美妝商業網紅名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'ericataylor2347', 'ericataylor2347', '網紅 · Erica Taylor', 'GitHub 美妝商業網紅名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'darcybylauren', 'darcybylauren', '網紅 · Lauren Janelle', 'GitHub 美妝商業網紅名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'jamiegenevieve', 'jamiegenevieve', '網紅 · Jamie Genevieve', 'GitHub 美妝商業網紅名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'amandaensing', 'amandaensing', '網紅 · Amanda Ensing', 'GitHub 美妝商業網紅名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'nikkietutorials', 'nikkietutorials', '網紅 · NikkieTutorials', 'GitHub Beauty 分類名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'jamescharles', 'jamescharles', '網紅 · James Charles', 'GitHub Beauty 分類名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'bretmanrock', 'bretmanrock', '網紅 · Bretman Rock', 'GitHub Beauty 分類名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'bianca', 'bianca', '網紅 · Boca Rosa', 'GitHub Beauty 分類名單，2026-11-30 Instagram RSS 實測有近文', true),
  ('account', 'instagram', 'goar_avetisyan', 'goar_avetisyan', '網紅 · Goar Avetisyan', 'GitHub Beauty 分類名單，2026-11-30 Instagram RSS 實測有近文', true)
ON CONFLICT ON CONSTRAINT hotspot_targets_unique_value DO NOTHING;
