-- A shared login email stayed attached to whichever allowlist row linked
-- first. resolve_users_for_auth() returned that auth_user_id row immediately,
-- so a later active staff with the same email never became the signed-in
-- person. chifung.plan@gmail.com is Cynthia Gan's work email, but the Auth
-- user was still linked to inactive Elena Leung.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'email'
      AND is_nullable = 'NO'
  ) THEN
    RAISE EXCEPTION 'public.users.email is NOT NULL';
  END IF;
END $$;

WITH owners AS (
  SELECT
    u.id,
    lower(btrim(u.email)) AS login_email,
    u.auth_user_id,
    lower(coalesce(s.status, '')) = 'active' AS staff_active,
    lower(btrim(coalesce(s.work_email, ''))) = lower(btrim(u.email))
      OR lower(btrim(coalesce(s.private_email, ''))) = lower(btrim(u.email)) AS owns_mailbox
  FROM public.users u
  LEFT JOIN public.staffs s ON s.id = u.staff_id
  WHERE u.email IS NOT NULL
    AND btrim(u.email) <> ''
),
keeper AS (
  SELECT DISTINCT ON (login_email)
    id,
    login_email
  FROM owners
  ORDER BY
    login_email,
    (
      CASE WHEN staff_active THEN 100 ELSE 0 END
      + CASE WHEN owns_mailbox THEN 80 ELSE 0 END
      + CASE WHEN auth_user_id IS NOT NULL THEN 40 ELSE 0 END
    ) DESC,
    id
)
UPDATE public.users AS loser
SET
  auth_user_id = NULL,
  email = CASE WHEN o.owns_mailbox THEN loser.email ELSE NULL END,
  updated_at = now()
FROM owners o
JOIN keeper k ON k.login_email = o.login_email AND k.id <> o.id
WHERE loser.id = o.id
  AND o.staff_active = false
  AND (
    o.auth_user_id IS NOT NULL
    OR o.owns_mailbox = false
  )
  AND EXISTS (
    SELECT 1
    FROM owners active_owner
    WHERE active_owner.login_email = o.login_email
      AND active_owner.id <> o.id
      AND active_owner.staff_active
      AND active_owner.owns_mailbox
  );

UPDATE public.users AS winner
SET
  auth_user_id = au.id,
  updated_at = now()
FROM auth.users au, public.staffs s
WHERE s.id = winner.staff_id
  AND winner.auth_user_id IS NULL
  AND winner.email IS NOT NULL
  AND btrim(winner.email) <> ''
  AND lower(btrim(winner.email)) = lower(btrim(au.email))
  AND lower(coalesce(s.status, '')) = 'active'
  AND (
    lower(btrim(coalesce(s.work_email, ''))) = lower(btrim(winner.email))
    OR lower(btrim(coalesce(s.private_email, ''))) = lower(btrim(winner.email))
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.users other
    WHERE other.auth_user_id = au.id
  );

CREATE OR REPLACE FUNCTION public.resolve_users_for_auth()
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  auth_email text;
  rec public.users%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT lower(btrim(u.email)) INTO auth_email
  FROM auth.users u
  WHERE u.id = uid;

  IF auth_email IS NULL OR auth_email = '' THEN
    SELECT lower(btrim(i.email)) INTO auth_email
    FROM auth.identities i
    WHERE i.user_id = uid
      AND i.email IS NOT NULL
      AND btrim(i.email) <> ''
    LIMIT 1;
  END IF;

  IF auth_email IS NULL OR auth_email = '' THEN
    SELECT * INTO rec
    FROM public.users
    WHERE auth_user_id = uid
    LIMIT 1;
    RETURN rec;
  END IF;

  -- Prefer the active staff who owns this mailbox over an older inactive
  -- row that linked the Auth user first.
  SELECT u.* INTO rec
  FROM public.users u
  LEFT JOIN public.staffs s ON s.id = u.staff_id
  WHERE u.auth_user_id = uid
     OR lower(btrim(coalesce(u.email, ''))) = auth_email
  ORDER BY
    (
      CASE WHEN lower(btrim(coalesce(u.email, ''))) = auth_email THEN 30 ELSE 0 END
      + CASE WHEN lower(coalesce(s.status, '')) = 'active' THEN 100 ELSE 0 END
      + CASE
          WHEN lower(btrim(coalesce(s.work_email, ''))) = auth_email
            OR lower(btrim(coalesce(s.private_email, ''))) = auth_email
          THEN 80 ELSE 0
        END
      + CASE WHEN u.auth_user_id = uid THEN 40 ELSE 0 END
      + CASE WHEN u.auth_user_id IS NULL THEN 10 ELSE 0 END
    ) DESC,
    u.id
  LIMIT 1;

  IF rec.id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.users
  SET auth_user_id = NULL,
      updated_at = now()
  WHERE auth_user_id = uid
    AND id <> rec.id;

  IF rec.auth_user_id IS NULL THEN
    UPDATE public.users
    SET auth_user_id = uid,
        updated_at = now()
    WHERE id = rec.id
      AND auth_user_id IS NULL;

    SELECT * INTO rec
    FROM public.users
    WHERE id = rec.id
    LIMIT 1;
  END IF;

  RETURN rec;
END;
$$;

COMMENT ON FUNCTION public.resolve_users_for_auth() IS
  'Return public.users for auth.uid(). Prefers the active staff who owns the login email, and moves auth_user_id off a stale inactive row.';

REVOKE ALL ON FUNCTION public.resolve_users_for_auth() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_users_for_auth() TO authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.users
    WHERE email IS NOT NULL
      AND btrim(email) <> ''
    GROUP BY lower(btrim(email))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate public.users login emails remain';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_login_email_lower_idx
  ON public.users (lower(btrim(email)))
  WHERE email IS NOT NULL AND btrim(email) <> '';
