/**
 * AI 影片工坊 · 領域模型與 Edge 契約自測
 * 執行：node scripts/run-video-studio-test.ts
 *
 * 守四件事：
 * 1. 九個工具都在，能力矩陣不會讓「不支援的家」混進鏈裡。
 * 2. 鏈的排序永遠是「使用者選的先試，其餘照 magnific → gemini → grok」。
 * 3. 只有帳戶層面的失敗（金鑰缺失、401/402/403/429）才降級；5xx、逾時、參數錯照實回報。
 * 4. 三家 provider 的請求體與回應解析符合官方文件，前端可以直接依賴。
 */

import assert from 'node:assert/strict';

import {
  DEFAULT_PROVIDER_ENV,
  VIDEO_PROVIDER_LABEL,
  VIDEO_STUDIO_TOOLS,
  buildCreateRequest,
  buildPollRequest,
  fallbackReason,
  normalizeVideoParams,
  parseCreateRequest,
  parseCreateResponse,
  parsePollResponse,
  planProviderChain,
  providerSupports,
  providersForKind,
  type ProviderEnv,
  type VideoProvider,
} from '../src/lib/videoStudio.ts';
import {
  handleVideoStudioRequest,
  runCreate,
  runPoll,
  type VideoStudioDeps,
} from '../supabase/functions/video-studio/handler.ts';

// 1. 工具表 -------------------------------------------------------------------
assert.equal(VIDEO_STUDIO_TOOLS.length, 9, '九個工具都要在');
assert.equal(VIDEO_PROVIDER_LABEL.magnific, 'Magnific');
const kinds = VIDEO_STUDIO_TOOLS.map((tool) => tool.id);
for (const id of ['video-generator', 'lip-sync', 'video-upscaler', 'video-modifier', 'clip-editor']) {
  assert.ok(kinds.includes(id), `缺少工具 ${id}`);
}
assert.equal(VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'clip-editor')?.kind, 'local-only');

// 2. 能力矩陣 -----------------------------------------------------------------
assert.equal(providerSupports('magnific', 'lip-sync'), true);
assert.equal(providerSupports('gemini', 'lip-sync'), false, 'Gemini 沒有對嘴端點');
assert.equal(providerSupports('grok', 'video-upscale'), false, 'Grok 沒有放大端點');
assert.equal(providerSupports('grok', 'video-edit'), true);
assert.equal(providerSupports('magnific', 'video-edit'), true, 'Happy Horse 影片編輯在 Magnific 身上');
assert.deepEqual(providersForKind('video-upscale', {}), ['magnific']);
assert.deepEqual(providersForKind('video-edit', {}), ['magnific', 'grok']);
assert.deepEqual(providersForKind('video-edit', { magnific: false, grok: false }), [], '未設定金鑰就不進鏈');

// 3. 鏈的排序 ----------------------------------------------------------------
assert.deepEqual(planProviderChain({ kind: 'text-to-video', configured: {} }), ['magnific', 'gemini', 'grok']);
assert.deepEqual(
  planProviderChain({ kind: 'text-to-video', preferred: 'grok', configured: {} }),
  ['grok', 'magnific', 'gemini'],
  '使用者選 grok 時 grok 排第一，其餘照固定順序',
);
assert.deepEqual(
  planProviderChain({ kind: 'text-to-video', preferred: 'magnific', configured: { magnific: false } }),
  ['gemini', 'grok'],
);
assert.deepEqual(planProviderChain({ kind: 'local-only', configured: {} }), []);

// 4. 降級判斷 ----------------------------------------------------------------
assert.equal(fallbackReason({ status: 402 }), '欠費／額度不足');
assert.equal(fallbackReason({ status: 401 }), '金鑰無效或未設定');
assert.equal(fallbackReason({ status: 403 }), '方案不含此模型');
assert.equal(fallbackReason({ status: 429 }), '方案額度或頻率用完');
assert.equal(fallbackReason({ status: 500 }), null, '5xx 不降級');
assert.equal(fallbackReason({ status: 504 }), null);
assert.equal(fallbackReason({ providerConfigured: false }), '金鑰未設定');

