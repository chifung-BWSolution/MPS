import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '@/lib/supabase';
import { isAbortError } from '@/lib/queryCache';
import type { VideoOutput } from '@/types/videoOutput';
import type { PrepAssignments } from '@/types/videoOutputWorkflow';
import type { VideoWorkflowMock, VideoWorkflowStage, VideoWorkflowUpdate } from '@/types/videoWorkflow';
import { mapVideoOutputRow } from '@/lib/videoOutputUtils';
import {
  createVideoDbRow,
  mapVideoOutputToWorkflow,
  workflowPatchToDbUpdate,
} from '@/lib/videoOutputWorkflowMapper';
import {
  getPrepMissingItems,
  isPrepComplete,
  normalizeVideoWorkflow,
} from '@/lib/videoWorkflowUtils';
import { inferProjectCategory } from '@/lib/videoOutputUtils';

const SELECT_QUERY = `
  *,
  vchannels ( channel_code, public_name )
`;

type VideoWorkflowContextValue = {
  loading: boolean;
  error: string | null;
  videos: VideoWorkflowMock[];
  refreshVideos: () => Promise<void>;
  getById: (id: string) => VideoWorkflowMock | undefined;
  getVideoOutputById: (id: string) => VideoOutput | undefined;
  getByStage: (stage: VideoWorkflowStage) => VideoWorkflowMock[];
  addVideo: (payload: Omit<VideoWorkflowMock, 'id' | 'stage' | 'createdAt'>) => Promise<string>;
  updateVideo: (id: string, patch: VideoWorkflowUpdate) => Promise<string | null>;
  deleteVideo: (id: string) => Promise<string | null>;
  advanceToProduction: (id: string) => Promise<string | null>;
  submitForReview: (id: string) => Promise<string | null>;
  approveAdminReview: (id: string, reviewedBy: string) => Promise<string | null>;
  rejectAdminReview: (id: string, reason: string, reviewedBy: string) => Promise<string | null>;
  approveReview: (id: string, reviewedBy: string) => Promise<string | null>;
  rejectReview: (id: string, reason: string, reviewedBy: string) => Promise<string | null>;
  completePublish: (id: string, patch: VideoWorkflowUpdate) => Promise<string | null>;
};

const VideoWorkflowContext = createContext<VideoWorkflowContextValue | null>(null);

function toWorkflowList(rows: VideoOutput[]): VideoWorkflowMock[] {
  return rows.map(row => normalizeVideoWorkflow(mapVideoOutputToWorkflow(row)));
}

