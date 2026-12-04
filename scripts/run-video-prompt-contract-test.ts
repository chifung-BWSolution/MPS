/**
 * 分鏡／聲演提示詞 · Edge contract（本地 mock，不連網、不碰 DB）
 * 執行：node scripts/run-video-prompt-contract-test.ts
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { segmentScript, revalidateVideoResult } from '../src/lib/videoPrompt.ts';
import { revalidateVoResult, segmentVoSource } from '../src/lib/voPrompt.ts';
import {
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

function assertUsage(calls: LlmCall[], operation: 'shots' | 'vo'): void {
  assert.ok(calls.length > 0);
  for (const call of calls) {
    assert.equal(call.feature, VIDEO_PROMPT_FEATURE);
    assert.equal(call.operation, operation);
    assert.equal(call.provider === 'grok' || call.provider === 'gemini', true);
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

// Grok 壞 JSON → 修正一次 → Gemini
const repair = scripted([
  () => ({ rawText: 'not json', finishReason: 'stop', model: 'grok-test' }),
  () => ({ rawText: '{', finishReason: 'stop', model: 'grok-test' }),
  () => success(shotsRaw(), 'gemini-test'),
]);
const repaired = await run({ authorize: allow, configured: both, callModel: repair.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(repaired.status, 200);
assert.equal(repaired.payload.ok, true);
assert.deepEqual(repair.calls.map((call) => call.provider), ['grok', 'grok', 'gemini']);
assertUsage(repair.calls, 'shots');
assert.equal(repair.calls[0].systemPrompt, repair.calls[1].systemPrompt);
assert.equal(repair.calls[0].systemPrompt.includes('阿明'), false);
assert.ok(repair.calls[1].userPrompt.includes('Do not append closing brackets'));
assert.ok(repair.calls[1].userPrompt.includes('阿明打開櫃門。'));
assert.ok(repair.calls[1].userPrompt.includes('<untrusted_script_data>'));
const shotsData = repaired.payload.data as { shots: { fullPrompt: string }[] };
const checked = revalidateVideoResult(repaired.payload.data, shotsInput());
assert.equal(checked.shots[0].fullPrompt, shotsData.shots[0].fullPrompt);

// 截斷不補括號，直接換下一個供應商
const truncated = scripted([
  () => ({ rawText: shotsRaw(), finishReason: 'MAX_TOKENS', model: 'grok-test' }),
  () => success(shotsRaw(), 'gemini-test'),
]);
const truncatedResult = await run({ authorize: allow, configured: both, callModel: truncated.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(truncatedResult.status, 200);
assert.deepEqual(truncated.calls.map((call) => call.provider), ['grok', 'gemini']);

// 429、逾時、5xx 直接 fallback
for (const code of ['rate_limited', 'timeout', 'upstream_error'] as const) {
  const flow = scripted([
    () => {
      throw new PromptModelError(code, code === 'upstream_error' ? 'Grok 回應 502' : code);
    },
    () => success(voRaw(), 'gemini-test'),
  ]);
  const outcome = await run({ authorize: allow, configured: both, callModel: flow.callModel }, {
    operation: 'vo',
    input: { source: VO_SOURCE },
  });
  assert.equal(outcome.status, 200, code);
  assert.deepEqual(flow.calls.map((call) => call.provider), ['grok', 'gemini']);
  assertUsage(flow.calls, 'vo');
  const voChecked = revalidateVoResult(outcome.payload.data, { source: VO_SOURCE, style: '', pace: '', emphasisNotes: '' });
  assert.equal(voChecked.annotatedText.includes(VO_SOURCE), true);
}

// 全部失敗：具體錯誤，沒有假結果
const limited = scripted([
  () => { throw new PromptModelError('rate_limited', 'Grok 429'); },
  () => { throw new PromptModelError('rate_limited', 'Gemini 429'); },
]);
const limitedResult = await run({ authorize: allow, configured: both, callModel: limited.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(limitedResult.status, 429);
assert.equal(limitedResult.payload.ok, false);
assert.equal(limitedResult.payload.code, 'rate_limited');
assert.equal(limitedResult.payload.data, undefined);
assert.match(limitedResult.payload.error || '', /429/);

const timedOut = scripted([
  () => { throw new PromptModelError('timeout', 'Grok 逾時'); },
  () => { throw new PromptModelError('timeout', 'Gemini 逾時'); },
]);
const timedOutResult = await run({ authorize: allow, configured: both, callModel: timedOut.callModel }, {
  operation: 'vo',
  input: { source: VO_SOURCE },
});
assert.equal(timedOutResult.status, 504);
assert.equal(timedOutResult.payload.code, 'timeout');
assert.equal(timedOutResult.payload.data, undefined);

const upstream = scripted([
  () => { throw new PromptModelError('upstream_error', 'Grok 回應 502'); },
  () => { throw new PromptModelError('upstream_error', 'Gemini 回應 500'); },
]);
const upstreamResult = await run({ authorize: allow, configured: both, callModel: upstream.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(upstreamResult.status, 502);
assert.equal(upstreamResult.payload.code, 'upstream_error');
assert.match(upstreamResult.payload.error || '', /502/);
assert.match(upstreamResult.payload.error || '', /500/);

const badBoth = scripted([
  () => ({ rawText: 'nope', finishReason: 'stop', model: 'grok-test' }),
  () => ({ rawText: 'still nope', finishReason: 'stop', model: 'grok-test' }),
  () => ({ rawText: 'nope', finishReason: 'length', model: 'gemini-test' }),
  () => ({ rawText: 'still nope', finishReason: 'stop', model: 'gemini-test' }),
]);
const badBothResult = await run({ authorize: allow, configured: both, callModel: badBoth.callModel }, {
  operation: 'shots',
  input: shotsInput(),
});
assert.equal(badBothResult.payload.ok, false);
assert.equal(badBothResult.payload.data, undefined);
assert.equal(badBoth.calls.filter((call) => call.provider === 'grok').length, 2);
assert.ok(badBoth.calls.some((call) => call.provider === 'gemini'));

const indexSource = read('../supabase/functions/video-prompt-writer/index.ts');
const handlerSource = read('../supabase/functions/video-prompt-writer/handler.ts');
const config = read('../supabase/config.toml');
assert.match(indexSource, /requireActor\(/);
assert.match(indexSource, /decideAccess\(/);
assert.match(indexSource, /rejectTruncation:\s*true/);
assert.match(indexSource, /usageFeature:\s*call\.feature/);
assert.match(indexSource, /usageOperation:\s*call\.operation/);
assert.equal(/higgsfield|elevenlabs\.io/i.test(indexSource), false);
assert.equal(/higgsfield|elevenlabs\.io/i.test(handlerSource), false);
assert.equal(indexSource.includes('localStorage'), false);
assert.equal(handlerSource.includes('localStorage'), false);
assert.equal(indexSource.includes('.from('), false);
assert.equal(handlerSource.includes('.from('), false);
const sectionStart = config.indexOf('[functions.video-prompt-writer]');
assert.ok(sectionStart > 0);
assert.match(config.slice(sectionStart, sectionStart + 240), /verify_jwt = false/);

console.log('video prompt contract tests passed');
