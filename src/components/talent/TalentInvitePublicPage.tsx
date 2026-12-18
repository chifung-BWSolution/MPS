import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { TalentApplicationFormV2 } from '@/components/settings/TalentApplicationFormV2';
import { loadArtistFormDraft, type ArtistApplyV2Form } from '@/lib/artist-apply-api';

const PREVIEW_POLL_MS = 4000;

export function TalentInvitePublicPage() {
  const { token } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const preview = searchParams.get('view') === '1';
  const [draft, setDraft] = useState<Partial<ArtistApplyV2Form>>({});
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [ready, setReady] = useState(!preview);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preview || !token) return;
    let cancelled = false;
    const load = async () => {
      try {
        const row = await loadArtistFormDraft(token);
        if (cancelled) return;
        setDraft(row?.form ?? {});
        setSyncedAt(row?.updatedAt ?? null);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '無法載入已同步的內容');
      } finally {
        if (!cancelled) setReady(true);
      }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, PREVIEW_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [preview, token]);

  return (
    <div className="min-h-screen bg-[#f5f8fc] py-6 px-4">
      <div className="max-w-[940px] mx-auto">
        <div className="mb-4 text-center">
          <h1 className="text-[18px] font-bold text-[#0d1a2d] tracking-tight">
            {preview ? '藝人面試登記表（同步預覽）' : '藝人面試登記表'}
          </h1>
          <p className="text-[12px] text-muted-foreground mt-1">
            {preview
              ? '此頁顯示這份表格目前已同步的內容，包含尚未遞交的部分。'
              : '請完整填寫以下資料。填寫內容會自動同步，完成後點擊「遞交表格」。'}
          </p>
          {token && (
            <p className="text-[10.5px] text-muted-foreground/70 mt-1">
              填表編號：{token}
            </p>
          )}
          {error && (
            <p className="text-[12px] text-rose-600 mt-2">{error}</p>
          )}
        </div>
        {preview && !ready ? (
          <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
            <Loader2 size={18} className="animate-spin" />
            <span className="text-[13px]">正在載入已同步的填寫內容…</span>
          </div>
        ) : preview ? (
          <TalentApplicationFormV2
            mode="view"
            liveDraft
            inviteToken={token}
            initialValue={draft}
            syncedAt={syncedAt}
          />
        ) : (
          <TalentApplicationFormV2 mode="submit" inviteToken={token} />
        )}
      </div>
    </div>
  );
}
