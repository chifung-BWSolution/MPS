-- Retire only the untouched examples. Preserve configured boards and all attached content.
LOCK TABLE public.hotspot_boards, public.hotspot_items, public.hotspot_targets,
  public.hotspot_item_boards IN SHARE ROW EXCLUSIVE MODE;
DELETE FROM public.hotspot_boards b
WHERE b.slug IN ('furniture', 'furniture-small-space', 'furniture-dining-table')
  AND NOT EXISTS (
    SELECT 1 FROM public.hotspot_boards s
    WHERE s.slug IN ('furniture', 'furniture-small-space', 'furniture-dining-table')
      AND (s.updated_at <> s.created_at OR s.domain <> '家具'
        OR EXISTS (SELECT 1 FROM public.hotspot_items i WHERE i.board_id = s.id)
        OR EXISTS (SELECT 1 FROM public.hotspot_targets t WHERE t.board_id = s.id)
        OR EXISTS (SELECT 1 FROM public.hotspot_item_boards ib WHERE ib.board_id = s.id)
        OR EXISTS (SELECT 1 FROM public.hotspot_boards child WHERE child.parent_slug = s.slug
                   AND child.slug NOT IN ('furniture-small-space', 'furniture-dining-table')))
  );

-- Historical observations lack provenance and cannot establish today's increase.
ALTER TABLE public.hotspot_observations ADD COLUMN IF NOT EXISTS likes_source text;

CREATE OR REPLACE VIEW public.hotspot_rising_evidence WITH (security_invoker = true) AS
WITH recent AS (
  SELECT item_id, likes_source, observed_at, likes FROM public.hotspot_observations
  WHERE likes_source IS NOT NULL AND observed_at BETWEEN now() - interval '24 hours' AND now()
), latest AS (
  SELECT DISTINCT ON (item_id, likes_source) * FROM recent
  ORDER BY item_id, likes_source, observed_at DESC
)
SELECT DISTINCT ON (c.item_id) c.item_id, c.likes_source,
  a.observed_at AS first_at, b.observed_at AS middle_at, c.observed_at AS last_at,
  a.likes AS first_likes, b.likes AS middle_likes, c.likes AS last_likes
FROM latest c
CROSS JOIN LATERAL (
  SELECT * FROM recent r WHERE r.item_id = c.item_id AND r.likes_source = c.likes_source
    AND r.observed_at <= c.observed_at - interval '15 minutes'
  ORDER BY r.observed_at DESC LIMIT 1
) b
CROSS JOIN LATERAL (
  SELECT * FROM recent r WHERE r.item_id = c.item_id AND r.likes_source = c.likes_source
    AND r.observed_at <= b.observed_at - interval '15 minutes'
  ORDER BY r.observed_at DESC LIMIT 1
) a
WHERE b.likes >= a.likes AND c.likes - b.likes >= 3
  AND (c.likes - b.likes) * extract(epoch FROM b.observed_at - a.observed_at)
      >= 2 * (b.likes::numeric - a.likes) * extract(epoch FROM c.observed_at - b.observed_at)
ORDER BY c.item_id, c.observed_at DESC, c.likes_source;

CREATE OR REPLACE VIEW public.hotspot_daily_board_feed WITH (security_invoker = true) AS
SELECT f.*, to_jsonb(e) - 'item_id' AS rising_evidence
FROM public.hotspot_board_feed f
JOIN public.hotspot_rising_evidence e ON e.item_id = f.id
WHERE f.effective_verdict = 'publishable' AND f.gate_version IS NOT NULL
  AND f.platform IN ('instagram', 'threads', 'facebook') AND f.source_kind <> 'ad_keyword'
  AND coalesce(f.first_posted_at, f.posted_at) BETWEEN now() - interval '7 days' AND now()
  AND jsonb_array_length(f.verified_points) > 0 AND jsonb_array_length(f.outline) >= 3;

CREATE OR REPLACE VIEW public.hotspot_daily_feed WITH (security_invoker = true) AS
SELECT DISTINCT ON (d.id) d.* FROM public.hotspot_daily_board_feed d
JOIN public.hotspot_boards b ON b.id = d.board_id
ORDER BY d.id, b.sort_order, b.slug;

REVOKE ALL ON public.hotspot_rising_evidence, public.hotspot_daily_board_feed,
  public.hotspot_daily_feed FROM PUBLIC, anon;
GRANT SELECT ON public.hotspot_rising_evidence, public.hotspot_daily_board_feed,
  public.hotspot_daily_feed TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