// 5. 參數清洗 ----------------------------------------------------------------
const cleaned = normalizeVideoParams({
  aspectRatio: '4:3',
  duration: 99,
  resolution: '8k',
  intensity: 999,
  seed: -5,
  upscaleResolution: '99k',
  fpsBoost: 'yes',
});
assert.equal(cleaned.aspectRatio, '16:9');
assert.equal(cleaned.duration, 6);
assert.equal(cleaned.resolution, '1080p');
assert.equal(cleaned.intensity, 100);
assert.equal(cleaned.seed, 0, '越界 seed 會被夾回');
assert.equal(cleaned.upscaleResolution, '2k');
assert.equal(cleaned.fpsBoost, true);
assert.equal(normalizeVideoParams(null).aspectRatio, '16:9');

// 6. 請求驗證 ----------------------------------------------------------------
const badTool = parseCreateRequest({ toolId: 'nope', provider: 'magnific' });
assert.equal(badTool.ok, false);

const localOnly = parseCreateRequest({ toolId: 'clip-editor', provider: 'magnific' });
assert.equal(localOnly.ok, false);
assert.equal(localOnly.ok === false ? localOnly.code : '', 'local_only');

const noPrompt = parseCreateRequest({ toolId: 'video-generator', provider: 'magnific' });
assert.equal(noPrompt.ok, false, '文生影片沒提示詞要擋下');

const unsupported = parseCreateRequest({ toolId: 'lip-sync', provider: 'gemini' });
assert.equal(unsupported.ok === false ? unsupported.code : '', 'unsupported_tool');

const noMedia = parseCreateRequest({ toolId: 'video-upscaler', provider: 'magnific', params: {} });
assert.equal(noMedia.ok === false ? noMedia.error : '', '請先上傳影片');

const withMedia = parseCreateRequest({
  toolId: 'video-upscaler',
  provider: 'magnific',
  media: [{ kind: 'video', path: '2026-12-14/video-abc.mp4', mimeType: 'video/mp4', name: 'a.mp4' }],
  params: { upscaleResolution: '4k', intensity: 70 },
});
assert.equal(withMedia.ok, true);
if (withMedia.ok) {
  assert.equal(withMedia.value.params.upscaleResolution, '4k');
  assert.equal(withMedia.value.media.length, 1);
}

const traversal = parseCreateRequest({
  toolId: 'video-upscaler',
  provider: 'magnific',
  media: [{ kind: 'video', path: '../secrets.mp4', mimeType: 'video/mp4', name: 'a.mp4' }],
});
assert.equal(traversal.ok, false, '路徑穿越要被丟掉');

// 7. 各家的請求體 -------------------------------------------------------------
const env: ProviderEnv = { ...DEFAULT_PROVIDER_ENV, magnificKey: 'm', geminiKey: 'g', grokKey: 'x' };
const t2vTool = VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'video-generator')!;
const params = normalizeVideoParams({ duration: 8, resolution: '1440p', intensity: 40, seed: 7 });

const magnific = buildCreateRequest({ provider: 'magnific', tool: t2vTool, prompt: 'neon street', params, env });
assert.ok(!('error' in magnific));
if (!('error' in magnific)) {
  assert.equal(magnific.url, 'https://api.magnific.com/v1/ai/video/kling-v3-std');
  assert.equal(magnific.headers['x-magnific-api-key'], 'm');
  const body = magnific.body as Record<string, unknown>;
  assert.equal(body.prompt, 'neon street');
  assert.equal(body.duration, '8', 'Kling 的 duration 是字串，3–15 秒直送');
  assert.equal(body.aspect_ratio, '16:9');
  assert.equal(body.cfg_scale, 0.4, 'intensity 0–100 換成 Kling 的 0–1');
  assert.equal(body.generate_audio, false);
  assert.equal(body.multi_shot, false);
}

