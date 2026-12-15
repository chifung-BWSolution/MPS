import type { ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { KolProfileFormState } from '@/components/talent/kolProfileForm';

function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-[12px] text-slate-600">{label}</Label>
      {children}
    </div>
  );
}

export function KolProfileFieldsForm({
  form,
  onChange,
}: {
  form: KolProfileFormState;
  onChange: <K extends keyof KolProfileFormState>(key: K, value: KolProfileFormState[K]) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label="姓名">
          <Input value={form.name} onChange={(e) => onChange('name', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="稱謂">
          <Input value={form.salutation} onChange={(e) => onChange('salutation', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="電郵">
          <Input value={form.email} onChange={(e) => onChange('email', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="電話">
          <Input value={form.phone} onChange={(e) => onChange('phone', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="年齡層">
          <Input value={form.age_group} onChange={(e) => onChange('age_group', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="出生月份">
          <Input value={form.birth_month} onChange={(e) => onChange('birth_month', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="居住地區">
          <Input value={form.residence_area} onChange={(e) => onChange('residence_area', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="工作地區">
          <Input value={form.work_area} onChange={(e) => onChange('work_area', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="Instagram">
          <Input
            value={form.instagram_account}
            onChange={(e) => onChange('instagram_account', e.target.value)}
            className="h-9"
            placeholder="@handle"
          />
        </FormField>
        <FormField label="IG 粉絲數">
          <Input
            value={form.instagram_followers}
            onChange={(e) => onChange('instagram_followers', e.target.value)}
            className="h-9"
          />
        </FormField>
        <FormField label="Facebook">
          <Input value={form.facebook_url} onChange={(e) => onChange('facebook_url', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="FB 讚好數">
          <Input value={form.facebook_likes} onChange={(e) => onChange('facebook_likes', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="Openrice 評級">
          <Input value={form.openrice_level} onChange={(e) => onChange('openrice_level', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="試食經驗">
          <Input
            value={form.tasting_experience}
            onChange={(e) => onChange('tasting_experience', e.target.value)}
            className="h-9"
          />
        </FormField>
        <FormField label="試食頻率">
          <Input
            value={form.tasting_frequency}
            onChange={(e) => onChange('tasting_frequency', e.target.value)}
            className="h-9"
          />
        </FormField>
        <FormField label="Model 經驗">
          <Input value={form.model_experience} onChange={(e) => onChange('model_experience', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="Wine Club">
          <Input value={form.wine_club} onChange={(e) => onChange('wine_club', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="相片 URL">
          <Input value={form.photo_url} onChange={(e) => onChange('photo_url', e.target.value)} className="h-9" />
        </FormField>
      </div>
      <FormField label="Blog 主題（逗號分隔）">
        <Input value={form.blog_themes} onChange={(e) => onChange('blog_themes', e.target.value)} className="h-9" />
      </FormField>
      <FormField label="專長 / 主題分類">
        <Input value={form.specialty} onChange={(e) => onChange('specialty', e.target.value)} className="h-9" />
      </FormField>
      <FormField label="發佈平台">
        <Input value={form.publish_platforms} onChange={(e) => onChange('publish_platforms', e.target.value)} className="h-9" />
      </FormField>
      <FormField label="影片Blog內容推廣">
        <Input value={form.video_blog_promo} onChange={(e) => onChange('video_blog_promo', e.target.value)} className="h-9" />
      </FormField>
      <FormField label="Facebook Live 主播意願">
        <Input
          value={form.facebook_live_interest}
          onChange={(e) => onChange('facebook_live_interest', e.target.value)}
          className="h-9"
        />
      </FormField>
      <FormField label="合作意向">
        <Textarea
          value={form.cooperation_intent}
          onChange={(e) => onChange('cooperation_intent', e.target.value)}
          rows={2}
          className="text-[13px]"
        />
      </FormField>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label="小紅書">
          <Input value={form.xiaohongshu_url} onChange={(e) => onChange('xiaohongshu_url', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="YouTube">
          <Input value={form.youtube_url} onChange={(e) => onChange('youtube_url', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="Openrice 連結">
          <Input value={form.openrice_url} onChange={(e) => onChange('openrice_url', e.target.value)} className="h-9" />
        </FormField>
        <FormField label="Blog">
          <Input value={form.blog_url} onChange={(e) => onChange('blog_url', e.target.value)} className="h-9" />
        </FormField>
      </div>
    </div>
  );
}
