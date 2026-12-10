import { supabase } from '@/lib/supabase';
import {
  revalidateVideoResult,
  validateVideoInput,
  VideoPromptError,
  type VideoPromptInput,
  type VideoPromptResult,
} from '@/lib/videoPrompt';
import {
  revalidateVoResult,
  validateVoInput,
  VoPromptError,
  type VoPromptInput,
  type VoPromptResult,
} from '@/lib/voPrompt';
import {
  compileStoryboardShotRewriteFromRaw,
  revalidateStoryboardResult,
  StoryboardError,
  validateStoryboardInput,
  validateStoryboardShotRewriteInput,
  type StoryboardInput,
  type StoryboardMeta,
  type StoryboardResult,
  type StoryboardShotRewrite,
  type StoryboardShotRewriteInput,
} from '@/lib/storyboardPrompt';

export type VideoPromptServiceStatus = 'ready' | 'missing' | 'unknown';

export class VideoPromptRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VideoPromptRequestError';
    this.code = code;
  }
}

/** Edge 內部預算是 140 秒；客戶端要等它先收尾，否則會先 abort 掉正常的長分鏡生成。 */
const CLIENT_TIMEOUT_MS = 155_000;

/** 帳務／金鑰類錯誤重試同一條路徑不會成功，結果頁不應再給「再試一次」。 */
export function isNonRetryableAiError(code: string): boolean {
  return code === 'billing_required' || code === 'auth_invalid';
}

