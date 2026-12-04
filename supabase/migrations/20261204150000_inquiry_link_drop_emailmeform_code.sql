-- Drop the EmailMeForm id fragment from imported inquiry link paths.
-- artdimensionsasia-nbm5h5-vtoe becomes artdimensionsasia-vtoe.

UPDATE public.inquiry_form_links
SET slug_prefix = regexp_replace(slug_prefix, '-[a-z0-9]{6}-$', '-')
WHERE slug_prefix ~ '-[a-z0-9]{6}-$';
