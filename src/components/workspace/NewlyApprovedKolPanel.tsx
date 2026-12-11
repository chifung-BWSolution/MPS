import { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { categoryBadgeLabel, NEW_BEAUTY_SOURCE_LABEL } from '@/components/talent/kolWorkflow';
import { formatInstagramDisplay } from '@/lib/instagram';
import { supabase } from '@/lib/supabase';

/**
 * 藝人管理工作區右側：最近批核並寫入 kol_profile 的 KOL。
 * 來源是 KOL 申請的「批准並加入資料庫」（audit_status = added_to_db），不含藝人表單。
 */

const PANEL_LIMIT = 6;
const FETCH_LIMIT = 24;

type NewlyApprovedKol = {
  profileId: string;
  name: string;
  photoUrl: string | null;
  meta: string;
  approvedAt: string;
  timeLabel: string;
};

type ProfileEmbed = {
  id: string;
  name: string | null;
  photo_url: string | null;
  instagram_account: string | null;
  primary_category: string | null;
  source_system: string | null;
  instagram_followers: number | null;
};

type ApplyEmbedRow = {
  id: string;
  reviewed_at: string | null;
  applied_at: string | null;
  kol_profile: ProfileEmbed | ProfileEmbed[] | null;
};

function formatRelative(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return '剛剛';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHr = diffMin / 60;
  if (diffHr < 24) {
    const rounded = diffHr >= 2 ? Math.floor(diffHr) : Math.round(diffHr * 2) / 2;
    return `${rounded} 小時前`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  return new Date(iso).toLocaleDateString('zh-Hant');
}

function oneProfile(value: ApplyEmbedRow['kol_profile']): ProfileEmbed | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function formatFollowers(n: number | null | undefined): string | null {
  if (n == null || Number.isNaN(n) || n <= 0) return null;
  if (n >= 10000) {
    const wan = n / 10000;
    const digits = wan >= 10 ? 0 : 1;
    return `${wan.toFixed(digits)} 萬粉絲`;
  }
  return `${n.toLocaleString('en-US')} 粉絲`;
}

function profileMeta(profile: ProfileEmbed): string {
  const bits = [categoryBadgeLabel(profile.primary_category)];
  if (profile.source_system === 'beauty18') bits.push(NEW_BEAUTY_SOURCE_LABEL);
  const ig = formatInstagramDisplay(profile.instagram_account);
  bits.push(ig ?? '未填 IG');
  const followers = formatFollowers(profile.instagram_followers);
  if (followers) bits.push(followers);
  return bits.join(' · ');
}

function approvedAt(row: ApplyEmbedRow): string {
  return row.reviewed_at || row.applied_at || '';
}

function toPanelRows(rows: ApplyEmbedRow[]): NewlyApprovedKol[] {
  const seen = new Set<string>();
  const items: NewlyApprovedKol[] = [];
  const ordered = [...rows].sort((a, b) => approvedAt(b).localeCompare(approvedAt(a)));
  for (const row of ordered) {
    const profile = oneProfile(row.kol_profile);
    if (!profile?.id || seen.has(profile.id)) continue;
    const when = approvedAt(row);
    if (!when) continue;
    seen.add(profile.id);
    items.push({
      profileId: profile.id,
      name: profile.name?.trim() || '（未填姓名）',
      photoUrl: profile.photo_url?.trim() || null,
      meta: profileMeta(profile),
      approvedAt: when,
      timeLabel: formatRelative(when),
    });
    if (items.length >= PANEL_LIMIT) break;
  }
  return items;
}

function KolThumb({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt=""
        className="m-kol-thumb"
        onError={() => setFailed(true)}
      />
    );
  }
  const initial = name.replace(/[（）()\s]/g, '').charAt(0) || '?';
  return (
    <span className="m-kol-thumb m-kol-thumb--fallback" aria-hidden="true">
      {initial}
    </span>
  );
}

export function NewlyApprovedKolPanel() {
  const [items, setItems] = useState<NewlyApprovedKol[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setFailed(false);
      try {
        const { data, error } = await supabase
          .from('kol_apply')
          .select(
            'id, reviewed_at, applied_at, kol_profile:kol_profile_id (id, name, photo_url, instagram_account, primary_category, source_system, instagram_followers)',
          )
          .eq('audit_status', 'added_to_db')
          .not('kol_profile_id', 'is', null)
          .or('source.is.null,source.neq.artist_form')
          .order('reviewed_at', { ascending: false, nullsFirst: false })
          .limit(FETCH_LIMIT)
          .abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) {
          setItems(toPanelRows((data ?? []) as ApplyEmbedRow[]));
          setLoading(false);
        }
      } catch {
        if (controller.signal.aborted) return;
        setItems([]);
        setFailed(true);
        setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  return (
    <div className="m-panel">
      <div className="m-panel-head">
        <h2 className="m-panel-title">
          <BadgeCheck aria-hidden="true" />
          新加入KOL
        </h2>
        <span className="m-panel-count">{items.length}</span>
      </div>
      <div className="m-panel-body m-panel-body--flush">
        <div className="m-feed">
          {loading ? (
            <p className="m-feed-row">正在讀取新加入的 KOL…</p>
          ) : failed ? (
            <p className="m-feed-row">暫時讀不到新加入的 KOL。</p>
          ) : items.length === 0 ? (
            <p className="m-feed-row">目前沒有新加入的 KOL。</p>
          ) : (
            items.map((entry) => (
              <AppLink
                key={entry.profileId}
                module="talent"
                subModule="kol-profile"
                query={`id=${encodeURIComponent(entry.profileId)}`}
                className="m-feed-row"
              >
                <KolThumb name={entry.name} photoUrl={entry.photoUrl} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate">{entry.name}</b>
                  <span className="m-kol-meta truncate">{entry.meta}</span>
                </span>
                <span className="m-feed-time">{entry.timeLabel}</span>
              </AppLink>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
