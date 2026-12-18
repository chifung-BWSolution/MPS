import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Camera, Loader2, Plus, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { appConfirm, appPrompt } from '@/lib/appDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { isAbortError } from '@/lib/queryCache';
import { useWindowHash } from '@/hooks/useWindowHash';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { useAuth } from '@/context/AuthContext';
import {
  formatInstagramDisplay,
  instagramProfileUrl,
} from '@/lib/instagram';
import {
  kolProfileBackTarget,
  readKolProfileFrom,
  readKolProfileId,
} from '@/lib/kolProfileNavigation';
import {
  mergeKolInterviewRecords,
  type KolApplyInterviewRow,
  type KolInterviewRatingRow,
  type KolInterviewRecord,
} from '@/components/talent/kolInterviewRecords';
import { KolProfileFieldsForm } from '@/components/talent/KolProfileFieldsForm';
import {
  emptyKolProfileForm,
  kolProfileFormToPayload,
  kolProfileToForm,
  type KolProfileFormState,
} from '@/components/talent/kolProfileForm';
import { KolDetailExtras, KolCooperationHistory } from '@/components/talent/KolDetailExtras';
import { KolCooperationForm } from '@/components/talent/KolCooperationForm';
import { formatSupabaseError } from '@/components/talent/kolCooperation';
import { starUpgradeWarning } from '@/components/talent/kolRating';
import {
  availableWorkflowActions,
  buildLifecyclePatch,
  CATEGORY_LABELS,
  categoryBadgeLabel,
  LIFECYCLE_LABELS,
  NEW_BEAUTY_SOURCE_LABEL,
  WORKFLOW_ACTION_LABELS,
  type KolPrimaryCategory,
  type KolLifecycleStatus,
} from '@/components/talent/kolWorkflow';
import type { KolProfile } from '@/components/talent/KolListModule';

const TALENT_CATEGORY_LABELS: Record<string, string> = {
  photo_model: '平面拍攝模特兒',
  event_model: '活動模特兒',
  host: '主持人（上台型）',
  vo: 'VO（聲音演出）',
  self_media: '自媒體 / 直播藝人',
};

const STAGE_LABELS: Record<string, string> = {
  stage1: 'Stage1：邀請',
  stage2: 'Stage2：待面試',
  stage3: 'Stage3：待合作',
  stage4: 'Stage4：有合作',
  stage5: 'Stage5：停止合作',
  not_yet: 'Stage1：邀請',
};

const MEETING_STATUS_LABELS: Record<string, string> = {
  pending: '待約',
  scheduled: '已約',
  completed: '已完成',
  cancelled: '取消',
};

const APPLY_INTERVIEW_COLUMNS =
  'id, interviewed, interview_scheduled_at, interview_overall, interview_rating, interview_notes, audition_media_urls, applied_at, source';

function genderLabel(row: KolProfile): string {
  const raw = (row.gender || '').trim();
  if (/^(f|female|女)$/i.test(raw)) return '女';
  if (/^(m|male|男)$/i.test(raw)) return '男';
  if (raw) return raw;
  const salutation = (row.salutation || '').trim();
  if (!salutation) return '—';
  if (/小姐|女士|Ms|Miss|Mrs/i.test(salutation)) return '女';
  if (/先生|Mr/i.test(salutation)) return '男';
  return salutation;
}

function formatCount(n: number | null | undefined): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US');
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('zh-HK', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('zh-HK');
}

function entryDate(row: KolProfile): string {
  return formatDate(row.source_created_at || row.created_at);
}