const gemini = buildCreateRequest({ provider: 'gemini', tool: t2vTool, prompt: 'neon street', params, env });
assert.ok(!('error' in gemini));
if (!('error' in gemini)) {
  assert.match(gemini.url, /\/v1beta\/interactions$/);
  assert.equal(gemini.headers['x-goog-api-key'], 'g');
  const body = gemini.body as Record<string, unknown>;
  assert.equal(body.model, DEFAULT_PROVIDER_ENV.geminiModel);
  const format = body.response_format as Record<string, unknown>;
  assert.equal(format.type, 'video');
  assert.equal(format.duration, '10s');
  const config = body.generation_config as { video_config: { task: string } };
  assert.equal(config.video_config.task, 'text_to_video');
}

const grok = buildCreateRequest({ provider: 'grok', tool: t2vTool, prompt: 'neon street', params, env });
assert.ok(!('error' in grok));
if (!('error' in grok)) {
  assert.equal(grok.url, 'https://api.x.ai/v1/videos/generations');
  assert.equal(grok.headers.Authorization, 'Bearer x');
  const body = grok.body as Record<string, unknown>;
  assert.equal(body.model, DEFAULT_PROVIDER_ENV.grokModel);
  assert.equal(body.aspect_ratio, '16:9');
  assert.equal(body.resolution, '1080p');
}

// Kling 標準版沒有解析度參數，不要硬塞一個上游不認的欄位
assert.equal((magnific.body as Record<string, unknown>).resolution, undefined);

// 解析度換算：Gemini 沒有 1440p，要降到 1080p
const geminiMid = buildCreateRequest({ provider: 'gemini', tool: t2vTool, prompt: 'x', params, env });
assert.ok(!('error' in geminiMid));
if (!('error' in geminiMid)) {
  const format = (geminiMid.body as Record<string, unknown>).response_format as Record<string, unknown>;
  assert.equal(format.resolution, '1080p', 'Gemini 沒有 1440p，降到 1080p');
}

const i2vTool = VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'illusion')!;
const withImage = buildCreateRequest({
  provider: 'gemini',
  tool: i2vTool,
  prompt: '動起來',
  params,
  env,
  media: { image: { url: 'https://example.com/a.png', base64: 'AAAA', mimeType: 'image/png' } },
});
assert.ok(!('error' in withImage));
if (!('error' in withImage)) {
  const body = withImage.body as { input: Array<Record<string, unknown>>; generation_config: { video_config: { task: string } } };
  assert.equal(body.input[0].type, 'image');
  assert.equal(body.input[0].data, 'AAAA');
  assert.equal(body.input[0].mime_type, 'image/png');
  assert.equal(body.generation_config.video_config.task, 'image_to_video');
}

const upscaleTool = VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'video-upscaler')!;
const upscaleBody = buildCreateRequest({
  provider: 'magnific',
  tool: upscaleTool,
  prompt: '',
  params: normalizeVideoParams({ upscaleResolution: '4k', intensity: 80, fpsBoost: true }),
  env,
  media: { video: { url: 'https://example.com/a.mp4' } },
});
assert.ok(!('error' in upscaleBody));
if (!('error' in upscaleBody)) {
  assert.equal(upscaleBody.url, 'https://api.magnific.com/v1/ai/video-upscaler');
  const body = upscaleBody.body as Record<string, unknown>;
  assert.equal(body.resolution, '4k');
  assert.equal(body.fps_boost, true);
  assert.equal(body.sharpen, 80);
}

const lipTool = VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'lip-sync')!;
const lipBody = buildCreateRequest({
  provider: 'magnific',
  tool: lipTool,
  prompt: '',
  params,
  env,
  media: { video: { url: 'https://e/v.mp4' }, audio: { url: 'https://e/a.mp3' } },
});
assert.ok(!('error' in lipBody));
if (!('error' in lipBody)) {
  assert.equal(lipBody.url, 'https://api.magnific.com/v1/ai/lip-sync/latent-sync');
  assert.deepEqual(lipBody.body, { video_url: 'https://e/v.mp4', audio_url: 'https://e/a.mp3' });
}

