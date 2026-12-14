/**
 * 工具中心 · AI 影片工坊 → Supabase Edge Function `video-studio`。
 *
 * 前端只做三件事：把素材用簽名票直接上傳到私有 bucket、送出生成請求、輪詢結果。
 * 金鑰、模型鏈、降級判斷全在後端，前端看不到也不該看到。
 */

import { supabase } from '@/lib/supabase';
import type { VideoMediaRef, VideoParams, VideoProvider, VideoToolInput } from '@/lib/videoStudio';

export type VideoStudioConfigStatus = 'ready' | 'missing' | 'unconfigured' | 'unknown';

export interface ProviderState {
  id: VideoProvider;
  label: string;
  configured: boolean;
}

export interface VideoStudioStatus {
  status: VideoStudioConfigStatus;
  providers: ProviderState[];
}

export interface FallbackNote {
  provider: VideoProvider;
  reason: string;
}

export interface CreateJobResult {
  provider: VideoProvider;
  taskId: string;
  fallbacks: FallbackNote[];
  inlineVideoUrl: string | null;
}

export interface PollResult {
  provider: VideoProvider;
  status: 'pending' | 'done' | 'failed';
  videoUrl?: string;
  message?: string;
  progress?: number;
}

export class VideoStudioError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VideoStudioError';
    this.code = code;
  }
}

function functionUrl(): string {
  const base = import.meta.env.VITE_SUPABASE_URL || '';
  return `${base}/functions/v1/video-studio`;
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** 讀服務狀態：哪些家設了金鑰。GET 不需要登入，只回布林值。 */
export async function checkVideoStudioStatus(): Promise<VideoStudioStatus> {
  if (!import.meta.env.VITE_SUPABASE_URL) {
    return { status: 'unknown', providers: [] };
  }
  try {
    const response = await fetch(functionUrl(), { method: 'GET', cache: 'no-store' });
    if (response.status === 404) return { status: 'missing', providers: [] };
    if (!response.ok) return { status: 'unknown', providers: [] };
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; providers?: Array<{ id: VideoProvider; label: string; configured: boolean }> }
      | null;
    const providers = (payload?.providers ?? []).filter((item) => item?.id);
    const anyConfigured = providers.some((item) => item.configured);
    return { status: anyConfigured ? 'ready' : 'unconfigured', providers };
  } catch {
    return { status: 'unknown', providers: [] };
  }
}

const MIME_BY_KIND: Record<VideoMediaRef['kind'], RegExp> = {
  image: /^image\/(png|jpe?g|webp)$/i,
  video: /^video\/(mp4|quicktime|webm)$/i,
  audio: /^audio\/(mpeg|mp3|wav|x-wav|mp4|aac)$/i,
};

const MAX_BYTES: Record<VideoMediaRef['kind'], number> = {
  image: 12 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 60 * 1024 * 1024,
};

export function mediaKindFor(kind: VideoToolInput): VideoMediaRef['kind'] {
  return kind === 'prompt' ? 'image' : (kind as VideoMediaRef['kind']);
}

/**
 * 上傳素材：先向後端要一張簽名上傳票，再直接 PUT 到 Storage。
 * 走簽名票是因為檔案不該穿過 Edge Function（大檔會撞 body 上限）。
 */
export async function uploadMedia(file: File, kind: VideoMediaRef['kind']): Promise<VideoMediaRef> {
  if (!MIME_BY_KIND[kind].test(file.type || '')) {
    const label = kind === 'image' ? 'PNG / JPG / WebP' : kind === 'video' ? 'MP4 / MOV / WebM' : 'MP3 / WAV / M4A';
    throw new VideoStudioError('invalid_type', `格式不支援，請用 ${label}`);
  }
  if (file.size > MAX_BYTES[kind]) {
    throw new VideoStudioError('too_large', `檔案太大（上限 ${Math.round(MAX_BYTES[kind] / 1024 / 1024)}MB）`);
  }

  const { data, error } = await supabase.functions.invoke('video-studio', {
    body: { action: 'media-ticket', kind, mimeType: file.type, name: file.name },
  });
  if (error) {
    if (/404|not found/i.test(error.message || '')) {
      throw new VideoStudioError('not_deployed', '影片服務尚未部署（video-studio）');
    }
    throw new VideoStudioError('ticket_failed', messageOf(error, '無法取得上傳票'));
  }
  const ticket = data as { ok?: boolean; bucket?: string; path?: string; token?: string; error?: string } | null;
  if (!ticket?.ok || !ticket.path || !ticket.token) {
    throw new VideoStudioError('ticket_failed', ticket?.error || '無法取得上傳票');
  }

  const { error: uploadError } = await supabase.storage
    .from(ticket.bucket || 'video-studio-source')
    .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type });
  if (uploadError) {
    throw new VideoStudioError('upload_failed', uploadError.message || '上傳失敗');
  }

  return { kind, path: ticket.path, mimeType: file.type, name: file.name };
}

export async function createVideoJob(input: {
  toolId: string;
  provider: VideoProvider;
  prompt: string;
  params: VideoParams;
  media: VideoMediaRef[];
}): Promise<CreateJobResult> {
  const { data, error } = await supabase.functions.invoke('video-studio', {
    body: { action: 'create', ...input },
  });
  if (error) {
    if (/404|not found/i.test(error.message || '')) {
      throw new VideoStudioError('not_deployed', '影片服務尚未部署（video-studio）');
    }
    throw new VideoStudioError('network_error', messageOf(error, '送出生成失敗'));
  }
  const payload = data as
    | { ok: true; provider: VideoProvider; taskId: string; fallbacks?: FallbackNote[]; inlineVideoUrl?: string | null }
    | { ok: false; code?: string; error?: string; details?: { fallbacks?: FallbackNote[] } }
    | null;

  if (!payload || payload.ok !== true) {
    const failure = payload as { code?: string; error?: string } | null;
    throw new VideoStudioError(failure?.code || 'upstream_error', failure?.error || '生成失敗');
  }

  return {
    provider: payload.provider,
    taskId: payload.taskId || '',
    fallbacks: payload.fallbacks ?? [],
    inlineVideoUrl: payload.inlineVideoUrl ?? null,
  };
}

export async function pollVideoJob(input: {
  toolId: string;
  provider: VideoProvider;
  taskId: string;
}): Promise<PollResult> {
  const { data, error } = await supabase.functions.invoke('video-studio', {
    body: { action: 'poll', ...input },
  });
  if (error) {
    throw new VideoStudioError('network_error', messageOf(error, '查詢進度失敗'));
  }
  const payload = data as
    | { ok: true; provider: VideoProvider; status: PollResult['status']; videoUrl?: string; message?: string; progress?: number }
    | { ok: false; code?: string; error?: string }
    | null;
  if (!payload || payload.ok !== true) {
    const failure = payload as { code?: string; error?: string } | null;
    throw new VideoStudioError(failure?.code || 'upstream_error', failure?.error || '查詢進度失敗');
  }
  return {
    provider: payload.provider,
    status: payload.status,
    videoUrl: payload.videoUrl,
    message: payload.message,
    progress: payload.progress,
  };
}