function facebookHref(url: string | null | undefined): string | null {
  const s = (url || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

function categoryLabel(row: KolProfile): string {
  const key = (row.primary_category || 'other') as KolPrimaryCategory;
  return CATEGORY_LABELS[key] || row.primary_category || '—';
}

function lifecycleLabel(row: KolProfile): string {
  const key = (row.lifecycle_status || 'unprocessed') as KolLifecycleStatus;
  return LIFECYCLE_LABELS[key] || row.lifecycle_status || '—';
}

function meetingDraftFrom(row: KolProfile, ownerFallback: string) {
  return {
    meeting_at: row.meeting_at ? row.meeting_at.slice(0, 16) : '',
    meeting_location: row.meeting_location || '',
    meeting_notes: row.meeting_notes || '',
    meeting_status: row.meeting_status || 'pending',
    meeting_owner: row.meeting_owner || ownerFallback,
  };
}

function SectionCard({ title, children }: { title: string; children: ReactNode }) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  return (
    <section className={isModern ? 'm-card p-4' : 'rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-4'}>
      <h2 className={isModern ? 'm-section-title mb-3' : 'text-[12px] font-semibold uppercase tracking-wide text-slate-400 mb-2'}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2 text-[13px] py-1.5 border-b border-slate-50 last:border-0">
      <dt className="text-slate-400">{label}</dt>
      <dd className="text-slate-800 break-words min-w-0">{value || '—'}</dd>
    </div>
  );
}

function LinkValue({ href, children }: { href: string | null | undefined; children: ReactNode }) {
  if (!href) return <span className="text-slate-400">—</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-teal-600 hover:underline break-all">
      {children}
    </a>
  );
}

function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-[12px] text-slate-600">{label}</Label>
      {children}
    </div>
  );
}

