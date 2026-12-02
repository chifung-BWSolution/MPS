-- Transactional integration check. No fixture survives rollback.
BEGIN;
DO $test$
DECLARE
  key text:=gen_random_uuid()::text;
  d jsonb:=jsonb_build_object('platform','threads','source_kind','account','external_id',key,
    'media_type','image','posted_at',now()-interval '3 hours','url','https://www.threads.com/t/'||key);
  result jsonb:=jsonb_build_object('verdict','publishable','board_slug','beauty','reason','fixture',
    'verified_points',jsonb_build_array('fact'),'outline',jsonb_build_array('a','b','c'),'evidence','[]'::jsonb,
    'open_questions','[]'::jsonb,'gate_version','test');
  boards jsonb:=jsonb_build_array(jsonb_build_object('result',result));
  rid uuid; verdict text; want_pass boolean;
BEGIN
  FOREACH want_pass IN ARRAY ARRAY[false,true] LOOP
    d:=jsonb_set(d,'{external_id}',to_jsonb(gen_random_uuid()::text));
    PERFORM hotspot_track(jsonb_build_array(d));
    SELECT id INTO STRICT rid FROM hotspot_receipts WHERE platform='threads' AND external_id=d->>'external_id';
    IF EXISTS(SELECT 1 FROM hotspot_items WHERE id=rid) THEN RAISE EXCEPTION 'raw material stored'; END IF;
    IF hotspot_finish_gate(rid,'test','caption',NULL,NULL,result,boards)<>'skipped' THEN RAISE EXCEPTION 'cold item admitted'; END IF;
    INSERT INTO hotspot_observations(item_id,observed_at,likes_source,likes,engagement)
    VALUES(rid,now()-interval '2 hours','test',10,10),(rid,now()-interval '1 hour','test',12,12),(rid,now(),'test',24,24);
    IF want_pass THEN
      verdict:=hotspot_finish_gate(rid,'test','caption',NULL,NULL,result,boards);
      IF verdict<>'admitted' OR NOT EXISTS(SELECT 1 FROM hotspot_daily_feed WHERE id=rid)
        THEN RAISE EXCEPTION 'qualified item missing'; END IF;
    ELSE
      verdict:=hotspot_finish_gate(rid,'test',NULL,NULL,NULL,'{"verdict":"excluded"}','[]');
      PERFORM hotspot_track(jsonb_build_array(d));
      IF verdict<>'rejected' OR EXISTS(SELECT 1 FROM hotspot_items WHERE id=rid)
        OR EXISTS(SELECT 1 FROM hotspot_gate_queue WHERE id=rid)
        OR EXISTS(SELECT 1 FROM hotspot_observations WHERE item_id=rid)
        OR NOT EXISTS(SELECT 1 FROM hotspot_receipts WHERE id=rid AND state='rejected' AND url IS NULL AND model='test')
        THEN RAISE EXCEPTION 'rejected item retained or retried'; END IF;
    END IF;
  END LOOP;
END $test$;
ROLLBACK;