export function VideoWorkflowProvider({ children }: { children: ReactNode }) {
  const [rawVideos, setRawVideos] = useState<VideoOutput[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshVideos = useCallback(async () => {
    setLoading(true);
    try {
      // 頁面切換或 REST GET 逾時會由 supabaseBoundedFetch 主動 abort；
      // 這類 AbortError 不是資料錯誤，重試一次後才當成載入失敗。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const { data, error: fetchError } = await supabase
          .from('video_output')
          .select(SELECT_QUERY)
          .order('updated_at', { ascending: false });

        if (fetchError) {
          if (isAbortError(fetchError) && attempt === 0) {
            await new Promise(resolve => setTimeout(resolve, 350));
            continue;
          }
          if (isAbortError(fetchError)) {
            setError('載入逾時，請稍後重試');
            return;
          }
          setError(fetchError.message);
          setRawVideos([]);
          return;
        }

        setError(null);
        setRawVideos((data ?? []).map(row => mapVideoOutputRow(row as never)));
        return;
      }
    } catch (e) {
      if (isAbortError(e)) {
        setError('載入逾時，請稍後重試');
        return;
      }
      setError(e instanceof Error ? e.message : '載入影片失敗');
      setRawVideos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshVideos();
  }, [refreshVideos]);

  const videos = useMemo(() => toWorkflowList(rawVideos), [rawVideos]);

  const upsertLocal = useCallback((mapped: VideoOutput) => {
    setRawVideos(prev => {
      const next = prev.some(v => v.id === mapped.id)
        ? prev.map(v => (v.id === mapped.id ? mapped : v))
        : [mapped, ...prev];
      return next;
    });
  }, []);

  const applyPatch = useCallback(async (id: string, patch: VideoWorkflowUpdate): Promise<string | null> => {
    const existing = rawVideos.find(v => v.id === id);
    if (!existing) return '找不到影片';

    const row = workflowPatchToDbUpdate(existing, patch);
    const { data, error: updateError } = await supabase
      .from('video_output')
      .update(row)
      .eq('id', id)
      .select(SELECT_QUERY)
      .single();

    if (updateError) return updateError.message;
    if (data) upsertLocal(mapVideoOutputRow(data as never));
    return null;
  }, [rawVideos, upsertLocal]);

  const getById = useCallback((id: string) => videos.find(v => v.id === id), [videos]);

  const getVideoOutputById = useCallback(
    (id: string) => rawVideos.find(v => v.id === id),
    [rawVideos],
  );

  const getByStage = useCallback(
    (stage: VideoWorkflowStage) => videos.filter(v => v.stage === stage),
    [videos],
  );

  const addVideo = useCallback(async (payload: Omit<VideoWorkflowMock, 'id' | 'stage' | 'createdAt'>) => {
    const prepAssignments: PrepAssignments = {
      script: payload.script,
      model: payload.model,
      photographer: payload.photographer,
      onSiteCrew: payload.onSiteCrew,
    };

    const row = createVideoDbRow({
      vchannelId: payload.vchannelId ?? '',
      videoCode: payload.videoCode,
      title: payload.title,
      asanaUrl: payload.asanaUrl,
      productionYear: payload.productionYear,
      projectCategory: payload.projectCategory ?? inferProjectCategory(payload.vchannelCode),
      shootAt: payload.shootAt,
      location: payload.location,
      prepAssignments,
    });

    const { data, error: insertError } = await supabase
      .from('video_output')
      .insert(row)
      .select(SELECT_QUERY)
      .single();

    if (insertError) throw new Error(insertError.message);
    const mapped = mapVideoOutputRow(data as never);
    upsertLocal(mapped);
    return mapped.id;
  }, [upsertLocal]);

  const updateVideo = useCallback(
    async (id: string, patch: VideoWorkflowUpdate) => applyPatch(id, patch),
    [applyPatch],
  );

  const deleteVideo = useCallback(async (id: string): Promise<string | null> => {
    const { error: deleteError } = await supabase
      .from('video_output')
      .delete()
      .eq('id', id);

    if (deleteError) return deleteError.message;
    setRawVideos(prev => prev.filter(v => v.id !== id));
    return null;
  }, []);

  const advanceToProduction = useCallback(async (id: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'prep') return '僅準備中的影片可進入製作';
    if (!isPrepComplete(video)) {
      return `進入製作前需填寫：${getPrepMissingItems(video).join('、')}`;
    }
    return applyPatch(id, { stage: 'production', reviewRejectReason: undefined });
  }, [videos, applyPatch]);

  const submitForReview = useCallback(async (id: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'production') return '僅製作中的影片可提交審核';
    return applyPatch(id, {
      stage: 'review',
      reviewRejectReason: '',
      submittedForReviewAt: new Date().toISOString(),
      adminReviewPassed: false,
      adminReviewedAt: '',
      adminReviewedBy: '',
      reviewedAt: '',
      reviewedBy: '',
    });
  }, [videos, applyPatch]);

  const approveAdminReview = useCallback(async (id: string, reviewedBy: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'review') return '僅待審核影片可進行行政審查';
    if (video.adminReviewPassed) return '行政審查已通過';
    return applyPatch(id, {
      adminReviewPassed: true,
      adminReviewedAt: new Date().toISOString(),
      adminReviewedBy: reviewedBy,
      reviewRejectReason: '',
    });
  }, [videos, applyPatch]);

  const rejectAdminReview = useCallback(async (id: string, reason: string, reviewedBy: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'review') return '僅待審核影片可進行行政審查';
    if (video.adminReviewPassed) return '行政審查已通過，請使用管理批核';
    const trimmed = reason.trim();
    if (!trimmed) return '請填寫拒絕理由';
    return applyPatch(id, {
      stage: 'production',
      adminReviewPassed: false,
      adminReviewedAt: new Date().toISOString(),
      adminReviewedBy: reviewedBy,
      reviewRejectReason: `【行政審查】${trimmed}`,
    });
  }, [videos, applyPatch]);

  const approveReview = useCallback(async (id: string, reviewedBy: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'review') return '僅待審核影片可進行管理批核';
    if (!video.adminReviewPassed) return '請先完成行政審查';
    return applyPatch(id, {
      reviewedAt: new Date().toISOString(),
      reviewedBy,
      reviewRejectReason: '',
    });
  }, [videos, applyPatch]);

  const rejectReview = useCallback(async (id: string, reason: string, reviewedBy: string): Promise<string | null> => {
    const video = videos.find(v => v.id === id);
    if (!video) return '找不到影片';
    if (video.stage !== 'review') return '僅待審核影片可進行管理批核';
    if (!video.adminReviewPassed) return '請先完成行政審查';
    const trimmed = reason.trim();
    if (!trimmed) return '請填寫拒絕理由';
    return applyPatch(id, {
      stage: 'production',
      reviewRejectReason: `【管理批核】${trimmed}`,
      reviewedAt: new Date().toISOString(),
      reviewedBy,
      adminReviewPassed: false,
    });
  }, [videos, applyPatch]);

  const completePublish = useCallback(async (id: string, patch: VideoWorkflowUpdate): Promise<string | null> => {
    return applyPatch(id, { ...patch, stage: 'published' });
  }, [applyPatch]);

  const value = useMemo(
    () => ({
      loading,
      error,
      videos,
      refreshVideos,
      getById,
      getVideoOutputById,
      getByStage,
      addVideo,
      updateVideo,
      deleteVideo,
      advanceToProduction,
      submitForReview,
      approveAdminReview,
      rejectAdminReview,
      approveReview,
      rejectReview,
      completePublish,
    }),
    [
      loading,
      error,
      videos,
      refreshVideos,
      getById,
      getVideoOutputById,
      getByStage,
      addVideo,
      updateVideo,
      deleteVideo,
      advanceToProduction,
      submitForReview,
      approveAdminReview,
      rejectAdminReview,
      approveReview,
      rejectReview,
      completePublish,
    ],
  );

  return <VideoWorkflowContext.Provider value={value}>{children}</VideoWorkflowContext.Provider>;
}

export function useVideoWorkflow() {
  const ctx = useContext(VideoWorkflowContext);
  if (!ctx) throw new Error('useVideoWorkflow must be used within VideoWorkflowProvider');
  return ctx;
}
