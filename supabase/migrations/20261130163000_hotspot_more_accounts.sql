-- 熱點雷達：補上 2026-11-30 實測有近文的 Instagram 公開帳號。
-- 只新增列。ON CONFLICT DO NOTHING，不改既有目標，也不動檢查約束。
-- 這些帳號的 Instagram RSS 都有近文；掃描時會再用同一個 handle 抓 Threads。

INSERT INTO public.hotspot_targets (kind, platform, value, value_normalized, label, notes, active)
VALUES
  ('account', 'instagram', 'laneigehk', 'laneigehk', '品牌 · Laneige', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'romand_hk', 'romand_hk', '品牌 · rom&nd', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'logonhk', 'logonhk', '競品 · LOG-ON', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'ellehongkong', 'ellehongkong', '媒體 · ELLE HK', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'harpersbazaarhk', 'harpersbazaarhk', '媒體 · Harper''s Bazaar HK', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'voguehongkong', 'voguehongkong', '媒體 · Vogue HK', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'cosmopolitan_hk', 'cosmopolitan_hk', '媒體 · Cosmopolitan HK', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'yslbeauty', 'yslbeauty', '品牌 · YSL Beauty', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'maccosmetics', 'maccosmetics', '品牌 · M·A·C', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'guerlain', 'guerlain', '品牌 · Guerlain', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'diorbeauty', 'diorbeauty', '品牌 · Dior Beauty', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'hudabeauty', 'hudabeauty', '品牌 · Huda Beauty', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'charlottetilbury', 'charlottetilbury', '品牌 · Charlotte Tilbury', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'kosas', 'kosas', '品牌 · Kosas', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'tatcha', 'tatcha', '品牌 · Tatcha', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'theordinary', 'theordinary', '品牌 · The Ordinary', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'refybeauty', 'refybeauty', '品牌 · REFY', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'tower28beauty', 'tower28beauty', '品牌 · Tower 28', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'cerave', 'cerave', '品牌 · CeraVe', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'saiebeauty', 'saiebeauty', '品牌 · Saie', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'toofaced', 'toofaced', '品牌 · Too Faced', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'tartecosmetics', 'tartecosmetics', '品牌 · Tarte', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'anastasiabeverlyhills', 'anastasiabeverlyhills', '品牌 · Anastasia Beverly Hills', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'iliabeauty', 'iliabeauty', '品牌 · ILIA', 'Instagram 公開 RSS，2026-11-30 實測有近文', true),
  ('account', 'instagram', 'patrickta', 'patrickta', '品牌 · Patrick Ta', 'Instagram 公開 RSS，2026-11-30 實測有近文', true)
ON CONFLICT ON CONSTRAINT hotspot_targets_unique_value DO NOTHING;
