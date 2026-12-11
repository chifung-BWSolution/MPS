import { normalizeInstagramAccount } from '@/lib/instagram';
import type { KolProfile } from '@/components/talent/KolListModule';

export type KolProfileFormState = {
  name: string;
  salutation: string;
  email: string;
  phone: string;
  age_group: string;
  birth_month: string;
  residence_area: string;
  work_area: string;
  specialty: string;
  blog_themes: string;
  instagram_account: string;
  instagram_followers: string;
  openrice_level: string;
  publish_platforms: string;
  tasting_frequency: string;
  tasting_experience: string;
  model_experience: string;
  wine_club: string;
  cooperation_intent: string;
  video_blog_promo: string;
  facebook_live_interest: string;
  photo_url: string;
  facebook_url: string;
  facebook_likes: string;
  xiaohongshu_url: string;
  youtube_url: string;
  openrice_url: string;
  blog_url: string;
};

export const emptyKolProfileForm = (): KolProfileFormState => ({
  name: '',
  salutation: '',
  email: '',
  phone: '',
  age_group: '',
  birth_month: '',
  residence_area: '',
  work_area: '',
  specialty: '',
  blog_themes: '',
  instagram_account: '',
  instagram_followers: '',
  openrice_level: '',
  publish_platforms: '',
  tasting_frequency: '',
  tasting_experience: '',
  model_experience: '',
  wine_club: '',
  cooperation_intent: '',
  video_blog_promo: '',
  facebook_live_interest: '',
  photo_url: '',
  facebook_url: '',
  facebook_likes: '',
  xiaohongshu_url: '',
  youtube_url: '',
  openrice_url: '',
  blog_url: '',
});

export function kolProfileToForm(row: KolProfile): KolProfileFormState {
  return {
    name: row.name || '',
    salutation: row.salutation || '',
    email: row.email || '',
    phone: row.phone || '',
    age_group: row.age_group || '',
    birth_month: row.birth_month || '',
    residence_area: row.residence_area || '',
    work_area: row.work_area || '',
    specialty: row.specialty || '',
    blog_themes: (row.blog_themes || []).join(', '),
    instagram_account: row.instagram_account || '',
    instagram_followers: row.instagram_followers != null ? String(row.instagram_followers) : '',
    openrice_level: row.openrice_level || '',
    publish_platforms: row.publish_platforms || '',
    tasting_frequency: row.tasting_frequency || '',
    tasting_experience: row.tasting_experience || '',
    model_experience: row.model_experience || '',
    wine_club: row.wine_club || '',
    cooperation_intent: row.cooperation_intent || '',
    video_blog_promo: row.video_blog_promo || '',
    facebook_live_interest: row.facebook_live_interest || '',
    photo_url: row.photo_url || '',
    facebook_url: row.facebook_url || '',
    facebook_likes: row.facebook_likes != null ? String(row.facebook_likes) : '',
    xiaohongshu_url: row.xiaohongshu_url || '',
    youtube_url: row.youtube_url || '',
    openrice_url: row.openrice_url || '',
    blog_url: row.blog_url || '',
  };
}

export function kolProfileFormToPayload(form: KolProfileFormState): Partial<KolProfile> {
  const themes = form.blog_themes
    .split(/[,，、]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const followers = form.instagram_followers.trim()
    ? parseInt(form.instagram_followers.replace(/,/g, ''), 10)
    : null;
  const fbLikes = form.facebook_likes.trim()
    ? parseInt(form.facebook_likes.replace(/,/g, ''), 10)
    : null;
  return {
    name: form.name.trim() || null,
    salutation: form.salutation.trim() || null,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    age_group: form.age_group.trim() || null,
    birth_month: form.birth_month.trim() || null,
    residence_area: form.residence_area.trim() || null,
    work_area: form.work_area.trim() || null,
    specialty: form.specialty.trim() || null,
    blog_themes: themes,
    instagram_account: normalizeInstagramAccount(form.instagram_account.trim()) || null,
    instagram_followers: Number.isFinite(followers as number) ? followers : null,
    openrice_level: form.openrice_level.trim() || null,
    publish_platforms: form.publish_platforms.trim() || null,
    tasting_frequency: form.tasting_frequency.trim() || null,
    tasting_experience: form.tasting_experience.trim() || null,
    model_experience: form.model_experience.trim() || null,
    wine_club: form.wine_club.trim() || null,
    cooperation_intent: form.cooperation_intent.trim() || null,
    video_blog_promo: form.video_blog_promo.trim() || null,
    facebook_live_interest: form.facebook_live_interest.trim() || null,
    photo_url: form.photo_url.trim() || null,
    facebook_url: form.facebook_url.trim() || null,
    facebook_likes: Number.isFinite(fbLikes as number) ? fbLikes : null,
    xiaohongshu_url: form.xiaohongshu_url.trim() || null,
    youtube_url: form.youtube_url.trim() || null,
    openrice_url: form.openrice_url.trim() || null,
    blog_url: form.blog_url.trim() || null,
    updated_at: new Date().toISOString(),
  };
}
