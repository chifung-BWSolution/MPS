/**
 * AI 圖片精修台 · 純函式與 Edge 契約自測
 * 執行：node scripts/run-image-studio-test.ts
 *
 * 這一支要守住三件事：
 * 1. 七個模式都能組出指令，指令不會漏掉使用者寫的內容。
 * 2. 綠幕去背的像素數學正確（同色要不變、主體要留、邊緣要去綠）。
 * 3. Edge Function 的請求驗證與回應格式，前端可以直接依賴。
 */

import assert from 'node:assert/strict';

import {
  CHROMA_KEY_HEX,
  DEFAULT_IMAGE_STUDIO_PARAMS,
  IMAGE_STUDIO_MODES,
  buildImageStudioInstruction,
  buildProviderChain,
  describeTargetSize,
  isFallbackWorthy,
  isImageStudioMode,
  normalizeParams,
  providerSupportsMode,
  resolveAspectRatio,
  upscaleTargetSize,
  type ImageProvider,
} from '../src/lib/imageStudio.ts';
import { isChromaKeyUsable, keyOutChroma, parseHexColor } from '../src/lib/chromaKey.ts';
import {
  decideAccess,
  handleImageStudioRequest,
  parseImageStudioRequest,
  prepareCall,
  type ImageStudioDeps,
} from '../supabase/functions/image-studio/handler.ts';

// 1. 模式表 -------------------------------------------------------------------
assert.deepEqual([...IMAGE_STUDIO_MODES], [
  'remove-bg', 'edit', 'upscale', 'relight', 'style', 'skin', 'compose',
]);
assert.equal(isImageStudioMode('remove-bg'), true);
assert.equal(isImageStudioMode('sharpen'), false);
assert.equal(isImageStudioMode(null), false);

// 2. 參數清洗：越界值要夾回，非法值退回預設 -----------------------------------
const cleaned = normalizeParams({
  bgOption: 'nonsense',
  bgColor: 'red',
  denoiseStrength: 999,
  scale: 3,
  creativity: -50,
  ratio: '4:7',
  resolution: '8k',
});
assert.equal(cleaned.bgOption, DEFAULT_IMAGE_STUDIO_PARAMS.bgOption);
assert.equal(cleaned.bgColor, DEFAULT_IMAGE_STUDIO_PARAMS.bgColor);
assert.equal(cleaned.denoiseStrength, 100, '重繪強度要夾在上限');
assert.equal(cleaned.scale, DEFAULT_IMAGE_STUDIO_PARAMS.scale, '不支援的倍率退回預設');
assert.equal(cleaned.creativity, -10, '負值區間要夾住');
assert.equal(cleaned.ratio, 'auto');
assert.equal(cleaned.resolution, '2k');
assert.equal(normalizeParams(null).bgOption, DEFAULT_IMAGE_STUDIO_PARAMS.bgOption);

// 3. 比例換算：auto 取最接近原圖的比例 ----------------------------------------
assert.equal(resolveAspectRatio('3:2', 999, 1), '3:2', '明確指定就照用');
assert.equal(resolveAspectRatio('auto', 1200, 800), '3:2');
assert.equal(resolveAspectRatio('auto', 1080, 1920), '9:16');
assert.equal(resolveAspectRatio('auto', 1000, 1000), '1:1');

// 4. 七個模式都要組出指令，而且帶上使用者原話 --------------------------------
const userText = '把茶杯換成青瓷小茶杯';
for (const mode of IMAGE_STUDIO_MODES) {
  const instruction = buildImageStudioInstruction({
    mode,
    prompt: userText,
    params: DEFAULT_IMAGE_STUDIO_PARAMS,
    hasReference: mode === 'style',
    hasMaskOverlay: mode === 'edit',
  });
  assert.ok(instruction.includes(userText), `${mode} 的指令必須保留使用者輸入`);
  assert.ok(instruction.includes('Return exactly one edited image'), `${mode} 缺少輸出約束`);
  assert.ok(instruction.length > 120, `${mode} 的指令太短，等於沒有要求`);
}

// 透明底一定要提到綠幕色；純色底要帶上顏色。
const transparent = buildImageStudioInstruction({
  mode: 'remove-bg',
  prompt: '',
  params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, bgOption: 'transparent' },
});
assert.ok(transparent.includes(CHROMA_KEY_HEX), '透明底要指定綠幕顏色');

