-- In-progress artist invite forms. Kept off kol_apply so a partial fill
-- is not treated as a submitted application (and is not picked up by the
-- weekday new-application digest). The invite token is the capability:
-- public clients can only load or save the one token they already have.

CREATE TABLE public.artist_form_draft (
  invite_token text PRIMARY KEY,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT artist_form_draft_token_format
    CHECK (invite_token ~ '^[A-Za-z0-9_-]{8,80}$'),
  CONSTRAINT artist_form_draft_payload_object
    CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT artist_form_draft_payload_size
    CHECK (octet_length(payload::text) <= 900000)
);

ALTER TABLE public.artist_form_draft ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.artist_form_draft FROM PUBLIC, anon;
GRANT SELECT, DELETE ON TABLE public.artist_form_draft TO authenticated;
GRANT ALL ON TABLE public.artist_form_draft TO service_role;

CREATE POLICY "Allow read for authenticated users"
  ON public.artist_form_draft
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Allow delete for authenticated users"
  ON public.artist_form_draft
  FOR DELETE
  TO authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.load_artist_form_draft(invite_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  token text := btrim(coalesce(invite_token, ''));
  result jsonb;
BEGIN
  IF token !~ '^[A-Za-z0-9_-]{8,80}$' THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'payload', d.payload,
    'updated_at', d.updated_at
  )
  INTO result
  FROM public.artist_form_draft AS d
  WHERE d.invite_token = token;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_artist_form_draft(invite_token text, payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  token text := btrim(coalesce(invite_token, ''));
BEGIN
  IF token !~ '^[A-Za-z0-9_-]{8,80}$' THEN
    RAISE EXCEPTION 'invalid invite token';
  END IF;

  IF payload IS NULL OR jsonb_typeof(payload) <> 'object' THEN
    RAISE EXCEPTION 'payload must be a JSON object';
  END IF;

  IF octet_length(payload::text) > 900000 THEN
    RAISE EXCEPTION 'draft payload is too large';
  END IF;

  INSERT INTO public.artist_form_draft (invite_token, payload, updated_at)
  VALUES (token, payload, now())
  ON CONFLICT (invite_token) DO UPDATE
    SET payload = EXCLUDED.payload,
        updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_artist_form_draft(invite_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  token text := btrim(coalesce(invite_token, ''));
BEGIN
  IF token !~ '^[A-Za-z0-9_-]{8,80}$' THEN
    RETURN;
  END IF;

  DELETE FROM public.artist_form_draft AS d
  WHERE d.invite_token = token;
END;
$$;

REVOKE ALL ON FUNCTION public.load_artist_form_draft(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_artist_form_draft(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_artist_form_draft(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.load_artist_form_draft(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_artist_form_draft(text, jsonb) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_artist_form_draft(text) TO authenticated, service_role;