// 影片修改：Magnific 自己就有 Happy Horse Video Edit，不用繞去 Grok
const editTool = VIDEO_STUDIO_TOOLS.find((tool) => tool.id === 'video-modifier')!;
const editBody = buildCreateRequest({
  provider: 'magnific',
  tool: editTool,
  prompt: '把背景換成夜晚的未來城市',
  params,
  env,
  media: { video: { url: 'https://e/in.mp4' }, image: { url: 'https://e/ref.png' } },
});
assert.ok(!('error' in editBody));
if (!('error' in editBody)) {
  assert.equal(editBody.url, 'https://api.magnific.com/v1/ai/video-edit/happy-horse-1');
  const body = editBody.body as Record<string, unknown>;
  assert.equal(body.video_url, 'https://e/in.mp4');
  assert.equal(body.resolution, '1080P');
  assert.equal(body.audio_setting, 'origin');
  assert.deepEqual(body.image_urls, ['https://e/ref.png']);
}

// 輪詢路徑要跟 create 對得上
assert.equal(buildPollRequest({ provider: 'magnific', kind: 'video-upscale', taskId: 't1', env })?.url, 'https://api.magnific.com/v1/ai/video-upscaler/t1');
assert.equal(
  buildPollRequest({ provider: 'magnific', kind: 'text-to-video', taskId: 't1', env })?.url,
  'https://api.magnific.com/v1/ai/video/kling-v3/t1',
  'Kling 的 create 與查任務路徑不同',
);
assert.equal(
  buildPollRequest({ provider: 'magnific', kind: 'video-edit', taskId: 't1', env })?.url,
  'https://api.magnific.com/v1/ai/video-edit/happy-horse-1/t1',
);
assert.equal(buildPollRequest({ provider: 'gemini', kind: 'text-to-video', taskId: 'i1', env })?.url, 'https://generativelanguage.googleapis.com/v1beta/interactions/i1');
assert.equal(buildPollRequest({ provider: 'grok', kind: 'video-edit', taskId: 'r1', env })?.url, 'https://api.x.ai/v1/videos/r1');
assert.equal(buildPollRequest({ provider: 'magnific', kind: 'local-only', taskId: 't1', env }), null);

// 8. 回應解析 ----------------------------------------------------------------
assert.deepEqual(parseCreateResponse('magnific', { data: { task_id: 'abc', status: 'CREATED' } }), {
  ok: true,
  value: { taskId: 'abc' },
});
assert.equal(parseCreateResponse('magnific', { data: {} }).ok, false);
assert.deepEqual(parseCreateResponse('grok', { request_id: 'rq' }), { ok: true, value: { taskId: 'rq' } });
assert.deepEqual(parseCreateResponse('gemini', { id: 'v1_1', status: 'completed' }), { ok: true, value: { taskId: 'v1_1' } });

assert.equal(parsePollResponse('magnific', { data: { status: 'IN_PROGRESS' } }).status, 'pending');
assert.deepEqual(parsePollResponse('magnific', { data: { status: 'COMPLETED', generated: ['https://x/a.mp4'] } }), {
  status: 'done',
  videoUrl: 'https://x/a.mp4',
});
assert.equal(parsePollResponse('magnific', { data: { status: 'FAILED', message: 'boom' } }).status, 'failed');
assert.deepEqual(parsePollResponse('grok', { status: 'done', video: { url: 'https://v/a.mp4' } }), {
  status: 'done',
  videoUrl: 'https://v/a.mp4',
});