const solid = buildImageStudioInstruction({
  mode: 'remove-bg',
  prompt: '',
  params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, bgOption: 'solid', bgColor: '#123456' },
});
assert.ok(solid.includes('#123456'), '純色底要帶入顏色');

// 翻轉 + 文字保護的組合要講清楚。
const flip = buildImageStudioInstruction({
  mode: 'compose',
  prompt: '',
  params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, flip: true, textSafe: true, ratio: '9:16' },
});
assert.ok(/Mirror the composition horizontally/i.test(flip));
assert.ok(/upright and readable/i.test(flip));
assert.ok(flip.includes('9:16'));

// 5. 超清放大的目標尺寸 --------------------------------------------------------
assert.deepEqual(upscaleTargetSize(800, 600, 2, '2k'), { width: 1600, height: 1200 });
assert.equal(upscaleTargetSize(4000, 2000, 8, '4k').width, 4096, '4K 要夾在 4096');
assert.equal(upscaleTargetSize(1000, 3000, 4, '2k').height, 2560, '直式圖用高度當長邊');
assert.equal(describeTargetSize('16:9', '2k'), '2560 × 1440');

// 6. 綠幕去背數學 --------------------------------------------------------------
assert.deepEqual(parseHexColor('#00b140'), { r: 0, g: 177, b: 64 });
assert.deepEqual(parseHexColor('bad'), { r: 0, g: 0, b: 0 });

function solidRgba(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = rgba[0];
    data[index + 1] = rgba[1];
    data[index + 2] = rgba[2];
    data[index + 3] = rgba[3];
  }
  return data;
}

const allGreen = solidRgba(4, 4, [0, 177, 64, 255]);
const greenStats = keyOutChroma(allGreen, 4, 4, { keyHex: CHROMA_KEY_HEX, tolerance: 40, despill: true });
assert.equal(greenStats.transparentRatio, 1, '整張綠幕要全部變透明');
assert.equal(allGreen[3], 0, 'alpha 要歸零');

const allWhite = solidRgba(4, 4, [250, 250, 250, 255]);
keyOutChroma(allWhite, 4, 4, { keyHex: CHROMA_KEY_HEX, tolerance: 40, despill: true });
assert.equal(allWhite[3], 255, '白色主體不可以被 key 掉');

// 半綠的邊緣像素：要拿到部分透明，而且 despill 會把綠色壓低。
const fringe = new Uint8ClampedArray([60, 200, 90, 255]);
keyOutChroma(fringe, 1, 1, { keyHex: CHROMA_KEY_HEX, tolerance: 30, despill: true });
assert.ok(fringe[3] > 0 && fringe[3] < 255, '邊緣要保留半透明');
assert.ok(fringe[1] < 200, 'despill 要把邊緣的綠壓下來');

assert.equal(isChromaKeyUsable({ transparentRatio: 0.001, edgeRatio: 0 }), false);
assert.equal(isChromaKeyUsable({ transparentRatio: 0.4, edgeRatio: 0.05 }), true);

// 7. Edge 請求解析 --------------------------------------------------------------
const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const baseBody = {
  mode: 'remove-bg' as const,
  prompt: '換淺灰攝影棚',
  ratio: '3:2',
  params: { bgOption: 'solid', bgColor: '#eeeeee' },
  main: { base64: ONE_PIXEL_PNG, mimeType: 'image/png' },
  mainMeta: { width: 1200, height: 800 },
};

assert.equal(parseImageStudioRequest(null).ok, false);
assert.equal(parseImageStudioRequest({ ...baseBody, mode: 'nope' }).ok, false);
assert.equal(parseImageStudioRequest({ ...baseBody, main: undefined }).ok, false);
assert.equal(
  parseImageStudioRequest({ ...baseBody, main: { base64: ONE_PIXEL_PNG, mimeType: 'image/gif' } }).ok,
  false,
  '只收 PNG / JPG / WebP',
);
assert.equal(parseImageStudioRequest({ ...baseBody, overlay: { base64: 'x', mimeType: 'text/plain' } }).ok, false);