function InterviewList({ records }: { records: KolInterviewRecord[] }) {
  if (records.length === 0) {
    return <p className="text-[13px] text-slate-400 py-2">尚無面試記錄</p>;
  }
  return (
    <ul className="space-y-2.5">
      {records.map((record) => (
        <li key={record.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-[13px]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="font-medium text-slate-800">{record.originLabel}</p>
            <span className="text-[11px] text-slate-400 shrink-0">{formatDateTime(record.at)}</span>
          </div>
          <p className="mt-1 inline-flex items-center gap-1 text-amber-700">
            <Star size={12} className="fill-amber-400 text-amber-400" />
            {record.overall != null ? `${Number(record.overall).toFixed(1)} / ${record.overallScale}` : '未評分'}
            {record.ratedBy ? <span className="text-slate-400"> · {record.ratedBy}</span> : null}
          </p>
          {record.scores.length > 0 && (
            <dl className="mt-2 grid grid-cols-1 gap-1">
              {record.scores.map((score) => (
                <div key={score.label} className="flex items-center justify-between gap-2 text-[12px]">
                  <dt className="text-slate-500">{score.label}</dt>
                  <dd className="font-medium text-teal-700">
                    {score.value}/{score.scale}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {record.notes && (
            <p className="mt-2 text-slate-600 leading-relaxed whitespace-pre-wrap">{record.notes}</p>
          )}
          {record.mediaUrls.length > 0 && (
            <ul className="mt-2 space-y-1">
              {record.mediaUrls.map((url) => (
                <li key={url}>
                  <LinkValue href={url}>{url}</LinkValue>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export function KolProfilePage() {
  const hash = useWindowHash();
  const profileId = readKolProfileId(hash);
  const back = kolProfileBackTarget(readKolProfileFrom(hash));
  const { navigateTo, layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { systemUser, user } = useAuth();
  const actorName = systemUser?.display_name || user?.email || '同事';
  const actorNameRef = useRef(actorName);
  actorNameRef.current = actorName;

  const [profile, setProfile] = useState<KolProfile | null>(null);
  const [interviews, setInterviews] = useState<KolInterviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<KolProfileFormState>(emptyKolProfileForm());
  const [saving, setSaving] = useState(false);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [meetingDraft, setMeetingDraft] = useState(meetingDraftFrom({} as KolProfile, actorName));
  const [showCoopModal, setShowCoopModal] = useState(false);
  const [coopRefreshKey, setCoopRefreshKey] = useState(0);

  const load = useCallback(async (attempt = 0) => {
    if (!profileId) {
      setProfile(null);
      setInterviews([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [profileRes, applyRes, ratingRes] = await Promise.all([
        supabase.from('kol_profile').select('*').eq('id', profileId).maybeSingle(),
        supabase
          .from('kol_apply')
          .select(APPLY_INTERVIEW_COLUMNS)
          .eq('kol_profile_id', profileId)
          .order('applied_at', { ascending: false }),
        supabase
          .from('kol_rating')
          .select('*')
          .eq('kol_profile_id', profileId)
          .eq('rating_kind', 'interview')
          .order('created_at', { ascending: false }),
      ]);
      if (profileRes.error) throw profileRes.error;
      if (applyRes.error) throw applyRes.error;
      if (ratingRes.error) throw ratingRes.error;
      const next = (profileRes.data as KolProfile | null) ?? null;
      setProfile(next);
      setInterviews(
        mergeKolInterviewRecords(
          (applyRes.data || []) as KolApplyInterviewRow[],
          (ratingRes.data || []) as KolInterviewRatingRow[],
        ),
      );
      if (next) {
        setForm(kolProfileToForm(next));
        setMeetingDraft(meetingDraftFrom(next, actorNameRef.current));
      }
    } catch (e: unknown) {
      // Hash navigation can abort the first GET. Retry once on the generation
      // that is current after that navigation, instead of showing the abort.
      if (isAbortError(e) && attempt < 1) {
        return await load(attempt + 1);
      }
      setProfile(null);
      setInterviews([]);
      setError(formatSupabaseError(e, '載入 KOL 檔案失敗'));
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    setEditing(false);
    setShowCoopModal(false);
    void load();
  }, [load]);

  const setFormField = <K extends keyof KolProfileFormState>(key: K, value: KolProfileFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const refreshProfile = async () => {
    if (!profile) return;
    const { data, error: err } = await supabase.from('kol_profile').select('*').eq('id', profile.id).single();
    if (err) throw err;
    const next = data as KolProfile;
    setProfile(next);
    setMeetingDraft(meetingDraftFrom(next, actorName));
  };

  const handleSave = async () => {
    if (!profile) return;
    const payload = kolProfileFormToPayload(form);
    if (!payload.name && !payload.phone) {
      toast.error('請至少填寫姓名或電話');
      return;
    }
    setSaving(true);
    try {
      const { data, error: err } = await supabase
        .from('kol_profile')
        .update(payload)
        .eq('id', profile.id)
        .select('*')
        .single();
      if (err) throw err;
      const next = data as KolProfile;
      setProfile(next);
      setForm(kolProfileToForm(next));
      setEditing(false);
      toast.success('已儲存');
    } catch (e: unknown) {
      toast.error(formatSupabaseError(e, '儲存失敗'));
    } finally {
      setSaving(false);
    }
  };

  const handleWorkflowAction = async (action: ReturnType<typeof availableWorkflowActions>[number]['kind']) => {
    if (!profile) return;
    let extras: { fee_standard?: string; recognized_by?: string } | undefined;
    if (action === 'star') {
      const warn = starUpgradeWarning(profile.rating_avg);
      if (warn && !(await appConfirm(warn))) return;
      const fee = await appPrompt('請輸入星級藝人收費標準（可留空稍後補）', profile.fee_standard || '');
      if (fee === null) return;
      extras = { fee_standard: fee.trim() || undefined, recognized_by: actorName };
    }
    setWorkflowBusy(true);
    try {
      const patch = {
        ...buildLifecyclePatch(action, extras),
        updated_at: new Date().toISOString(),
      };
      const { data, error: err } = await supabase
        .from('kol_profile')
        .update(patch)
        .eq('id', profile.id)
        .select('*')
        .single();
      if (err) throw err;
      const next = data as KolProfile;
      setProfile(next);
      setMeetingDraft(meetingDraftFrom(next, actorName));
      toast.success(WORKFLOW_ACTION_LABELS[action]);
    } catch (e: unknown) {
      toast.error(formatSupabaseError(e, '更新狀態失敗'));
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleSaveMeeting = async () => {
    if (!profile) return;
    setWorkflowBusy(true);
    try {
      const patch = {
        meeting_at: meetingDraft.meeting_at ? new Date(meetingDraft.meeting_at).toISOString() : null,
        meeting_location: meetingDraft.meeting_location.trim() || null,
        meeting_notes: meetingDraft.meeting_notes.trim() || null,
        meeting_status: meetingDraft.meeting_status || null,
        meeting_owner: meetingDraft.meeting_owner.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const { data, error: err } = await supabase
        .from('kol_profile')
        .update(patch)
        .eq('id', profile.id)
        .select('*')
        .single();
      if (err) throw err;
      const next = data as KolProfile;
      setProfile(next);
      setMeetingDraft(meetingDraftFrom(next, actorName));
      toast.success('已儲存約見資料');
    } catch (e: unknown) {
      toast.error(formatSupabaseError(e, '儲存約見資料失敗'));
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleSaveTags = async (tags: string[]) => {
    if (!profile) return;
    const { data, error: err } = await supabase
      .from('kol_profile')
      .update({ tags, updated_at: new Date().toISOString() })
      .eq('id', profile.id)
      .select('*')
      .single();
    if (err) throw err;
    setProfile(data as KolProfile);
  };

  const goBack = () => {
    navigateTo(back.module, back.subModule);
  };

  const ig = profile ? formatInstagramDisplay(profile.instagram_account) : null;
  const igLink = profile ? instagramProfileUrl(profile.instagram_account) : null;
  const hasMeeting =
    profile != null &&
    (profile.lifecycle_status === 'meeting' ||
      Boolean(profile.meeting_at || profile.meeting_location || profile.meeting_notes || profile.meeting_owner));

  const heroActions = profile && !loading ? (
    editing ? (
      <>
        <button
          type="button"
          className="m-btn m-btn-ghost disabled:cursor-not-allowed disabled:opacity-50"
          disabled={saving}
          onClick={() => {
            setEditing(false);
            setForm(kolProfileToForm(profile));
          }}
        >
          取消
        </button>
        <button type="button" className="m-btn m-btn-primary disabled:cursor-not-allowed disabled:opacity-50" disabled={saving} onClick={() => void handleSave()}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          儲存
        </button>
      </>
    ) : (
      <>
        <button type="button" className="m-btn m-btn-ghost" onClick={() => setEditing(true)}>
          編輯
        </button>
        <button type="button" className="m-btn m-btn-primary" onClick={() => setShowCoopModal(true)}>
          <Plus />
          添加合作記錄
        </button>
      </>
    )
  ) : null;

  return (
    <div className={isModern ? 'space-y-4' : 'space-y-0'}>
      {isModern ? (
        <>
          <button
            type="button"
            onClick={goBack}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-teal-700 hover:underline"
          >
            <ArrowLeft size={14} />
            {back.label}
          </button>
          <PageHero
            kicker="藝人管理"
            title={loading ? '載入中…' : profile?.name || '（未填姓名）'}
            description={
              profile && !loading
                ? `${categoryLabel(profile)} · ${lifecycleLabel(profile)} · 收錄 ${entryDate(profile)}`
                : undefined
            }
            actions={heroActions}
            stats={
              profile && !loading
                ? [
                    { label: 'IG 粉絲', value: formatCount(profile.instagram_followers) },
                    { label: 'FB 讚好', value: formatCount(profile.facebook_likes) },
                    {
                      label: '評分',
                      value: profile.rating_avg != null ? Number(profile.rating_avg).toFixed(1) : '—',
                      unit: profile.rating_avg != null ? '/ 5' : undefined,
                    },
                    { label: '面試', value: interviews.length, unit: '次' },
                  ]
                : undefined
            }
          />
        </>
      ) : (
      <div className="sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-teal-700 mb-2"
        >
          <ArrowLeft size={14} />
          {back.label}
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-slate-400">KOL 檔案</p>
            <h1 className="text-[28px] font-bold tracking-tight truncate">
              {loading ? '載入中…' : profile?.name || '（未填姓名）'}
            </h1>
            {profile && !loading && (
              <p className="text-[13px] text-slate-500 mt-1">
                {categoryLabel(profile)} · {lifecycleLabel(profile)} · 收錄 {entryDate(profile)}
              </p>
            )}
          </div>
          {profile && !loading && (
            <div className="flex flex-wrap items-center gap-2">
              {editing ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => {
                      setEditing(false);
                      setForm(kolProfileToForm(profile));
                    }}
                  >
                    取消
                  </Button>
                  <Button type="button" disabled={saving} onClick={() => void handleSave()}>
                    {saving && <Loader2 size={14} className="animate-spin" />}
                    儲存
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 bg-emerald-600 hover:bg-emerald-700"
                    onClick={() => setShowCoopModal(true)}
                  >
                    <Plus size={14} />
                    添加合作記錄
                  </Button>
                  <Button type="button" size="sm" className="h-9" onClick={() => setEditing(true)}>
                    編輯
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {!profileId ? (
        <div className={isModern ? 'm-empty' : 'rounded-xl border border-slate-200 bg-white p-8 text-center'}>
          <p className="text-[15px] font-medium text-slate-800">找不到這位 KOL</p>
          <p className="text-[13px] text-slate-500 mt-1">連結缺少有效的 id。</p>
          <Button type="button" className="mt-4" variant="outline" onClick={goBack}>
            {back.label}
          </Button>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
          <Loader2 className="animate-spin" size={18} />
          載入中…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[13px] p-4">
          載入失敗：{error}
        </div>
      ) : !profile ? (
        <div className={isModern ? 'm-empty' : 'rounded-xl border border-slate-200 bg-white p-8 text-center'}>
          <p className="text-[15px] font-medium text-slate-800">找不到這位 KOL</p>
          <p className="text-[13px] text-slate-500 mt-1">這筆資料可能已刪除。</p>
          <Button type="button" className="mt-4" variant="outline" onClick={goBack}>
            {back.label}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-4 pb-8">
          <div className="space-y-4 min-w-0">
            {editing ? (
              <SectionCard title="編輯資料">
                <KolProfileFieldsForm form={form} onChange={setFormField} />
              </SectionCard>
            ) : (
              <>
                <section className={isModern ? 'm-card p-4' : 'rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-4'}>
                  <div className="flex gap-4">
                    <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                      {profile.photo_url ? (
                        <img src={profile.photo_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400">
                          <Camera size={20} />
                          <span className="text-[10px]">未有相片</span>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-[18px] font-semibold">{profile.name || '（未填姓名）'}</p>
                      {profile.name_en && <p className="text-[13px] text-slate-500">{profile.name_en}</p>}
                      <p className="text-[13px] text-slate-600">
                        {genderLabel(profile)} · {profile.age_group || '—'}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <span className="inline-flex rounded-md bg-[#f4a261] px-2 py-0.5 text-[11px] text-white">
                          {categoryBadgeLabel(profile.primary_category)}
                        </span>
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                          {lifecycleLabel(profile)}
                        </span>
                        {profile.source_system === 'beauty18' && (
                          <span className="inline-flex rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
                            {NEW_BEAUTY_SOURCE_LABEL}
                          </span>
                        )}
                      </div>
                    </div>
                    {profile.work_photo_url && profile.work_photo_url !== profile.photo_url && (
                      <div className="ml-auto hidden sm:block">
                        <p className="text-[11px] text-slate-400 mb-1">工作照</p>
                        <img
                          src={profile.work_photo_url}
                          alt=""
                          className="h-20 w-20 rounded-md object-cover bg-slate-100"
                        />
                      </div>
                    )}
                  </div>
                </section>

                <SectionCard title="基礎信息">
                  <dl>
                    <DetailRow label="姓名" value={profile.name} />
                    <DetailRow label="英文名" value={profile.name_en} />
                    <DetailRow label="性別" value={genderLabel(profile)} />
                    <DetailRow label="稱謂" value={profile.salutation} />
                    <DetailRow label="年齡層" value={profile.age_group} />
                    <DetailRow label="出生月份" value={profile.birth_month} />
                    <DetailRow label="電話" value={profile.phone} />
                    <DetailRow label="電郵" value={profile.email} />
                    <DetailRow label="身高" value={profile.height} />
                    <DetailRow label="體重" value={profile.weight} />
                    <DetailRow label="居住地區" value={profile.residence_area} />
                    <DetailRow label="工作地區" value={profile.work_area} />
                  </dl>
                </SectionCard>

                <SectionCard title="社媒信息">
                  <dl>
                    <DetailRow
                      label="Instagram"
                      value={
                        ig ? (
                          <span>
                            {igLink ? <LinkValue href={igLink}>{ig}</LinkValue> : ig}
                            <span className="text-slate-500"> · 粉絲 {formatCount(profile.instagram_followers)}</span>
                          </span>
                        ) : (
                          '—'
                        )
                      }
                    />
                    <DetailRow label="試食經驗" value={profile.tasting_experience} />
                    <DetailRow label="試食頻率" value={profile.tasting_frequency} />
                    <DetailRow
                      label="Openrice"
                      value={
                        <span>
                          {profile.openrice_level || '—'}
                          {profile.openrice_url && (
                            <>
                              {' · '}
                              <LinkValue href={profile.openrice_url}>連結</LinkValue>
                            </>
                          )}
                        </span>
                      }
                    />
                    <DetailRow
                      label="Facebook"
                      value={
                        profile.facebook_url ? (
                          <span>
                            <LinkValue href={facebookHref(profile.facebook_url)}>{profile.facebook_url}</LinkValue>
                            <span className="text-slate-500"> · 讚好 {formatCount(profile.facebook_likes)}</span>
                          </span>
                        ) : (
                          `讚好 ${formatCount(profile.facebook_likes)}`
                        )
                      }
                    />
                    <DetailRow
                      label="小紅書"
                      value={
                        profile.xiaohongshu_url ? (
                          <span>
                            <LinkValue href={profile.xiaohongshu_url}>{profile.xiaohongshu_url}</LinkValue>
                            <span className="text-slate-500">
                              {' '}
                              · 粉絲 {formatCount(profile.xiaohongshu_followers)}
                            </span>
                          </span>
                        ) : (
                          '—'
                        )
                      }
                    />
                    <DetailRow
                      label="YouTube"
                      value={
                        profile.youtube_url ? (
                          <span>
                            <LinkValue href={profile.youtube_url}>{profile.youtube_url}</LinkValue>
                            <span className="text-slate-500">
                              {' '}
                              · 訂閱 {formatCount(profile.youtube_subscribers)}
                            </span>
                          </span>
                        ) : (
                          '—'
                        )
                      }
                    />
                    <DetailRow label="Blog" value={<LinkValue href={profile.blog_url}>{profile.blog_url}</LinkValue>} />
                    <DetailRow label="Blog 訂閱" value={formatCount(profile.blog_subscribers)} />
                    <DetailRow label="其他頻道" value={profile.other_channels} />
                    <DetailRow label="其他粉絲" value={formatCount(profile.other_followers)} />
                    <DetailRow label="發佈平台" value={profile.publish_platforms} />
                    <DetailRow label="收錄日期" value={entryDate(profile)} />
                  </dl>
                </SectionCard>

                <SectionCard title="工作流">
                  <dl>
                    <DetailRow label="分類" value={categoryLabel(profile)} />
                    <DetailRow label="狀態" value={lifecycleLabel(profile)} />
                    <DetailRow label="來源" value={profile.source_system === 'beauty18' ? NEW_BEAUTY_SOURCE_LABEL : profile.source_system} />
                    {profile.cooperation_stage && (
                      <DetailRow
                        label="合作階段"
                        value={STAGE_LABELS[profile.cooperation_stage] || profile.cooperation_stage}
                      />
                    )}
                    {(profile.talent_categories || []).length > 0 && (
                      <DetailRow
                        label="藝人分類"
                        value={(profile.talent_categories || [])
                          .map((id) => TALENT_CATEGORY_LABELS[id] || id)
                          .join('、')}
                      />
                    )}
                    {profile.rating_avg != null && (
                      <DetailRow
                        label="評分平均"
                        value={`${Number(profile.rating_avg).toFixed(1)} / 5（${profile.rating_count ?? 0} 次）`}
                      />
                    )}
                    {profile.shortlist_at && (
                      <DetailRow label="加入候選" value={formatDateTime(profile.shortlist_at)} />
                    )}
                    {profile.cooperated_at && (
                      <DetailRow label="合作時間" value={formatDateTime(profile.cooperated_at)} />
                    )}
                    {profile.lifecycle_status === 'star' && (
                      <>
                        <DetailRow label="收費標準" value={profile.fee_standard} />
                        <DetailRow label="認可時間" value={formatDateTime(profile.recognized_at)} />
                        <DetailRow label="認可人" value={profile.recognized_by} />
                      </>
                    )}
                  </dl>
                  {!editing && (
                    <div className="flex flex-wrap gap-2 mt-3">
                      {availableWorkflowActions(profile).map((action) => (
                        <Button
                          key={action.kind}
                          type="button"
                          size="sm"
                          variant={action.kind === 'star' ? 'default' : 'outline'}
                          className={action.kind === 'star' ? 'bg-amber-600 hover:bg-amber-700' : ''}
                          disabled={workflowBusy}
                          onClick={() => void handleWorkflowAction(action.kind)}
                        >
                          {WORKFLOW_ACTION_LABELS[action.kind]}
                        </Button>
                      ))}
                    </div>
                  )}
                </SectionCard>

                {hasMeeting && (
                  <SectionCard title="約見安排">
                    {profile.lifecycle_status === 'meeting' ? (
                      <div className="space-y-3">
                        <FormField label="約見時間">
                          <Input
                            type="datetime-local"
                            value={meetingDraft.meeting_at}
                            onChange={(e) => setMeetingDraft((d) => ({ ...d, meeting_at: e.target.value }))}
                            className="h-9"
                          />
                        </FormField>
                        <FormField label="地點">
                          <Input
                            value={meetingDraft.meeting_location}
                            onChange={(e) => setMeetingDraft((d) => ({ ...d, meeting_location: e.target.value }))}
                            className="h-9"
                          />
                        </FormField>
                        <FormField label="備註">
                          <Textarea
                            value={meetingDraft.meeting_notes}
                            onChange={(e) => setMeetingDraft((d) => ({ ...d, meeting_notes: e.target.value }))}
                            rows={2}
                            className="text-[13px]"
                          />
                        </FormField>
                        <FormField label="負責人">
                          <Input
                            value={meetingDraft.meeting_owner}
                            onChange={(e) => setMeetingDraft((d) => ({ ...d, meeting_owner: e.target.value }))}
                            className="h-9"
                          />
                        </FormField>
                        <FormField label="約見狀態">
                          <Select
                            value={meetingDraft.meeting_status}
                            onValueChange={(v) => setMeetingDraft((d) => ({ ...d, meeting_status: v }))}
                          >
                            <SelectTrigger className="h-9">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pending">待約</SelectItem>
                              <SelectItem value="scheduled">已約</SelectItem>
                              <SelectItem value="completed">已完成</SelectItem>
                              <SelectItem value="cancelled">取消</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={workflowBusy}
                          onClick={() => void handleSaveMeeting()}
                        >
                          {workflowBusy && <Loader2 size={14} className="animate-spin" />}
                          儲存約見資料
                        </Button>
                      </div>
                    ) : (
                      <dl>
                        <DetailRow label="約見時間" value={formatDateTime(profile.meeting_at)} />
                        <DetailRow label="地點" value={profile.meeting_location} />
                        <DetailRow label="備註" value={profile.meeting_notes} />
                        <DetailRow label="負責人" value={profile.meeting_owner} />
                        <DetailRow
                          label="約見狀態"
                          value={
                            profile.meeting_status
                              ? MEETING_STATUS_LABELS[profile.meeting_status] || profile.meeting_status
                              : '—'
                          }
                        />
                      </dl>
                    )}
                  </SectionCard>
                )}

                <SectionCard title="標籤與評分">
                  <KolDetailExtras
                    detail={profile}
                    onTagsSave={handleSaveTags}
                    onProfileRefresh={() => refreshProfile()}
                  />
                </SectionCard>

                <SectionCard title="其他">
                  <dl>
                    <DetailRow label="主題" value={(profile.blog_themes || []).join('、') || profile.specialty} />
                    <DetailRow label="專長" value={profile.specialty} />
                    <DetailRow label="Model 經驗" value={profile.model_experience} />
                    <DetailRow label="上鏡經驗" value={profile.on_camera_experience} />
                    <DetailRow label="Wine Club" value={profile.wine_club} />
                    <DetailRow label="可試食時間" value={profile.available_times} />
                    <DetailRow label="影片Blog推廣" value={profile.video_blog_promo} />
                    <DetailRow label="FB Live 主播" value={profile.facebook_live_interest} />
                    <DetailRow label="合作意向" value={profile.cooperation_intent} />
                    <DetailRow label="Entry #" value={profile.entry_number} />
                    <DetailRow label="來源狀態" value={profile.source_status} />
                    <DetailRow
                      label="Referrer"
                      value={<LinkValue href={profile.referrer_url}>{profile.referrer_url}</LinkValue>}
                    />
                  </dl>
                </SectionCard>
              </>
            )}
          </div>

          <div className="space-y-4 min-w-0">
            <SectionCard title="面試記錄">
              <InterviewList records={interviews} />
            </SectionCard>
            <KolCooperationHistory
              kolId={profile.id}
              refreshKey={coopRefreshKey}
              kolProfile={{ instagram_account: profile.instagram_account }}
              className={isModern ? 'm-card p-4' : 'rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-4'}
            />
          </div>
        </div>
      )}

      {showCoopModal && profile && (
        <div className="fixed inset-0 m-0 z-[100] flex items-center justify-center bg-black/45 p-4">
          <div role="dialog" aria-modal="true" className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
              <div>
                <h2 className="text-[16px] font-semibold">添加合作記錄</h2>
                <p className="text-[12px] text-slate-500 mt-0.5">{profile.name || 'KOL'}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCoopModal(false)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>
            <div className="px-5 py-4 flex-1 min-h-0 flex flex-col">
              <KolCooperationForm
                createdBy={actorName}
                fixedKol={{
                  id: profile.id,
                  name: profile.name,
                  instagram_account: profile.instagram_account,
                  phone: profile.phone,
                }}
                submitLabel="儲存合作記錄"
                onCancel={() => setShowCoopModal(false)}
                onSuccess={async () => {
                  setShowCoopModal(false);
                  setCoopRefreshKey((k) => k + 1);
                  try {
                    await refreshProfile();
                  } catch (e: unknown) {
                    toast.error(formatSupabaseError(e, '重新載入檔案失敗'));
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