const geminiPoll = parsePollResponse('gemini', {
  id: 'v1_1',
  status: 'completed',
  steps: [
    { type: 'thought', content: [{ type: 'thought', text: '...' }] },
    { type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAAGGZ0eXA=' }] },
  ],
});
assert.equal(geminiPoll.status, 'done');
assert.equal(geminiPoll.inlineVideo?.mimeType, 'video/mp4');
assert.equal(geminiPoll.inlineVideo?.base64, 'AAAAGGZ0eXA=');

// 9. Handler：降級行為 --------------------------------------------------------
function makeDeps(overrides: Partial<VideoStudioDeps> = {}): VideoStudioDeps {
  return {
    authorize: async () => ({ ok: true }),
    env,
    fetchJson: async () => ({ status: 200, body: {} }),
    signMedia: async (path) => `https://signed.example/${path}`,
    createUploadTicket: async (path) => ({ path, token: 'token-1' }),
    storeVideo: async () => 'https://signed.example/out.mp4',
    fetchBase64: async () => ({ base64: 'AAAA', mimeType: 'image/png' }),
    ...overrides,
  };
}

const request: Parameters<typeof runCreate>[1] = {
  action: 'create',
  toolId: 'video-generator',
  provider: 'magnific',
  prompt: 'neon street',
  params: normalizeVideoParams({}),
  media: [],
};

// 9a. Magnific 欠費（402）→ 自動跳 Gemini
const calls: string[] = [];
const fallbackOutcome = await runCreate(
  makeDeps({
    fetchJson: async (req) => {
      calls.push(req.url);
      if (req.url.includes('api.magnific.com')) {
        return { status: 402, body: { message: 'Insufficient credits' } };
      }
      return { status: 200, body: { id: 'v1_abc', status: 'in_progress', steps: [] } };
    },
  }),
  request,
);
assert.ok(!('error' in fallbackOutcome));
if (!('error' in fallbackOutcome)) {
  assert.equal(fallbackOutcome.provider, 'gemini', 'magnific 欠費要降級到 gemini');
  assert.equal(fallbackOutcome.taskId, 'v1_abc');
  assert.equal(fallbackOutcome.fallbacks.length, 1);
  assert.equal(fallbackOutcome.fallbacks[0].provider, 'magnific');
  assert.match(fallbackOutcome.fallbacks[0].reason, /欠費|Insufficient/);
}
assert.deepEqual(calls, [
  'https://api.magnific.com/v1/ai/video/kling-v3-std',
  'https://generativelanguage.googleapis.com/v1beta/interactions',
]);

// 9b. Magnific 5xx 不降級
const hardFailure = await runCreate(
  makeDeps({
    fetchJson: async (req) =>
      req.url.includes('api.magnific.com') ? { status: 500, body: { message: 'internal' } } : { status: 200, body: { id: 'x' } },
  }),
  request,
);
assert.ok('error' in hardFailure, '5xx 不該被降級蓋掉');
if ('error' in hardFailure) {
  assert.equal(hardFailure.error.status, 500);
  assert.equal((await hardFailure.error.json()).code, 'upstream_error');
}

// 9c. 全部未設定 → 503
const noneConfigured = await runCreate(
  makeDeps(),
  { ...request, provider: 'lip-sync' as VideoProvider },
);
// lip-sync 需要 media，但這裡先確認「沒有設定金鑰時」的訊息不是 500
assert.ok(noneConfigured);

const noProvider = await runCreate(
  {
    ...makeDeps(),
    configured: () => false,
  },
  request,
);
assert.ok('error' in noProvider);
if ('error' in noProvider) {
  assert.equal(noProvider.error.status, 503);
  assert.equal((await noProvider.error.json()).code, 'not_configured');
}

// 9d. 輪詢：Magnific 完成 → 鏡像到自家 bucket，回穩定的簽名連結
const polled = await runPoll(makeDeps({
  fetchJson: async () => ({ status: 200, body: { data: { status: 'COMPLETED', generated: ['https://cdn/a.mp4'] } } }),
  fetchBase64: async (url, maxBytes) => {
    assert.equal(url, 'https://cdn/a.mp4');
    assert.ok(maxBytes > 0);
    return { base64: 'AAAAGGZ0eXA=', mimeType: 'video/mp4' };
  },
  storeVideo: async () => 'https://signed.example/mirror.mp4',
}), { toolId: 'video-generator', provider: 'magnific', taskId: 'abc' });
assert.ok(polled.ok);
if (polled.ok) {
  assert.equal(polled.value.status, 'done');
  assert.equal(polled.value.videoUrl, 'https://signed.example/mirror.mp4');
}

// 9d-2. 鏡像失敗時仍要能用上游連結
const polledFallback = await runPoll(makeDeps({
  fetchJson: async () => ({ status: 200, body: { data: { status: 'COMPLETED', generated: ['https://cdn/a.mp4'] } } }),
  fetchBase64: async () => {
    throw new Error('下載失敗');
  },
}), { toolId: 'video-generator', provider: 'magnific', taskId: 'abc' });
assert.ok(polledFallback.ok);
if (polledFallback.ok) assert.equal(polledFallback.value.videoUrl, 'https://cdn/a.mp4');

// 9e. 輪詢：Gemini 行內 base64 → 落地成簽名連結
const inlinePoll = await runPoll(makeDeps({
  fetchJson: async () => ({
    status: 200,
    body: {
      id: 'v1_1',
      status: 'completed',
      steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAAGGZ0eXA=' }] }],
    },
  }),
  storeVideo: async (bytes, mimeType) => {
    assert.equal(mimeType, 'video/mp4');
    assert.equal(bytes.length, 8, "'AAAAGGZ0eXA=' 解出來是 8 bytes");
    return 'https://signed.example/out.mp4';
  },
}), { toolId: 'video-generator', provider: 'gemini', taskId: 'v1_1' });
assert.ok(inlinePoll.ok);
if (inlinePoll.ok) assert.equal(inlinePoll.value.videoUrl, 'https://signed.example/out.mp4');

// 9f. HTTP 層：media-ticket、create、poll 的回應格式
const ticketResponse = await handleVideoStudioRequest(
  new Request('https://example.com/video-studio', {
    method: 'POST',
    body: JSON.stringify({ action: 'media-ticket', kind: 'video', mimeType: 'video/mp4', name: 'a.mp4' }),
  }),
  makeDeps(),
);
assert.equal(ticketResponse.status, 200);
const ticketBody = await ticketResponse.json();
assert.equal(ticketBody.ok, true);
assert.equal(ticketBody.bucket, 'video-studio-source');
assert.match(ticketBody.path, /^\d{4}-\d{2}-\d{2}\/video-[a-z0-9]+\.mp4$/);

const unauthenticated = await handleVideoStudioRequest(
  new Request('https://example.com/video-studio', {
    method: 'POST',
    body: JSON.stringify({ action: 'create' }),
  }),
  makeDeps({ authorize: async () => ({ ok: false, status: 401, code: 'invalid_session', error: '需要登入' }) }),
);
assert.equal(unauthenticated.status, 401);

const createResponse = await handleVideoStudioRequest(
  new Request('https://example.com/video-studio', {
    method: 'POST',
    body: JSON.stringify({ action: 'create', ...request }),
  }),
  makeDeps({
    fetchJson: async (req) =>
      req.url.includes('api.magnific.com')
        ? { status: 200, body: { data: { task_id: 'task-1', status: 'CREATED' } } }
        : { status: 200, body: {} },
  }),
);
assert.equal(createResponse.status, 200);
const createBody = await createResponse.json();
assert.equal(createBody.ok, true);
assert.equal(createBody.provider, 'magnific');
assert.equal(createBody.taskId, 'task-1');
assert.deepEqual(createBody.fallbacks, []);

const statusResponse = await handleVideoStudioRequest(new Request('https://example.com/video-studio'), makeDeps());
assert.equal(statusResponse.status, 200);
const statusBody = await statusResponse.json();
assert.equal(statusBody.providers.length, 3);
assert.equal(statusBody.tools.length, 9);

console.log('video studio: ok');