const parsed = parseImageStudioRequest(baseBody);
assert.equal(parsed.ok, true);
if (parsed.ok) {
  assert.equal(parsed.value.mode, 'remove-bg');
  assert.equal(parsed.value.params.bgColor, '#eeeeee');
  assert.equal(parsed.value.params.ratio, '3:2');
}

// 8. 送給 Gemini 的呼叫：遮罩只在 edit 時附上 --------------------------------
const maskBody = {
  ...baseBody,
  mode: 'edit' as const,
  overlay: { base64: ONE_PIXEL_PNG, mimeType: 'image/png' },
};
const editParsed = parseImageStudioRequest(maskBody);
assert.equal(editParsed.ok, true);
if (editParsed.ok) {
  const prepared = prepareCall(editParsed.value, { width: 1200, height: 800 });
  assert.ok(!('error' in prepared));
  if (!('error' in prepared)) {
    assert.equal(prepared.aspectRatio, '3:2');
    assert.equal(prepared.preserveAspect, false, '明確指定比例時要送出比例');
    assert.ok(prepared.instruction.includes(CHROMA_KEY_HEX) === false);
  }
}

const removeParsed = parseImageStudioRequest({ ...maskBody, mode: 'remove-bg' });
assert.equal(removeParsed.ok, true);
if (removeParsed.ok) {
  const prepared = prepareCall(removeParsed.value, { width: 1200, height: 800 });
  assert.ok(!('error' in prepared));
}

const autoRatio = parseImageStudioRequest({ ...baseBody, ratio: 'auto' });
assert.equal(autoRatio.ok, true);
if (autoRatio.ok) {
  const prepared = prepareCall(autoRatio.value, { width: 1200, height: 800 });
  assert.ok(!('error' in prepared));
  if (!('error' in prepared)) {
    assert.equal(prepared.preserveAspect, true, 'auto 要保留原圖比例，否則模型會自行重構圖');
    assert.equal(prepared.aspectRatio, '3:2', '但要算出原圖比例給回傳尺寸做 fallback');
  }
}

// 9. 供應商鏈：Magnific 優先，欠費／不可用才換一家 ------------------------------
const fullConfigured = { magnific: true, gemini: true, grok: true };

assert.deepEqual(
  buildProviderChain({
    mode: 'upscale',
    params: DEFAULT_IMAGE_STUDIO_PARAMS,
    preference: 'auto',
    configured: fullConfigured,
  }),
  ['magnific', 'gemini', 'grok'],
  '預設順序固定 Magnific → Gemini → Grok',
);

assert.deepEqual(
  buildProviderChain({
    mode: 'upscale',
    params: DEFAULT_IMAGE_STUDIO_PARAMS,
    preference: 'auto',
    configured: { ...fullConfigured, magnific: false },
  }),
  ['gemini', 'grok'],
  'Magnific 沒有金鑰就不進鏈',
);

assert.deepEqual(
  buildProviderChain({
    mode: 'upscale',
    params: DEFAULT_IMAGE_STUDIO_PARAMS,
    preference: 'grok',
    configured: fullConfigured,
  }),
  ['grok', 'magnific', 'gemini'],
  '指定 Grok 只把它提到最前，後面的備援順序不變',
);

assert.deepEqual(
  buildProviderChain({
    mode: 'style',
    params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, provider: 'gemini' },
    preference: 'gemini',
    configured: fullConfigured,
  }),
  ['gemini', 'grok'],
  '沒有品牌參考圖時 Magnific 做不了風格轉換，要跳過',
);

assert.deepEqual(
  buildProviderChain({
    mode: 'style',
    params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, provider: 'gemini' },
    preference: 'gemini',
    configured: fullConfigured,
    hasReference: true,
  }),
  ['gemini', 'magnific', 'grok'],
);

