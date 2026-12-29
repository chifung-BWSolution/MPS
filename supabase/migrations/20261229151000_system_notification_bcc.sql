-- Every documented system email BCCs brandingworks.online@gmail.com.

UPDATE public.system_notification_settings
SET
  bcc = (
    SELECT ARRAY(
      SELECT DISTINCT lower(btrim(addr))
      FROM unnest(coalesce(bcc, '{}') || ARRAY['brandingworks.online@gmail.com']) AS addr
      WHERE btrim(addr) <> ''
    )
  ),
  updated_at = now()
WHERE NOT ('brandingworks.online@gmail.com' = ANY (coalesce(bcc, '{}')));
