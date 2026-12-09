-- Old artist tables are unused after the profile merge.
-- Counts were checked first: every confirmed artist has a kol_profile,
-- every artist_apply row has a kol_apply row, and portraits are https URLs.

DROP TABLE IF EXISTS public.artist_apply_photo;
DROP TABLE IF EXISTS public.confirmed_artist;
DROP TABLE IF EXISTS public.rejected_artist;
DROP TABLE IF EXISTS public.artist_apply;
