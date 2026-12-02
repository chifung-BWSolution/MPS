-- The private receipt contains identifiers and counters only. A full item is created on admission.
CREATE TABLE public.hotspot_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL, external_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('watch','rejected','admitted')),
  reason text, model text, decided_at timestamptz,
  url text, posted_at timestamptz, source_kind text, media_type text,
  target_id uuid REFERENCES public.hotspot_targets ON DELETE SET NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  next_try_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform, external_id)
);
ALTER TABLE public.hotspot_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hotspot_receipts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.hotspot_receipts TO service_role;
CREATE INDEX hotspot_watch_idx ON public.hotspot_receipts(platform,posted_at DESC) WHERE state='watch';

ALTER TABLE public.hotspot_items ADD COLUMN admission_evidence jsonb;
-- Preserve any cards which genuinely passed the previous live gate.
UPDATE public.hotspot_items i SET admission_evidence=d.rising_evidence
FROM public.hotspot_daily_feed d WHERE d.id=i.id AND i.verdict='publishable';
INSERT INTO public.hotspot_receipts
  (id, platform, external_id, state, reason, url, posted_at, source_kind, media_type, target_id, first_seen_at)
SELECT id, platform, external_id,
  CASE WHEN admission_evidence IS NOT NULL THEN 'admitted' ELSE 'watch' END,
  CASE WHEN verdict='excluded' AND gate_at IS NOT NULL THEN 'editorial_excluded'
       WHEN origin_item_id IS NOT NULL THEN 'repost' END,
  url, posted_at, source_kind, media_type, target_id, first_seen_at FROM public.hotspot_items;
ALTER TABLE public.hotspot_observations DROP CONSTRAINT hotspot_observations_item_id_fkey,
  ADD FOREIGN KEY (item_id) REFERENCES public.hotspot_receipts(id) ON DELETE CASCADE;

CREATE FUNCTION public.hotspot_observe_active_receipt() RETURNS trigger LANGUAGE plpgsql
SET search_path=public AS $$
BEGIN
  PERFORM 1 FROM hotspot_receipts WHERE id=NEW.item_id AND state='watch' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hotspot_watch_only BEFORE INSERT ON public.hotspot_observations
  FOR EACH ROW EXECUTE FUNCTION public.hotspot_observe_active_receipt();

CREATE FUNCTION public.hotspot_expire_receipts() RETURNS void LANGUAGE plpgsql
SET search_path = public AS $$
BEGIN
  UPDATE hotspot_receipts SET state='rejected',
    reason=coalesce(reason, CASE WHEN source_kind='ad_keyword' OR platform NOT IN ('instagram','threads','facebook')
                            THEN 'unsupported' ELSE 'outside_window' END),
    url=NULL, target_id=NULL, source_kind=NULL, media_type=NULL, posted_at=NULL, decided_at=now()
  WHERE state='watch' AND (reason IN ('editorial_excluded','repost') OR source_kind='ad_keyword'
    OR platform NOT IN ('instagram','threads','facebook') OR coalesce(posted_at,first_seen_at)<now()-interval '7 days');
  DELETE FROM hotspot_observations o WHERE observed_at<now()-interval '24 hours'
    OR EXISTS (SELECT 1 FROM hotspot_receipts r WHERE r.id=o.item_id AND r.state='rejected');
END $$;
SELECT public.hotspot_expire_receipts();

-- All older clients and existing feeds also enforce admission through the base table policy.
ALTER POLICY hotspot_items_read ON public.hotspot_items
  USING (admission_evidence IS NOT NULL AND effective_verdict='publishable');
ALTER POLICY hotspot_observations_read ON public.hotspot_observations
  USING (EXISTS (SELECT 1 FROM public.hotspot_items i WHERE i.id=item_id));
ALTER POLICY hotspot_item_boards_read ON public.hotspot_item_boards
  USING (verdict='publishable' AND EXISTS (SELECT 1 FROM public.hotspot_items i WHERE i.id=item_id));
ALTER POLICY hotspot_item_sources_read ON public.hotspot_item_sources
  USING (EXISTS (SELECT 1 FROM public.hotspot_items i WHERE i.id=item_id));
-- Existing rows are cleaned separately after backup. No future writer can insert an unapproved item.
ALTER TABLE public.hotspot_items ADD CONSTRAINT hotspot_requires_admission
  CHECK (admission_evidence IS NOT NULL) NOT VALID;