// Magnific 接不了「只翻轉不擴圖」；透明去背它也拿不到 alpha。
assert.equal(
  providerSupportsMode('magnific', 'compose', { ...DEFAULT_IMAGE_STUDIO_PARAMS, outpaint: 'none' }),
  false,
);
assert.equal(
  providerSupportsMode('magnific', 'compose', { ...DEFAULT_IMAGE_STUDIO_PARAMS, outpaint: 'right' }),
  true,
);
assert.equal(
  providerSupportsMode('magnific', 'remove-bg', { ...DEFAULT_IMAGE_STUDIO_PARAMS, bgOption: 'transparent' }),
  false,
);
assert.equal(
  providerSupportsMode('magnific', 'remove-bg', { ...DEFAULT_IMAGE_STUDIO_PARAMS, bgOption: 'scene' }),
  true,
);
assert.equal(providerSupportsMode('gemini', 'compose', { ...DEFAULT_IMAGE_STUDIO_PARAMS, outpaint: 'none' }), true);
assert.equal(
  providerSupportsMode('magnific', 'style', DEFAULT_IMAGE_STUDIO_PARAMS),
  false,
  'Magnific 風格轉換必須有品牌參考圖',
);
assert.equal(providerSupportsMode('magnific', 'style', DEFAULT_IMAGE_STUDIO_PARAMS, true), true);

assert.deepEqual(
  buildProviderChain({
    mode: 'compose',
    params: { ...DEFAULT_IMAGE_STUDIO_PARAMS, outpaint: 'none' },
    preference: 'auto',
    configured: fullConfigured,
  }),
  ['gemini', 'grok'],
  '只有翻轉沒有擴圖時，Magnific 不在鏈上',
);

// 只有金流／金鑰／頻率／模型沒開才降級；逾時與 5xx 要照實回報。
for (const code of ['insufficient_credits', 'auth_invalid', 'rate_limited', 'not_configured', 'model_unavailable']) {
  assert.equal(isFallbackWorthy(code), true, `${code} 應該換一家`);
}
for (const code of ['timeout', 'upstream_error', 'invalid_input', 'blocked']) {
  assert.equal(isFallbackWorthy(code), false, `${code} 應該照實回報`);
}

// 10. 身分判斷 ---------------------------------------------------------------
assert.equal(decideAccess({ token: '', anonKey: 'anon', actor: null, actorRejected: false }).ok, false);
assert.equal(
  decideAccess({ token: 'anon', anonKey: 'anon', actor: { kind: 'service', authUserId: null }, actorRejected: false }).ok,
  false,
  'anon key 不可以冒充登入',
);
assert.equal(
  decideAccess({ token: 'jwt', anonKey: 'anon', actor: { kind: 'user', authUserId: 'u1' }, actorRejected: false }).ok,
  true,
);

// 11. Handler 契約（含降級行為） ----------------------------------------------
class FakeProviderError extends Error {
  readonly code: string;

  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

function deps(overrides: Partial<ImageStudioDeps> = {}): ImageStudioDeps {
  return {
    authorize: async () => ({ ok: true }),
    configured: () => fullConfigured,
    signImage: async () => 'https://example.test/input.png',
    run: async (input) => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
      width: 1024,
      height: 683,
      provider: `Fake ${input.provider}`,
    }),
    ...overrides,
  };
}

/** 前 n 家按順序失敗，之後成功；用來驗證「只有該換的時候才換」。 */
function failingThenOk(failures: Array<[ImageProvider, string]>) {
  const order = [...failures];
  return async (input: Parameters<NonNullable<ImageStudioDeps['run']>>[0]) => {
    const match = order.find(([provider]) => provider === input.provider);
    if (match) {
      order.splice(order.indexOf(match), 1);
      throw new FakeProviderError(match[1], `${input.provider} 掛了：${match[1]}`);
    }
    return {
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
      width: 1024,
      height: 683,
      provider: `Fake ${input.provider}`,
    };
  };
}

function postRequest(body: unknown): Request {
  return new Request('https://example.test/image-studio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const options = await handleImageStudioRequest(
  new Request('https://example.test/image-studio', { method: 'OPTIONS' }),
  deps(),
);
assert.equal(options.status, 200);

const health = await handleImageStudioRequest(
  new Request('https://example.test/image-studio', { method: 'GET' }),
  deps(),
);
const healthBody = await health.json();
assert.equal(healthBody.ok, true);
assert.equal(healthBody.configured.magnific, true);
assert.deepEqual(healthBody.chain, ['magnific', 'gemini', 'grok']);

const noProvider = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({ configured: () => ({ magnific: false, gemini: false, grok: false }) }),
);
assert.equal(noProvider.status, 503);
assert.equal((await noProvider.json()).code, 'not_configured');

const unauthorized = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({ authorize: async () => ({ ok: false, status: 401, code: 'invalid_session', error: '需要登入' }) }),
);
assert.equal(unauthorized.status, 401);