export async function checkVideoPromptService(): Promise<VideoPromptServiceStatus> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  if (!supabaseUrl) return 'unknown';
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/video-prompt-writer`, {
      method: 'GET',
      cache: 'no-store',
    });
    return response.status === 404 ? 'missing' : 'ready';
  } catch {
    return 'unknown';
  }
}

export async function generateVideoPrompt(
  input: VideoPromptInput,
  options: { signal?: AbortSignal } = {},
): Promise<VideoPromptResult> {
  const validated = validateVideoInput(input);
  if (!validated.ok || !validated.input) {
    throw new VideoPromptRequestError('invalid_input', validated.issues[0]?.message || '輸入不正確');
  }
  const data = await postPrompt('shots', validated.input, options.signal);
  try {
    return revalidateVideoResult(data, validated.input);
  } catch (error) {
    throw new VideoPromptRequestError(
      'bad_json',
      error instanceof VideoPromptError ? error.message : '回應無法通過檢查',
    );
  }
}

export async function generateVoPrompt(
  input: VoPromptInput,
  options: { signal?: AbortSignal } = {},
): Promise<VoPromptResult> {
  const validated = validateVoInput(input);
  if (!validated.ok || !validated.input) {
    throw new VideoPromptRequestError('invalid_input', validated.issues[0]?.message || '輸入不正確');
  }
  const data = await postPrompt('vo', validated.input, options.signal);
  try {
    return revalidateVoResult(data, validated.input);
  } catch (error) {
    throw new VideoPromptRequestError(
      'bad_json',
      error instanceof VoPromptError ? error.message : '回應無法通過檢查',
    );
  }
}

export async function generateStoryboard(
  input: StoryboardInput,
  options: { signal?: AbortSignal } = {},
): Promise<StoryboardResult> {
  const validated = validateStoryboardInput(input);
  if (!validated.ok || !validated.input) {
    throw new VideoPromptRequestError('invalid_input', validated.issues[0]?.message || '輸入不正確');
  }
  const data = await postPrompt('storyboard', validated.input, options.signal);
  try {
    return revalidateStoryboardResult(data, validated.input);
  } catch (error) {
    throw new VideoPromptRequestError(
      'bad_json',
      error instanceof StoryboardError ? error.message : '回應無法通過檢查',
    );
  }
}

export async function rewriteStoryboardShot(
  input: StoryboardShotRewriteInput,
  options: { signal?: AbortSignal } = {},
): Promise<StoryboardShotRewrite & StoryboardMeta> {
  const validated = validateStoryboardShotRewriteInput(input);
  if (!validated.ok || !validated.input) {
    throw new VideoPromptRequestError('invalid_input', validated.issues[0]?.message || '輸入不正確');
  }
  const data = await postPrompt('storyboard_shot_rewrite', validated.input, options.signal);
  const record = asDataRecord(data);
  const meta: StoryboardMeta = {
    provider: record?.provider === 'gemini' || record?.provider === 'deepseek' ? record.provider : 'grok',
    model: typeof record?.model === 'string' ? record.model : '',
    latencyMs: typeof record?.latencyMs === 'number' ? record.latencyMs : 0,
    generatedAt: typeof record?.generatedAt === 'string' ? record.generatedAt : '',
    finishReason: typeof record?.finishReason === 'string' || record?.finishReason === null ? record.finishReason as string | null : null,
  };
  try {
    const rewritten = compileStoryboardShotRewriteFromRaw(validated.input, JSON.stringify(data), meta);
    return { ...rewritten, ...meta };
  } catch (error) {
    throw new VideoPromptRequestError(
      'bad_json',
      error instanceof StoryboardError ? error.message : '回應無法通過檢查',
    );
  }
}

async function postPrompt(
  operation: 'shots' | 'vo' | 'storyboard' | 'storyboard_shot_rewrite',
  input: VideoPromptInput | VoPromptInput | StoryboardInput | StoryboardShotRewriteInput,
  callerSignal?: AbortSignal,
): Promise<unknown> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new VideoPromptRequestError('config_missing', '系統未設定連線，請聯絡管理員。');
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token || '';
  if (!token || token === supabaseAnonKey) {
    throw new VideoPromptRequestError('invalid_session', '請先登入。這個工具不接受 anon key。');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', abortFromCaller);
  }

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/video-prompt-writer`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ operation, input }),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    if (aborted && callerSignal?.aborted) {
      throw new VideoPromptRequestError('aborted', '已取消生成');
    }
    if (aborted) {
      throw new VideoPromptRequestError('timeout', '生成逾時，請重試。');
    }
    throw new VideoPromptRequestError(
      error instanceof TypeError ? 'network_or_cors' : 'network',
      '無法連線到生成服務。',
    );
  } finally {
    window.clearTimeout(timer);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }

  if (response.status === 404) {
    throw new VideoPromptRequestError('not_deployed', '生成服務尚未部署。');
  }

  const payload = await response.json().catch(() => ({})) as {
    ok?: boolean;
    data?: unknown;
    code?: string;
    error?: string;
  };
  if (!response.ok || payload.ok === false || payload.data === undefined) {
    const code = String(payload.code || `http_${response.status}`);
    const serverMessage = typeof payload.error === 'string' ? payload.error.trim() : '';
    throw new VideoPromptRequestError(code, serverMessage || fallbackMessage(code));
  }
  return payload.data;
}

function asDataRecord(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return data as Record<string, unknown>;
}

function fallbackMessage(code: string): string {
  switch (code) {
    case 'invalid_session':
    case 'unauthorized':
      return '登入已逾時，請重新整理。';
    case 'rate_limited':
      return 'AI 額度暫時用盡，請稍後再試。';
    case 'billing_required':
      return 'AI 額度或帳單已用盡，重試無效；請充值或更換 API key。';
    case 'auth_invalid':
      return 'AI API key 已失效，請聯絡管理員更新。';
    case 'llm_unavailable':
      return 'AI 供應商暫時不可用，請稍後再試。';
    case 'timeout':
      return '生成逾時，請重試。';
    case 'truncated':
      return '模型輸出被截斷，不能補上括號當作成功。';
    case 'llm_not_configured':
      return '系統未設定 AI，請聯絡管理員。';
    case 'bad_json':
      return 'AI 輸出無法通過檢查，請重試。';
    default:
      return '生成失敗，請重試。';
  }
}