CREATE FUNCTION public.hotspot_track(p_rows jsonb) RETURNS integer LANGUAGE plpgsql
SET search_path = public AS $$
DECLARE d record; r hotspot_receipts%rowtype; added integer:=0; n integer;
BEGIN
  FOR d IN SELECT DISTINCT ON(platform,external_id) *
    FROM jsonb_to_recordset(p_rows) AS row(platform text, external_id text, url text, posted_at timestamptz,
      source_kind text, media_type text, target_id uuid, likes_source text, likes integer, comments integer)
    ORDER BY platform,external_id LOOP
    INSERT INTO hotspot_receipts(platform,external_id,state,url,posted_at,source_kind,media_type,target_id)
    VALUES(d.platform,d.external_id,'watch',d.url,d.posted_at,d.source_kind,d.media_type,d.target_id)
    ON CONFLICT(platform,external_id) DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT;
    added:=added+n;
    SELECT * INTO STRICT r FROM hotspot_receipts WHERE platform=d.platform AND external_id=d.external_id FOR UPDATE;
    IF r.state <> 'watch' THEN CONTINUE; END IF;
    IF r.posted_at IS NULL AND d.posted_at IS NOT NULL THEN
      UPDATE hotspot_receipts SET posted_at=d.posted_at WHERE id=r.id;
    END IF;
    IF d.likes_source IN ('apify','threads_search') AND d.likes>=0 AND d.source_kind<>'ad_keyword'
       AND coalesce(r.posted_at,d.posted_at) BETWEEN now()-interval '7 days' AND now() THEN
      INSERT INTO hotspot_observations(item_id,likes_source,likes,comments,engagement)
      VALUES(r.id,d.likes_source,d.likes,coalesce(d.comments,0),d.likes+coalesce(d.comments,0))
      ON CONFLICT(item_id,observed_at) DO NOTHING;
    END IF;
  END LOOP;
  PERFORM hotspot_expire_receipts();
  RETURN added;
END $$;

CREATE VIEW public.hotspot_gate_queue WITH(security_invoker=true) AS
SELECT r.*,e.last_at FROM public.hotspot_receipts r JOIN public.hotspot_rising_evidence e ON e.item_id=r.id
WHERE r.state='watch' AND r.next_try_at<=now() AND r.posted_at BETWEEN now()-interval '7 days' AND now();
REVOKE ALL ON public.hotspot_gate_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hotspot_gate_queue TO service_role;

CREATE FUNCTION public.hotspot_finish_gate(p_id uuid,p_model text,p_caption text,p_thumbnail text,p_fingerprint text,
  p_result jsonb,p_boards jsonb) RETURNS text LANGUAGE plpgsql SET search_path=public AS $$
