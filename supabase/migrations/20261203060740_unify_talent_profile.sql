-- Unify artist intake onto kol_apply and kol_profile.
-- Existing kol_apply and kol_profile columns are not dropped, renamed, or retyped.
-- Old artist tables stay until a later migration.

ALTER TABLE public.kol_profile
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS birth_date date,
  ADD COLUMN IF NOT EXISTS height text,
  ADD COLUMN IF NOT EXISTS weight text,
  ADD COLUMN IF NOT EXISTS talent_categories text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS cooperation_stage text;

ALTER TABLE public.kol_profile
  DROP CONSTRAINT IF EXISTS kol_profile_cooperation_stage_check;
ALTER TABLE public.kol_profile
  ADD CONSTRAINT kol_profile_cooperation_stage_check
  CHECK (
    cooperation_stage IS NULL
    OR cooperation_stage IN ('stage1', 'stage2', 'stage3', 'stage4', 'stage5')
  );

ALTER TABLE public.kol_apply
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS height text,
  ADD COLUMN IF NOT EXISTS weight text,
  ADD COLUMN IF NOT EXISTS talent_categories text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS interviewed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS interview_rating jsonb,
  ADD COLUMN IF NOT EXISTS interview_overall numeric(3,1),
  ADD COLUMN IF NOT EXISTS interview_notes text,
  ADD COLUMN IF NOT EXISTS interview_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS audition_media_urls text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS report_hours numeric(4,1);

ALTER TABLE public.kol_rating
  ADD COLUMN IF NOT EXISTS rating_kind text NOT NULL DEFAULT 'kol',
  ADD COLUMN IF NOT EXISTS detail jsonb;

ALTER TABLE public.kol_rating
  DROP CONSTRAINT IF EXISTS kol_rating_rating_kind_check;
ALTER TABLE public.kol_rating
  ADD CONSTRAINT kol_rating_rating_kind_check
  CHECK (rating_kind IN ('kol', 'interview'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'talent-photos',
  'talent-photos',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/svg+xml', 'image/tiff']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Allow select on talent-photos" ON storage.objects;
CREATE POLICY "Allow select on talent-photos"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'talent-photos');

DROP POLICY IF EXISTS "Allow insert on talent-photos" ON storage.objects;
CREATE POLICY "Allow insert on talent-photos"
  ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'talent-photos');

DROP POLICY IF EXISTS "Allow update on talent-photos" ON storage.objects;
CREATE POLICY "Allow update on talent-photos"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'talent-photos')
  WITH CHECK (bucket_id = 'talent-photos');

DROP POLICY IF EXISTS "Allow delete on talent-photos" ON storage.objects;
CREATE POLICY "Allow delete on talent-photos"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'talent-photos');

-- Stop before any copy if two different people would collapse onto one profile.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.confirmed_artist ca
    WHERE regexp_replace(coalesce(ca.phone, ''), '[^0-9]', '', 'g') <> ''
    GROUP BY regexp_replace(coalesce(ca.phone, ''), '[^0-9]', '', 'g')
    HAVING count(*) > 1
       AND count(DISTINCT lower(btrim(coalesce(ca.name_zh, ca.name_en, '')))) > 1
  ) THEN
    RAISE EXCEPTION 'cannot merge: confirmed artists share a phone with different names';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.confirmed_artist ca
    JOIN public.kol_profile p
      ON regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')
       = regexp_replace(coalesce(ca.phone, ''), '[^0-9]', '', 'g')
    WHERE regexp_replace(coalesce(ca.phone, ''), '[^0-9]', '', 'g') <> ''
      AND btrim(coalesce(p.name, '')) <> ''
      AND lower(btrim(p.name)) IS DISTINCT FROM lower(btrim(coalesce(ca.name_zh, '')))
      AND lower(btrim(p.name)) IS DISTINCT FROM lower(btrim(coalesce(ca.name_en, '')))
      AND (
        btrim(coalesce(ca.name_zh, '')) = ''
        OR position(lower(btrim(ca.name_zh)) IN lower(btrim(p.name))) = 0
      )
      AND (
        btrim(coalesce(ca.name_en, '')) = ''
        OR position(lower(btrim(ca.name_en)) IN lower(btrim(p.name))) = 0
      )
  ) THEN
    RAISE EXCEPTION 'cannot merge: a confirmed artist phone matches a different KOL profile';
  END IF;
