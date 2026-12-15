-- brandingworks.finance@gmail.com is Carmen Larm's work mailbox.
-- Google sign-in was rejected because public.users had no allowlist row.

INSERT INTO public.users (staff_id, email, role_tag)
SELECT s.id, 'brandingworks.finance@gmail.com', 'accountant'
FROM public.staffs s
WHERE lower(btrim(coalesce(s.work_email, ''))) = 'brandingworks.finance@gmail.com'
  AND lower(coalesce(s.status, '')) = 'active'
  AND NOT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.staff_id = s.id
       OR lower(btrim(coalesce(u.email, ''))) = 'brandingworks.finance@gmail.com'
  );

-- Link the Google Auth user when it already exists and is not claimed.
UPDATE public.users AS u
SET
  auth_user_id = matched.auth_id,
  updated_at = now()
FROM (
  SELECT au.id AS auth_id
  FROM auth.users au
  WHERE lower(btrim(coalesce(au.email, ''))) = 'brandingworks.finance@gmail.com'
  UNION
  SELECT i.user_id
  FROM auth.identities i
  WHERE lower(btrim(coalesce(i.email, ''))) = 'brandingworks.finance@gmail.com'
     OR lower(btrim(coalesce(i.identity_data ->> 'email', ''))) = 'brandingworks.finance@gmail.com'
  LIMIT 1
) AS matched
WHERE lower(btrim(coalesce(u.email, ''))) = 'brandingworks.finance@gmail.com'
  AND u.auth_user_id IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.users other
    WHERE other.auth_user_id = matched.auth_id
  );