DECLARE r hotspot_receipts%rowtype; proof jsonb; main_board uuid; j jsonb; bid uuid; v text;
BEGIN
  SELECT * INTO r FROM hotspot_receipts WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR r.state<>'watch' THEN RETURN 'skipped'; END IF;
  SELECT to_jsonb(e)-'item_id' INTO proof FROM hotspot_rising_evidence e WHERE e.item_id=p_id;
  IF proof IS NULL OR r.posted_at IS NULL OR r.posted_at NOT BETWEEN now()-interval '7 days' AND now()
     OR nullif(trim(p_model),'') IS NULL THEN RETURN 'skipped'; END IF;
  SELECT id INTO main_board FROM hotspot_boards WHERE slug=p_result->>'board_slug' AND active;
  v:=p_result->>'verdict';
  IF v NOT IN ('publishable','excluded','needs_evidence') OR v IS NULL THEN RETURN 'skipped'; END IF;
  IF v='publishable' AND (main_board IS NULL OR nullif(trim(p_caption),'') IS NULL OR
      coalesce(jsonb_array_length(p_result->'verified_points'),0)<1 OR
      coalesce(jsonb_array_length(p_result->'outline'),0)<3) THEN RETURN 'skipped'; END IF;
  IF v='publishable' AND nullif(p_fingerprint,'') IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_fingerprint,0));
    IF EXISTS (SELECT 1 FROM hotspot_items WHERE admission_evidence IS NOT NULL AND content_fingerprint=p_fingerprint)
      THEN v:='repost'; END IF;
  END IF;
  IF v<>'publishable' THEN
    UPDATE hotspot_receipts SET state='rejected',reason=v,model=p_model,decided_at=now(),
      url=NULL,posted_at=NULL,source_kind=NULL,media_type=NULL,target_id=NULL WHERE id=p_id;
    DELETE FROM hotspot_observations WHERE item_id=p_id;
    RETURN 'rejected';
  END IF;
  -- A legacy unadmitted copy may still exist during a rolling deployment.
  DELETE FROM hotspot_items i WHERE i.id=r.id AND i.admission_evidence IS NULL AND i.reviewed_by IS NULL
    AND NOT EXISTS(SELECT 1 FROM hotspot_favorites f WHERE f.item_id=i.id);
  INSERT INTO hotspot_items(id,platform,external_id,source_kind,url,target_id,media_type,posted_at,first_posted_at,
    first_seen_at,caption,thumbnail_url,content_fingerprint,likes,engagement,raw,admission_evidence,
    board_id,verdict,verdict_reason,subject,reader_question,draft_title,verified_points,outline,open_questions,evidence,gate_version,gate_at)
  VALUES (r.id,r.platform,r.external_id,r.source_kind,r.url,r.target_id,r.media_type,r.posted_at,r.posted_at,
    r.first_seen_at,p_caption,p_thumbnail,p_fingerprint,(proof->>'last_likes')::integer,(proof->>'last_likes')::integer,
    jsonb_build_object('comments_available',false,'gate_model',p_model),proof,
    main_board,v,p_result->>'reason',p_result->>'subject',p_result->>'reader_question',p_result->>'draft_title',
    p_result->'verified_points',p_result->'outline',p_result->'open_questions',p_result->'evidence',p_result->>'gate_version',now());
  FOR j IN SELECT value->'result' FROM jsonb_array_elements(p_boards) LOOP
    SELECT id INTO bid FROM hotspot_boards WHERE slug=j->>'board_slug' AND active;
    IF bid IS NOT NULL AND j->>'verdict'='publishable' THEN
      INSERT INTO hotspot_item_boards(item_id,board_id,verdict,verdict_reason,subject,reader_question,draft_title,
        verified_points,outline,open_questions,gate_version,gated_at,is_primary)
      VALUES(r.id,bid,'publishable',j->>'reason',j->>'subject',j->>'reader_question',j->>'draft_title',
        j->'verified_points',j->'outline',j->'open_questions',j->>'gate_version',now(),bid=main_board);
    END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM hotspot_item_boards WHERE item_id=r.id AND is_primary) THEN
    RAISE EXCEPTION 'missing primary board judgment';
  END IF;
  UPDATE hotspot_receipts SET state='admitted',model=p_model,decided_at=now() WHERE id=r.id;
  RETURN 'admitted';
END $$;
REVOKE ALL ON FUNCTION public.hotspot_expire_receipts(),public.hotspot_track(jsonb),
  public.hotspot_finish_gate(uuid,text,text,text,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hotspot_expire_receipts(),public.hotspot_track(jsonb),
  public.hotspot_finish_gate(uuid,text,text,text,text,jsonb,jsonb) TO service_role;

CREATE VIEW public.hotspot_admitted_board_feed WITH(security_invoker=true) AS
SELECT f.*,i.admission_evidence AS rising_evidence FROM public.hotspot_board_feed f
JOIN public.hotspot_items i ON i.id=f.id
WHERE f.effective_verdict='publishable' AND f.verdict='publishable' AND i.admission_evidence IS NOT NULL;
CREATE VIEW public.hotspot_admitted_feed WITH(security_invoker=true) AS
SELECT DISTINCT ON (f.id) f.* FROM public.hotspot_admitted_board_feed f JOIN public.hotspot_boards b ON b.id=f.board_id
ORDER BY f.id,b.sort_order,b.slug;
REVOKE ALL ON public.hotspot_admitted_feed,public.hotspot_admitted_board_feed FROM PUBLIC,anon;
GRANT SELECT ON public.hotspot_admitted_feed,public.hotspot_admitted_board_feed TO authenticated,service_role;
CREATE OR REPLACE VIEW public.hotspot_daily_board_feed WITH(security_invoker=true) AS
SELECT * FROM public.hotspot_admitted_board_feed
WHERE (rising_evidence->>'first_at')::timestamptz BETWEEN now()-interval '24 hours' AND now();
NOTIFY pgrst,'reload schema';