END $$;

DO $$
DECLARE
  ca record;
  aa record;
  rj record;
  v_digits text;
  v_profile_id uuid;
  v_profile_name text;
  v_email text;
BEGIN
  FOR ca IN
    SELECT *
    FROM public.confirmed_artist
    ORDER BY confirmed_at
  LOOP
    SELECT id INTO v_profile_id
    FROM public.kol_profile
    WHERE raw_payload ->> 'legacyConfirmedArtistId' = ca.id::text
    LIMIT 1;

    v_digits := regexp_replace(coalesce(ca.phone, ''), '[^0-9]', '', 'g');

    IF v_profile_id IS NULL AND v_digits <> '' THEN
      SELECT id, name INTO v_profile_id, v_profile_name
      FROM public.kol_profile
      WHERE regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') = v_digits
      LIMIT 1;

      IF v_profile_id IS NOT NULL
         AND btrim(coalesce(v_profile_name, '')) <> ''
         AND lower(btrim(v_profile_name)) IS DISTINCT FROM lower(btrim(coalesce(ca.name_zh, '')))
         AND lower(btrim(v_profile_name)) IS DISTINCT FROM lower(btrim(coalesce(ca.name_en, '')))
         AND (
           btrim(coalesce(ca.name_zh, '')) = ''
           OR position(lower(btrim(ca.name_zh)) IN lower(btrim(v_profile_name))) = 0
         )
         AND (
           btrim(coalesce(ca.name_en, '')) = ''
           OR position(lower(btrim(ca.name_en)) IN lower(btrim(v_profile_name))) = 0
         )
      THEN
        RAISE EXCEPTION 'cannot merge: confirmed artist % shares a phone with kol_profile %', ca.id, v_profile_id;
      END IF;
    END IF;

    IF v_profile_id IS NULL THEN
      INSERT INTO public.kol_profile (
        name,
        name_en,
        phone,
        gender,
        height,
        weight,
        talent_categories,
        cooperation_stage,
        photo_url,
        source_system,
        primary_category,
        raw_payload
      )
      VALUES (
        NULLIF(btrim(coalesce(ca.name_zh, ca.name_en, '')), ''),
        NULLIF(btrim(coalesce(ca.name_en, '')), ''),
        NULLIF(btrim(coalesce(ca.phone, '')), ''),
        ca.gender,
        ca.height,
        ca.weight,
        COALESCE(ca.categories, '{}'::text[]),
        COALESCE(ca.cooperation_stage, 'stage3'),
        ca.photo_url,
        'manual',
        'other',
        COALESCE(ca.payload, '{}'::jsonb) || jsonb_build_object(
          'legacyConfirmedArtistId', ca.id,
          'legacyArtistApplyId', ca.artist_apply_id
        )
      )
      RETURNING id INTO v_profile_id;
    ELSE
      UPDATE public.kol_profile
      SET
        name = COALESCE(NULLIF(btrim(name), ''), NULLIF(btrim(coalesce(ca.name_zh, ca.name_en, '')), '')),
        name_en = COALESCE(name_en, NULLIF(btrim(coalesce(ca.name_en, '')), '')),
        gender = COALESCE(gender, ca.gender),
        height = COALESCE(height, ca.height),
        weight = COALESCE(weight, ca.weight),
        talent_categories = CASE
          WHEN talent_categories = '{}'::text[] THEN COALESCE(ca.categories, '{}'::text[])
          ELSE talent_categories
        END,
        cooperation_stage = COALESCE(cooperation_stage, ca.cooperation_stage),
        photo_url = COALESCE(photo_url, ca.photo_url),
        raw_payload = COALESCE(raw_payload, '{}'::jsonb) || jsonb_build_object(
          'legacyConfirmedArtistId', ca.id,
          'legacyArtistApplyId', ca.artist_apply_id
        ),
        updated_at = now()
      WHERE id = v_profile_id;
    END IF;
  END LOOP;

  FOR aa IN
    SELECT *
    FROM public.artist_apply
    ORDER BY submitted_at
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.kol_apply
      WHERE raw_payload ->> 'legacyArtistApplyId' = aa.id::text
    ) THEN
      CONTINUE;
    END IF;

    SELECT id INTO v_profile_id
    FROM public.kol_profile
    WHERE raw_payload ->> 'legacyArtistApplyId' = aa.id::text
    LIMIT 1;

    v_email := NULLIF(lower(btrim(coalesce(aa.email, ''))), '');
    IF v_email IS NOT NULL AND position('@' IN v_email) = 0 THEN
      v_email := NULL;
    END IF;

    INSERT INTO public.kol_apply (
      name,
      name_en,
      email,
      phone,
      gender,
      height,
      weight,
      talent_categories,
      instagram_account,
      photo_url,
      raw_payload,
      applied_at,
      audit_status,
      source,
      kol_profile_id,
      interviewed,
      interview_rating,
      interview_overall,
      interview_notes,
      interview_scheduled_at,
      audition_media_urls,
      report_hours
    )
    VALUES (
      NULLIF(btrim(coalesce(aa.name_zh, aa.name_en, '')), ''),
      NULLIF(btrim(coalesce(aa.name_en, '')), ''),
      v_email,
      NULLIF(btrim(coalesce(aa.phone, '')), ''),
      aa.gender,
      aa.height,
      aa.weight,
      COALESCE(aa.categories, '{}'::text[]),
      NULLIF(btrim(coalesce(aa.instagram_account, '')), ''),
      NULL,
      COALESCE(aa.raw_payload, '{}'::jsonb) || jsonb_build_object(
        'legacyArtistApplyId', aa.id,
        'legacyArtistStatus', aa.status,
        'inviteToken', aa.invite_token,
        'applicationDate', aa.application_date,
        'age', aa.age,
        'whatsapp', aa.whatsapp,
        'displayName', aa.display_name,
        'birthDate', aa.birth_date
      ),
      COALESCE(aa.submitted_at, now()),
      CASE
        WHEN aa.status = 'rejected' THEN 'rejected'
        WHEN aa.status = 'confirmed' THEN 'added_to_db'
        ELSE 'pending_review'
      END,
      'artist_form',
      v_profile_id,
      COALESCE(aa.interviewed, false),
      aa.interview_rating,
      aa.interview_overall,
      aa.interview_notes,
      aa.interview_scheduled_at,
      COALESCE(aa.audition_media_urls, '{}'::text[]),
      aa.report_hours
    );
  END LOOP;

  -- Accepted people who have no application row still need a status on kol_apply.
  FOR ca IN
    SELECT *
    FROM public.confirmed_artist
    WHERE artist_apply_id IS NULL
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.kol_apply
      WHERE raw_payload ->> 'legacyConfirmedArtistId' = ca.id::text
    ) THEN
      CONTINUE;
    END IF;

    SELECT id INTO v_profile_id
    FROM public.kol_profile
    WHERE raw_payload ->> 'legacyConfirmedArtistId' = ca.id::text
    LIMIT 1;

    INSERT INTO public.kol_apply (
      name,
      name_en,
      phone,
      gender,
      height,
      weight,
      talent_categories,
      photo_url,
      raw_payload,
      applied_at,
      audit_status,
      source,
      kol_profile_id
    )
    VALUES (
      NULLIF(btrim(coalesce(ca.name_zh, ca.name_en, '')), ''),
      NULLIF(btrim(coalesce(ca.name_en, '')), ''),
      NULLIF(btrim(coalesce(ca.phone, '')), ''),
      ca.gender,
      ca.height,
      ca.weight,
      COALESCE(ca.categories, '{}'::text[]),
      CASE WHEN ca.photo_url ~* '^https?://' THEN ca.photo_url ELSE NULL END,
      COALESCE(ca.payload, '{}'::jsonb) || jsonb_build_object(
        'legacyConfirmedArtistId', ca.id,
        'inviteToken', ca.invite_token
      ),
      COALESCE(ca.confirmed_at, now()),
      'added_to_db',
      'artist_form',
      v_profile_id
    );
  END LOOP;

  FOR rj IN
    SELECT *
    FROM public.rejected_artist
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.kol_apply
      WHERE raw_payload ->> 'legacyRejectedArtistId' = rj.id::text
         OR (
           rj.phone IS NOT NULL
           AND btrim(rj.phone) <> ''
           AND phone = rj.phone
           AND source = 'artist_form'
           AND audit_status = 'rejected'
         )
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.kol_apply (
      name,
      name_en,
      phone,
      raw_payload,
      applied_at,
      audit_status,
      source,
      review_notes
    )
    VALUES (
      NULLIF(btrim(coalesce(rj.name_zh, rj.name_en, '')), ''),
      NULLIF(btrim(coalesce(rj.name_en, '')), ''),
      NULLIF(btrim(coalesce(rj.phone, '')), ''),
      COALESCE(rj.payload, '{}'::jsonb) || jsonb_build_object(
        'legacyRejectedArtistId', rj.id,
        'inviteToken', rj.invite_token
      ),
      COALESCE(rj.rejected_at, now()),
      'rejected',
      'artist_form',
      rj.reason
    );
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.submit_artist_apply(
  form_payload jsonb,
  photo_payload jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  apply_id uuid;
  photo_url text;
BEGIN
  IF form_payload IS NULL OR jsonb_typeof(form_payload) <> 'object' THEN
    RAISE EXCEPTION 'form_payload must be a JSON object';
  END IF;

  IF photo_payload IS NULL THEN
    photo_payload := '[]'::jsonb;
  END IF;

  IF jsonb_typeof(photo_payload) <> 'array' THEN
    RAISE EXCEPTION 'photo_payload must be a JSON array';
  END IF;

  SELECT COALESCE(NULLIF(photo ->> 'publicUrl', ''), NULLIF(photo ->> 'public_url', ''))
  INTO photo_url
  FROM jsonb_array_elements(photo_payload) AS p(photo)
  WHERE COALESCE(NULLIF(photo ->> 'fileRole', ''), NULLIF(photo ->> 'file_role', ''), '')
        NOT IN ('applicant_signature', 'guardian_signature')
    AND COALESCE(NULLIF(photo ->> 'publicUrl', ''), NULLIF(photo ->> 'public_url', '')) IS NOT NULL
  LIMIT 1;

  INSERT INTO public.kol_apply (
    name,
    name_en,
    email,
    phone,
    gender,
    height,
    weight,
    talent_categories,
    instagram_account,
    instagram_followers,
    photo_url,
    raw_payload,
    applied_at,
    audit_status,
    source,
    interviewed
  )
  VALUES (
    NULLIF(form_payload ->> 'nameZh', ''),
    NULLIF(form_payload ->> 'nameEn', ''),
    CASE
      WHEN position('@' IN COALESCE(form_payload ->> 'email', '')) > 0
        THEN NULLIF(form_payload ->> 'email', '')
      ELSE NULL
    END,
    NULLIF(form_payload ->> 'phone', ''),
    NULLIF(form_payload ->> 'gender', ''),
    NULLIF(form_payload ->> 'height', ''),
    NULLIF(form_payload ->> 'weight', ''),
    COALESCE(
      (
        SELECT array_agg(value)
        FROM jsonb_array_elements_text(COALESCE(form_payload -> 'categories', '[]'::jsonb)) AS t(value)
      ),
      '{}'::text[]
    ),
    NULLIF(form_payload ->> 'instagramAccount', ''),
    CASE
      WHEN COALESCE(form_payload ->> 'instagramFollowers', '') ~ '^[0-9]+$'
        THEN (form_payload ->> 'instagramFollowers')::integer
      ELSE NULL
    END,
    photo_url,
    form_payload,
    now(),
    'pending_review',
    'artist_form',
    false
  )
  RETURNING id INTO apply_id;

  RETURN apply_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_artist_apply(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_artist_apply(jsonb, jsonb) TO anon, authenticated, service_role;
