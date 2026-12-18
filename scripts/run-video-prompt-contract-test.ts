/**
 * 分鏡／聲演提示詞 · Edge contract（本地 mock，不連網、不碰 DB）
 * 執行：node scripts/run-video-prompt-contract-test.ts
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { segmentScript, revalidateVideoResult } from '../src/lib/videoPrompt.ts';
import {
  computeRecommendedShotCount,
  distributeShotSeconds,
  type StoryboardInput,
} from '../src/lib/storyboardPrompt.ts';
import { revalidateVoResult, segmentVoSource } from '../src/lib/voPrompt.ts';
import {
  PROMPT_PROVIDER_ORDER,
  TOTAL_BUDGET_MS,
  VIDEO_PROMPT_FEATURE,
  decideAccess,
  handleVideoPromptRequest,
  PromptModelError,
  type LlmCall,
  type LlmRaw,
  type VideoPromptDeps,
} from '../supabase/functions/video-prompt-writer/handler.ts';

const SCRIPT = '阿明打開櫃門。阿明拿起杯子。';
const VO_SOURCE = '今朝落雨。真係。';

function read(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8');
}

function post(body: unknown): Request {
  return new Request('https://mps.test/functions/v1/video-prompt-writer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const allow: VideoPromptDeps['authorize'] = async () => ({ ok: true });
const both = () => ({ grok: true, gemini: true });
const allThree = () => ({ grok: true, gemini: true, deepseek: true });
const geminiOnly = () => ({ grok: false, gemini: true });

function shotsInput() {
  return {
    script: SCRIPT,
    title: '',
    durationSeconds: 30,
    shotCount: null,
    aspectRatio: '16:9',
    visualStyle: '寫實攝影',
    lockedRequirements: '',
  };
}

function shotsRaw(): string {
  const segments = segmentScript(SCRIPT);
  const handoff = {
    position: 'at the cabinet',
    posture: 'standing',
    gaze: 'toward the mug',
    propState: 'mug in hand',
  };
  const shot = (shotNumber: number, id: string, action: string) => ({
    shotNumber,
    summaryZh: shotNumber === 1 ? '阿明打開櫃門' : '阿明拿起杯子',
    sourceSegmentIds: [id],
    durationSeconds: 15,
    characterIds: ['char-1'],
    sceneId: 'scene-1',
    propIds: ['prop-1'],
    shotSize: 'medium shot',
    angle: 'eye level',
    cameraMove: 'slow push in',
    composition: 'subject on the left third',
    primaryAction: action,
    startState: 'standing at the closed cabinet',
    endState: 'holding the mug',
    eyeline: 'toward the mug',
    screenDirection: 'facing left',
    axis: 'camera stays on the window side',
    transition: 'cut',
    handoffStart: handoff,
    handoffEnd: handoff,
    visualAssumptions: [],
  });
  return JSON.stringify({
    summaryZh: '阿明在廚房拿杯子。',
    bible: {
      style: { id: 'style-1', description: 'Warm realistic light in a small Hong Kong kitchen.' },
      characters: [{
        id: 'char-1',
        name: 'Ming',
        appearance: '30-year-old man with short black hair',
        costume: 'grey cotton t-shirt',
        defaultProps: 'none',
      }],
      scenes: [{
        id: 'scene-1',
        layout: 'narrow kitchen with the window on the left',
        timeOfDay: 'early morning',
        lighting: 'soft window light',
        space: 'tight galley kitchen',
      }],
      props: [{ id: 'prop-1', description: 'white ceramic coffee mug' }],
    },
    shots: [
      shot(1, segments[0].id, 'opens the cabinet'),
      shot(2, segments[1].id, 'lifts the mug'),
    ],
  });
}

function voRaw(): string {
  const segments = segmentVoSource(VO_SOURCE);
  return JSON.stringify({
    notesZh: '保持原句。',
    segments: [
      { id: segments[0].id, before: ['[sad]'], after: [], noteZh: '稍沉' },
      { id: segments[1].id, before: [], after: ['[sighs]'], noteZh: '輕嘆' },
    ],
  });
}

function success(raw: string, model: string): LlmRaw {
  return { rawText: raw, finishReason: 'stop', model };
}

async function run(deps: Partial<VideoPromptDeps> & Pick<VideoPromptDeps, 'callModel' | 'authorize' | 'configured'>, body: unknown) {
  const response = await handleVideoPromptRequest(post(body), deps);
  const payload = await response.json() as { ok?: boolean; data?: Record<string, unknown>; code?: string; error?: string };
  return { status: response.status, payload };
}

function scripted(steps: Array<(call: LlmCall) => LlmRaw>) {
  const calls: LlmCall[] = [];
  return {
    calls,
    async callModel(call: LlmCall): Promise<LlmRaw> {
      calls.push(call);
      const next = steps.shift();
      if (!next) throw new PromptModelError('upstream_error', '沒有下一個回應');
      return next(call);
    },
  };
}

function assertUsage(calls: LlmCall[], operation: LlmCall['operation']): void {
  assert.ok(calls.length > 0);
  for (const call of calls) {
    assert.equal(call.feature, VIDEO_PROMPT_FEATURE);
    assert.equal(call.operation, operation);
    assert.equal(
      call.provider === 'grok' || call.provider === 'gemini' || call.provider === 'deepseek',
      true,
    );
  }
}

// 登入守門：無 token、無效 token、anon key 都不算登入
assert.equal(decideAccess({ token: '', anonKey: 'anon', actor: null, actorRejected: true }).ok, false);
assert.equal(
  decideAccess({ token: 'bad', anonKey: 'anon', actor: null, actorRejected: true }).ok,
  false,
);
const anon = decideAccess({
  token: 'anon',
  anonKey: 'anon',
  actor: { kind: 'user', authUserId: 'user-1' },
  actorRejected: false,
});
assert.equal(anon.ok, false);
if (!anon.ok) assert.match(anon.error, /anon key/);
assert.equal(
  decideAccess({
    token: 'user-token',
    anonKey: 'anon',
    actor: { kind: 'user', authUserId: null },
    actorRejected: false,
  }).ok,
  false,
);
assert.equal(
  decideAccess({
    token: 'user-token',
    anonKey: 'anon',
    actor: { kind: 'user', authUserId: 'user-1' },
    actorRejected: false,
  }).ok,
  true,
);

const deniedCalls: LlmCall[] = [];
const denied = await run({
  authorize: async () => anon,
  configured: both,
  callModel: async (call) => {
    deniedCalls.push(call);
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'shots', input: shotsInput() });
assert.equal(denied.status, 401);
assert.equal(deniedCalls.length, 0);

const missingToken = await run({
  authorize: async () => decideAccess({ token: '', anonKey: 'anon', actor: null, actorRejected: true }),
  configured: both,
  callModel: async () => {
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'vo', input: { source: VO_SOURCE } });
assert.equal(missingToken.status, 401);

// 兩種 operation 都先驗證輸入，失敗不呼叫模型
let modelCalls = 0;
const invalidShots = await run({
  authorize: allow,
  configured: both,
  callModel: async () => {
    modelCalls += 1;
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'shots', input: { script: '   ', durationSeconds: 4, shotCount: 99, aspectRatio: '2:1' } });
assert.equal(invalidShots.status, 400);
assert.equal(invalidShots.payload.code, 'invalid_input');
const invalidVo = await run({
  authorize: allow,
  configured: both,
  callModel: async () => {
    modelCalls += 1;
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'vo', input: { source: ' \n' } });
assert.equal(invalidVo.status, 400);
assert.equal(modelCalls, 0);

const unconfigured = await run({
  authorize: allow,
  configured: () => ({ grok: false, gemini: false }),
  callModel: async () => {
    modelCalls += 1;
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'shots', input: shotsInput() });
assert.equal(unconfigured.status, 503);
assert.equal(unconfigured.payload.code, 'llm_not_configured');
assert.equal(modelCalls, 0);

// Gemini 4 壞 JSON → 同一模型修正一次
const repair = scripted([
  () => ({ rawText: 'not json', finishReason: 'stop', model: 'gemini-4-hydrogen' }),
  () => success(shotsRaw(), 'gemini-4-hydrogen'),
]);
const repaired = await run({ authorize: allow, configured: both, callModel: repair.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(repaired.status, 200);
assert.equal(repaired.payload.ok, true);
assert.deepEqual(repair.calls.map((call) => call.provider), ['grok', 'grok']);
assertUsage(repair.calls, 'shots');
assert.equal(repair.calls[0].systemPrompt, repair.calls[1].systemPrompt);
assert.equal(repair.calls[0].systemPrompt.includes('阿明'), false);
assert.ok(repair.calls[1].userPrompt.includes('Do not append closing brackets'));
assert.ok(repair.calls[1].userPrompt.includes('阿明打開櫃門。'));
assert.ok(repair.calls[1].userPrompt.includes('<untrusted_script_data>'));
const shotsData = repaired.payload.data as { shots: { fullPrompt: string }[] };
const checked = revalidateVideoResult(repaired.payload.data, shotsInput());
assert.equal(checked.shots[0].fullPrompt, shotsData.shots[0].fullPrompt);

// 截斷不補括號，也不改叫其他模型
const truncated = scripted([
  () => ({ rawText: shotsRaw(), finishReason: 'MAX_TOKENS', model: 'gemini-4-hydrogen' }),
  () => success(shotsRaw(), 'gemini-4-hydrogen'),
]);
const truncatedResult = await run({ authorize: allow, configured: both, callModel: truncated.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(truncatedResult.payload.ok, false);
assert.equal(truncatedResult.payload.data, undefined);
assert.deepEqual(truncated.calls.map((call) => call.provider), ['grok']);

// Grok 429／逾時 直接改叫 Gemini，成功就採用備援結果
for (const code of ['rate_limited', 'timeout'] as const) {
  const flow = scripted([
    () => {
      throw new PromptModelError(code, code);
    },
    () => success(voRaw(), 'gemini-4-hydrogen'),
  ]);
  const outcome = await run({ authorize: allow, configured: both, callModel: flow.callModel }, {
    operation: 'vo',
    input: { source: VO_SOURCE },
  });
  assert.equal(outcome.payload.ok, true, code);
  assert.equal((outcome.payload.data as { provider?: string }).provider, 'gemini', code);
  assert.deepEqual(flow.calls.map((call) => call.provider), ['grok', 'gemini']);
}

// 供應商瞬時 5xx：先原地重試同一個供應商一次，成功就唔會浪費整條請求
const upstreamRetry = scripted([
  () => { throw new PromptModelError('upstream_error', 'Grok 回應 500：Internal error during token generation'); },
  () => success(voRaw(), 'grok-4.5'),
]);
const upstreamRetried = await run({ authorize: allow, configured: both, callModel: upstreamRetry.callModel }, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(upstreamRetried.payload.ok, true);
assert.equal((upstreamRetried.payload.data as { provider?: string }).provider, 'grok');
assert.deepEqual(upstreamRetry.calls.map((call) => call.provider), ['grok', 'grok']);

// 同一個供應商連續兩次 5xx 才換下一個
const upstreamTwice = scripted([
  () => { throw new PromptModelError('upstream_error', 'Grok 回應 500'); },
  () => { throw new PromptModelError('upstream_error', 'Grok 回應 500'); },
  () => success(voRaw(), 'gemini-4-hydrogen'),
]);
const upstreamTwiceResult = await run({ authorize: allow, configured: both, callModel: upstreamTwice.callModel }, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(upstreamTwiceResult.payload.ok, true);
assert.equal((upstreamTwiceResult.payload.data as { provider?: string }).provider, 'gemini');
assert.deepEqual(upstreamTwice.calls.map((call) => call.provider), ['grok', 'grok', 'gemini']);

// Grok 是第一棒：成功就唔會再叫 DeepSeek／Gemini；三個工具共用同一條鏈
assert.equal(PROMPT_PROVIDER_ORDER[0], 'grok');
// reasoning tokens 也計入 max_tokens；總預算要夠第一棒跑完再留時間接手。
assert.equal(TOTAL_BUDGET_MS, 140_000);
const grokFirst = scripted([
  () => success(voRaw(), 'grok-4.5'),
]);
const grokFirstResult = await run({
  authorize: allow,
  configured: allThree,
  callModel: grokFirst.callModel,
}, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(grokFirstResult.status, 200);
assert.equal((grokFirstResult.payload.data as { provider?: string }).provider, 'grok');
assert.deepEqual(grokFirst.calls.map((call) => call.provider), ['grok']);
assert.equal(grokFirst.calls[0].maxOutputTokens, 16_384);
// Grok 優先：第一棒要有 75 秒，長分鏡不會被自己的上限切斷。
assert.equal(grokFirst.calls[0].timeoutMs, 75_000);

// Grok 帳務失效 → DeepSeek 接手；失效的供應商會被標記冷卻
const billingFallback = scripted([
  () => { throw new PromptModelError('billing_required', 'Grok 402'); },
  () => success(voRaw(), 'deepseek-v4.1-flash'),
]);
const markedProviders: string[] = [];
const billingFellBack = await run({
  authorize: allow,
  configured: allThree,
  markProviderUnavailable: (provider) => { markedProviders.push(provider); },
  callModel: billingFallback.callModel,
}, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(billingFellBack.status, 200);
assert.equal((billingFellBack.payload.data as { provider?: string }).provider, 'deepseek');
assert.deepEqual(billingFallback.calls.map((call) => call.provider), ['grok', 'deepseek']);
assert.deepEqual(markedProviders, ['grok']);
// 前端 revalidate 也要接受 deepseek，否則生成成功卻被當成壞回應。
assert.equal(revalidateVoResult(billingFellBack.payload.data, { source: VO_SOURCE }).provider, 'deepseek');

// 冷卻中的供應商直接跳過，不會每次都白打一次必敗呼叫
const cooledFlow = scripted([
  () => { throw new PromptModelError('timeout', 'Grok 逾時'); },
  () => success(voRaw(), 'deepseek-v4.1-flash'),
]);
const cooledResult = await run({
  authorize: allow,
  configured: allThree,
  isCoolingDown: (provider) => provider === 'gemini',
  callModel: cooledFlow.callModel,
}, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(cooledResult.status, 200);
assert.deepEqual(cooledFlow.calls.map((call) => call.provider), ['grok', 'deepseek']);

// 三個供應商都被冷卻：誠實回 503，不要假裝在生成
let cooledCalls = 0;
const allCooled = await run({
  authorize: allow,
  configured: allThree,
  isCoolingDown: () => true,
  callModel: async () => {
    cooledCalls += 1;
    throw new PromptModelError('timeout', '不應呼叫模型');
  },
}, { operation: 'shots', input: shotsInput() });
assert.equal(allCooled.status, 503);
assert.equal(allCooled.payload.code, 'llm_unavailable');
assert.equal(cooledCalls, 0);

// 全部都是帳務／金鑰問題：回 402 billing_required，不給「再試一次」的假希望
const allBilling = scripted([
  () => { throw new PromptModelError('auth_invalid', 'Grok API key 無效'); },
  () => { throw new PromptModelError('billing_required', 'DeepSeek 402'); },
  () => { throw new PromptModelError('billing_required', 'Gemini 402'); },
]);
const allBillingResult = await run({
  authorize: allow,
  configured: allThree,
  callModel: allBilling.callModel,
}, { operation: 'shots', input: shotsInput() });
assert.equal(allBillingResult.status, 402);
assert.equal(allBillingResult.payload.code, 'billing_required');
assert.equal(allBillingResult.payload.data, undefined);
assert.deepEqual(allBilling.calls.map((call) => call.provider), ['grok', 'deepseek', 'gemini']);
assert.match(allBillingResult.payload.error || '', /402|失效/);

// 全部失敗：具體錯誤，沒有假結果
const limited = scripted([
  () => { throw new PromptModelError('rate_limited', 'Gemini 429'); },
]);
const limitedResult = await run({ authorize: allow, configured: geminiOnly, callModel: limited.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(limitedResult.status, 429);
assert.equal(limitedResult.payload.ok, false);
assert.equal(limitedResult.payload.code, 'rate_limited');
assert.equal(limitedResult.payload.data, undefined);
assert.match(limitedResult.payload.error || '', /429/);

const timedOut = scripted([
  () => { throw new PromptModelError('timeout', 'Gemini 逾時'); },
]);
const timedOutResult = await run({ authorize: allow, configured: geminiOnly, callModel: timedOut.callModel }, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(timedOutResult.status, 504);
assert.equal(timedOutResult.payload.code, 'timeout');
assert.equal(timedOutResult.payload.data, undefined);

const upstream = scripted([
  () => { throw new PromptModelError('upstream_error', 'Gemini 回應 502'); },
  () => { throw new PromptModelError('upstream_error', 'Gemini 回應 502'); },
]);
const upstreamResult = await run({ authorize: allow, configured: geminiOnly, callModel: upstream.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(upstreamResult.status, 502);
assert.equal(upstreamResult.payload.code, 'upstream_error');
assert.match(upstreamResult.payload.error || '', /502/);
assert.deepEqual(upstream.calls.map((call) => call.provider), ['gemini', 'gemini']);

const badBoth = scripted([
  () => ({ rawText: 'nope', finishReason: 'stop', model: 'gemini-4-hydrogen' }),
  () => ({ rawText: 'still nope', finishReason: 'stop', model: 'gemini-4-hydrogen' }),
]);
const badBothResult = await run({ authorize: allow, configured: geminiOnly, callModel: badBoth.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(badBothResult.payload.ok, false);
assert.equal(badBothResult.payload.data, undefined);
assert.deepEqual(badBoth.calls.map((call) => call.provider), ['gemini', 'gemini']);

const indexSource = read('../supabase/functions/video-prompt-writer/index.ts');
const handlerSource = read('../supabase/functions/video-prompt-writer/handler.ts');
const config = read('../supabase/config.toml');
assert.match(indexSource, /requireActor\(/);
assert.match(indexSource, /decideAccess\(/);
assert.match(indexSource, /rejectTruncation:\s*true/);
assert.match(indexSource, /usageFeature:\s*call\.feature/);
assert.match(indexSource, /usageOperation:\s*call\.operation/);
assert.match(indexSource, /LATEST_GEMINI_MODEL/);
assert.match(indexSource, /LATEST_GROK_MODEL/);
assert.match(indexSource, /callGrokText/);
assert.match(indexSource, /resolveGrokModel/);
assert.match(indexSource, /XAI_API_KEY/);
assert.match(indexSource, /call\.provider === "grok"/);
assert.match(indexSource, /callDeepSeekText/);
assert.match(indexSource, /opencodeApiKey/);
assert.match(handlerSource, /PROMPT_PROVIDER_ORDER/);
assert.match(handlerSource, /"deepseek"/);
assert.equal(handlerSource.includes('["gemini"]'), false);
assert.equal(/higgsfield|elevenlabs\.io/i.test(indexSource), false);
assert.equal(/higgsfield|elevenlabs\.io/i.test(handlerSource), false);
assert.equal(indexSource.includes('localStorage'), false);
assert.equal(handlerSource.includes('localStorage'), false);
assert.equal(indexSource.includes('.from('), false);
assert.equal(handlerSource.includes('.from('), false);
const sectionStart = config.indexOf('[functions.video-prompt-writer]');
assert.ok(sectionStart > 0);
assert.match(config.slice(sectionStart, sectionStart + 240), /verify_jwt = false/);

function storyboardInput(): StoryboardInput {
  return {
    brief: '幫中環新開的手工威士忌酒吧拍一條宣傳短片，放工白領推門入內後放鬆下來。',
    extraRequirements: '',
    narrativeType: 'commercial',
    durationSeconds: 30,
    aspectRatio: '9:16',
    pacing: 'standard',
    sceneCountMode: 'few',
    characterMode: 'single',
    moodPreset: 'hk_neon_night',
  };
}

function storyboardRaw(): string {
  const input = storyboardInput();
  const count = computeRecommendedShotCount(input.durationSeconds, input.pacing);
  const durations = distributeShotSeconds(input.durationSeconds, count);
  const scenes = [
    { name: '雨夜中環石板街', environmentAndLighting: '雨夜霓虹倒映在濕滑石板，色溫偏冷。' },
    { name: '暖光木質吧台', environmentAndLighting: '暖黃燈光打在木質吧台與玻璃杯上。' },
  ];
  return JSON.stringify({
    title: '放工後的微醺時刻',
    logline: '白領推門進入酒吧，由疲憊轉為放鬆。',
    characters: [{ name: '阿嵐', appearanceAndCostume: '三十歲男白領，深灰西裝，領帶鬆開。' }],
    scenes,
    shots: durations.map((durationSeconds, index) => ({
      shotNumber: index + 1,
      durationSeconds,
      sceneName: scenes[index % scenes.length].name,
      characterNames: ['阿嵐'],
      shotSize: index === 0 ? '特寫' : '近景',
      cameraMove: index % 2 === 0 ? '緩慢推近' : '固定鏡頭',
      visualDescription: '雨夜中環石板街的霓虹倒映在濕地上，阿嵐推開透出暖黃燈光的木門。',
    })),
  });
}

function rewriteInput() {
  const input = storyboardInput();
  return {
    ...input,
    characters: [{ name: '阿嵐', appearanceAndCostume: '三十歲男白領，深灰西裝，領帶鬆開。' }],
    scenes: [
      { name: '雨夜中環石板街', environmentAndLighting: '雨夜霓虹倒映在濕滑石板，色溫偏冷。' },
      { name: '暖光木質吧台', environmentAndLighting: '暖黃燈光打在木質吧台與玻璃杯上。' },
    ],
    previousShot: null,
    currentShot: {
      shotNumber: 2,
      durationSeconds: 6,
      sceneName: '暖光木質吧台',
      characterNames: ['阿嵐'],
      shotSize: '近景',
      cameraMove: '固定鏡頭',
      visualDescription: '阿嵐站在暖光木質吧台前，看著杯中的琥珀色酒液。',
    },
    nextShot: {
      shotNumber: 3,
      durationSeconds: 6,
      sceneName: '暖光木質吧台',
      characterNames: ['阿嵐'],
      shotSize: '特寫',
      cameraMove: '緩慢推近',
      visualDescription: '阿嵐舉起酒杯，暖黃燈光落在他鬆開的領帶上。',
    },
    instruction: '改為特寫推門的手與門縫暖光',
  };
}

const storyboardDeniedCalls: LlmCall[] = [];
const storyboardDenied = await run({
  authorize: async () => anon,
  configured: both,
  callModel: async (call) => {
    storyboardDeniedCalls.push(call);
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'storyboard', input: storyboardInput() });
assert.equal(storyboardDenied.status, 401);
assert.equal(storyboardDeniedCalls.length, 0);

let storyboardModelCalls = 0;
const invalidStoryboard = await run({
  authorize: allow,
  configured: both,
  callModel: async () => {
    storyboardModelCalls += 1;
    throw new PromptModelError('upstream_error', '不應呼叫模型');
  },
}, { operation: 'storyboard', input: { brief: '太短' } });
assert.equal(invalidStoryboard.status, 400);
assert.equal(storyboardModelCalls, 0);

const storyboardOk = scripted([
  () => success(storyboardRaw(), 'grok-4.5'),
]);
const storyboardResult = await run({ authorize: allow, configured: both, callModel: storyboardOk.callModel }, {
  operation: 'storyboard',
  input: storyboardInput(),
});
assert.equal(storyboardResult.status, 200);
assert.equal(storyboardResult.payload.ok, true);
assert.equal((storyboardResult.payload.data as { provider?: string; model?: string; shots?: unknown[] }).provider, 'grok');
assert.equal((storyboardResult.payload.data as { model?: string }).model, 'grok-4.5');
assert.equal((storyboardResult.payload.data as { shots?: unknown[] }).shots?.length, computeRecommendedShotCount(30, 'standard'));
assert.deepEqual(storyboardOk.calls.map((call) => call.provider), ['grok']);
assertUsage(storyboardOk.calls, 'storyboard');

const storyboardRepair = scripted([
  () => ({ rawText: 'not json', finishReason: 'stop', model: 'grok-4.5' }),
  () => success(storyboardRaw(), 'grok-4.5'),
]);
const storyboardRepaired = await run({ authorize: allow, configured: both, callModel: storyboardRepair.callModel }, {
  operation: 'storyboard',
  input: storyboardInput(),
});
assert.equal(storyboardRepaired.status, 200);
assert.deepEqual(storyboardRepair.calls.map((call) => call.provider), ['grok', 'grok']);
assert.match(storyboardRepair.calls[1].userPrompt, /檢查失敗原因/);

const storyboardFallback = scripted([
  () => { throw new PromptModelError('rate_limited', 'Grok 429'); },
  () => success(storyboardRaw(), 'gemini-4-hydrogen'),
]);
const storyboardFellBack = await run({ authorize: allow, configured: both, callModel: storyboardFallback.callModel }, {
  operation: 'storyboard',
  input: storyboardInput(),
});
assert.equal(storyboardFellBack.status, 200);
assert.equal((storyboardFellBack.payload.data as { provider?: string }).provider, 'gemini');
assert.deepEqual(storyboardFallback.calls.map((call) => call.provider), ['grok', 'gemini']);

const rewriteRaw = JSON.stringify({
  sceneName: '暖光木質吧台',
  characterNames: ['阿嵐'],
  shotSize: '特寫',
  cameraMove: '緩慢推近',
  visualDescription: '暖黃燈光下，阿嵐的手推開木門，門縫透出琥珀色反光。',
});
const rewriteOk = scripted([
  () => success(rewriteRaw, 'grok-4.5'),
]);
const rewriteResult = await run({ authorize: allow, configured: both, callModel: rewriteOk.callModel }, {
  operation: 'storyboard_shot_rewrite',
  input: rewriteInput(),
});
assert.equal(rewriteResult.status, 200);
assert.equal(rewriteOk.calls[0].maxOutputTokens, 4_096);
assert.equal(rewriteOk.calls[0].operation, 'storyboard_shot_rewrite');
assert.match(String((rewriteResult.payload.data as { visualDescription?: string }).visualDescription), /門縫/);
assert.equal((rewriteResult.payload.data as { durationSeconds?: number }).durationSeconds, undefined);
assertUsage(rewriteOk.calls, 'storyboard_shot_rewrite');

const rewriteRepair = scripted([
  () => ({ rawText: '{"sceneName":"不存在"}', finishReason: 'stop', model: 'grok-4.5' }),
  () => success(rewriteRaw, 'grok-4.5'),
]);
const rewriteRepaired = await run({ authorize: allow, configured: both, callModel: rewriteRepair.callModel }, {
  operation: 'storyboard_shot_rewrite',
  input: rewriteInput(),
});
assert.equal(rewriteRepaired.status, 200);
assert.deepEqual(rewriteRepair.calls.map((call) => call.provider), ['grok', 'grok']);

console.log('video prompt contract tests passed');