const badBody = await handleImageStudioRequest(postRequest({ ...baseBody, mode: 'x' }), deps());
assert.equal(badBody.status, 400);

// 順利：Magnific 先打，成功就不碰其他家。
let called: string[] = [];
const happy = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({
    run: async (input) => {
      called.push(input.provider);
      return {
        bytes: new Uint8Array([137, 80, 78, 71]),
        mimeType: 'image/png',
        width: 1024,
        height: 683,
        provider: 'Fake magnific',
      };
    },
  }),
);
assert.equal(happy.status, 200);
const happyBody = await happy.json();
assert.equal(happyBody.ok, true);
assert.equal(happyBody.providerId, 'magnific');
assert.deepEqual(called, ['magnific'], 'Magnific 成功就不該再打其他家');
assert.deepEqual(
  Array.from(atob(happyBody.image.base64)).map((char) => char.charCodeAt(0)),
  [137, 80, 78, 71],
  '回傳的 base64 要能還原成原始位元組',
);

// 欠費：Magnific 402 → 自動改用 Gemini，並把嘗試紀錄帶回去。
const fallback = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({ run: failingThenOk([['magnific', 'insufficient_credits']]) }),
);
assert.equal(fallback.status, 200);
const fallbackBody = await fallback.json();
assert.equal(fallbackBody.providerId, 'gemini', '欠費要降級到 Gemini');
assert.equal(fallbackBody.attempts.length, 2);
assert.equal(fallbackBody.attempts[0].provider, 'magnific');
assert.equal(fallbackBody.attempts[0].code, 'insufficient_credits');
assert.equal(fallbackBody.attempts[1].ok, true);

// 三家都欠費：回 402 並附上每一次的原因。
const allFail = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({
    run: async (input) => {
      throw new FakeProviderError('insufficient_credits', `${input.provider} 額度不足`);
    },
  }),
);
assert.equal(allFail.status, 402);
const allFailBody = await allFail.json();
assert.equal(allFailBody.code, 'all_providers_failed');
assert.equal(allFailBody.attempts.length, 3);

// 非金流錯誤（逾時）要立刻回報，不可以偷偷換一家。
let stopsAtMagnific = 0;
const timeout = await handleImageStudioRequest(
  postRequest(baseBody),
  deps({
    run: async () => {
      stopsAtMagnific += 1;
      throw new FakeProviderError('timeout', 'Magnific 任務超時');
    },
  }),
);
assert.equal(timeout.status, 504);
assert.equal((await timeout.json()).code, 'timeout');
assert.equal(stopsAtMagnific, 1, '逾時不應該再試其他家');

// 使用者指定 Gemini：先打 Gemini，即使 Magnific 有金鑰。
const preferGemini = await handleImageStudioRequest(
  postRequest({ ...baseBody, params: { ...baseBody.params, provider: 'gemini' } }),
  deps({
    run: async (input) => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mimeType: 'image/png',
      width: 1024,
      height: 683,
      provider: `Fake ${input.provider}`,
    }),
  }),
);
assert.equal(preferGemini.status, 200);
assert.equal((await preferGemini.json()).providerId, 'gemini');

// 遮罩圖：格式不對要擋，正常就一起帶進 provider。
assert.equal(
  parseImageStudioRequest({ ...baseBody, mask: { base64: 'x', mimeType: 'text/plain' } }).ok,
  false,
);
const withMask = parseImageStudioRequest({
  ...maskBody,
  mask: { base64: ONE_PIXEL_PNG, mimeType: 'image/png' },
});
assert.equal(withMask.ok, true);
if (withMask.ok) {
  let receivedMask: string | null = null;
  await handleImageStudioRequest(
    postRequest({ ...maskBody, mask: { base64: ONE_PIXEL_PNG, mimeType: 'image/png' } }),
    deps({
      run: async (input) => {
        receivedMask = input.mask ? input.mask.mimeType : null;
        return {
          bytes: new Uint8Array([137, 80, 78, 71]),
          mimeType: 'image/png',
          width: 1024,
          height: 683,
          provider: 'Fake magnific',
        };
      },
    }),
  );
  assert.equal(receivedMask, 'image/png', '遮罩要傳到 provider');
}

console.log('image studio: ok');
