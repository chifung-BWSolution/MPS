/** Interview rows shown on the KOL profile. Apply records win when both exist. */

export type InterviewScoreDetail = {
  appearance?: number | null;
  speaking?: number | null;
  posture?: number | null;
  personality?: number | null;
  oncamera?: number | null;
};

export type KolApplyInterviewRow = {
  id: string;
  interviewed?: boolean | null;
  interview_scheduled_at?: string | null;
  interview_overall?: number | null;
  interview_rating?: InterviewScoreDetail | null;
  interview_notes?: string | null;
  audition_media_urls?: unknown;
  applied_at?: string | null;
  source?: string | null;
};

export type KolInterviewRatingRow = {
  id: string;
  rated_by?: string | null;
  overall_score?: number | null;
  notes?: string | null;
  created_at?: string | null;
  detail?: InterviewScoreDetail | null;
  score_professionalism?: number | null;
  score_cooperation?: number | null;
  score_content?: number | null;
  score_engagement?: number | null;
};

export type KolInterviewScore = {
  label: string;
  value: number;
  scale: number;
};

export type KolInterviewRecord = {
  id: string;
  at: string | null;
  overall: number | null;
  overallScale: 5 | 10;
  notes: string | null;
  ratedBy: string | null;
  scores: KolInterviewScore[];
  mediaUrls: string[];
  originLabel: string;
};

const APPLY_SCORE_FIELDS = [
  ['appearance', '外表'],
  ['oncamera', '上鏡感'],
  ['speaking', '講話流利度 / 聲音'],
  ['posture', '儀態'],
  ['personality', '性格'],
] as const;

const RATING_SCORE_FIELDS = [
  ['score_professionalism', '專業度'],
  ['score_cooperation', '配合度'],
  ['score_content', '內容質量'],
  ['score_engagement', '粉絲互動'],
] as const;

function finiteScore(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function mediaUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function detailScores(detail: InterviewScoreDetail | null | undefined, scale: number): KolInterviewScore[] {
  if (!detail) return [];
  const scores: KolInterviewScore[] = [];
  for (const [key, label] of APPLY_SCORE_FIELDS) {
    const value = finiteScore(detail[key]);
    if (value != null) scores.push({ label, value, scale });
  }
  return scores;
}

export function hasApplyInterview(row: KolApplyInterviewRow): boolean {
  const scores = detailScores(row.interview_rating, 10);
  return Boolean(
    row.interviewed ||
      row.interview_scheduled_at ||
      finiteScore(row.interview_overall) != null ||
      row.interview_notes?.trim() ||
      scores.length > 0 ||
      mediaUrls(row.audition_media_urls).length > 0,
  );
}

function timeKey(value: string | null): number {
  if (!value) return 0;
  const t = Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

function applyOriginLabel(source: string | null | undefined): string {
  if (source === 'artist_form') return '藝人面試';
  return '申請面試';
}

function fromApply(row: KolApplyInterviewRow): KolInterviewRecord {
  return {
    id: `apply:${row.id}`,
    at: row.interview_scheduled_at || row.applied_at || null,
    overall: finiteScore(row.interview_overall),
    overallScale: 10,
    notes: row.interview_notes?.trim() || null,
    ratedBy: null,
    scores: detailScores(row.interview_rating, 10),
    mediaUrls: mediaUrls(row.audition_media_urls),
    originLabel: applyOriginLabel(row.source),
  };
}

function fromRating(row: KolInterviewRatingRow): KolInterviewRecord {
  const detail = detailScores(row.detail, 10);
  const scores =
    detail.length > 0
      ? detail
      : RATING_SCORE_FIELDS.flatMap(([key, label]) => {
          const value = finiteScore(row[key]);
          return value == null ? [] : [{ label, value, scale: 5 }];
        });
  return {
    id: `rating:${row.id}`,
    at: row.created_at || null,
    overall: finiteScore(row.overall_score),
    overallScale: 5,
    notes: row.notes?.trim() || null,
    ratedBy: row.rated_by?.trim() || null,
    scores,
    mediaUrls: [],
    originLabel: '面試評分',
  };
}

/**
 * Prefer `kol_apply` interview rows. `kol_rating` (rating_kind = interview) is the
 * copy written at the same time, so it is only used when no apply interview exists.
 */
export function mergeKolInterviewRecords(
  applies: KolApplyInterviewRow[] | null | undefined,
  ratings: KolInterviewRatingRow[] | null | undefined,
): KolInterviewRecord[] {
  const fromApplies = (applies || []).filter(hasApplyInterview).map(fromApply);
  const records = fromApplies.length > 0 ? fromApplies : (ratings || []).map(fromRating);
  return records.sort((a, b) => timeKey(b.at) - timeKey(a.at));
}
