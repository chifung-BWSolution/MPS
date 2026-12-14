/**
 * Magnific / Grok 圖片轉接器自測（不連網，全部用假的 fetch）。
 *
 * 目的：把「編譯得過但從未執行」的那段補起來。這裡驗的是我自己的邏輯——
 * 建任務 → 輪詢 → 取圖 → 讀寬高 → 錯誤分類，不是驗對方 API 的欄位名。
 *
 * 執行：node scripts/run-image-provider-test.ts
 */

import assert from 'node:assert/strict';

// 這兩個模組只用到 Deno.env.get，用 shim 讓它們在 Node 跑得起來。
const env: Record<string, string> = {
  MAGNIFIC_API_KEY: 'test-magnific-key',
  XAI_API_KEY: 'test-xai-key',
};
(globalThis as unknown as { Deno: unknown }).Deno = {
  env: { get: (key: string) => env[key] },
};

// 1×1 PNG，用來當「模型回傳的圖」。
const ONE_PIXEL_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
);

interface Call {
  url: string;
  method: string;
  body?: string;
}

type Handler = (call: Call) => { status: number; body?: unknown; binary?: Uint8Array };

let calls: Call[] = [];
function mockFetch(handler: Handler) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method || 'GET';
    const body = typeof init?.body === 'string' ? init.body : undefined;
    const call = { url, method, body };
    calls.push(call);
    const result = handler(call);
    if (result.binary) {
      return new Response(result.binary, {
        status: result.status,
        headers: { 'content-type': 'image/png' },
      });
    }
    return new Response(JSON.stringify(result.body ?? {}), {
      status: result.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

const { runMagnificImage, MagnificError, magnificConfigured } = await import(
  '../supabase/functions/_shared/magnificImage.ts'
);
const { runGrokImageEdit, GrokImageError, grokConfigured } = await import(
  '../supabase/functions/_shared/grokImage.ts'
);

// 2. Magnific：建任務 → 輪詢 → 取圖 -----------------------------------------
assert.equal(magnificConfigured(), true);
assert.equal(grokConfigured(), true);

mockFetch((call) => {
  if (call.url.endsWith('/v1/ai/image-upscaler') && call.method === 'POST') {
    return { status: 200, body: { data: { task_id: 'task-1', status: 'CREATED' } } };
  }
  if (call.url.includes('/v1/ai/image-upscaler/task-1')) {
    return {
      status: 200,
      body: { data: { task_id: 'task-1', status: 'COMPLETED', generated: ['https://cdn.test/out.png'] } },
    };
  }
  return { status: 200, binary: ONE_PIXEL_PNG };
});

const magnified = await runMagnificImage({
  path: 'image-upscaler',
  label: 'Creative',
  timeoutMs: 20_000,
  body: { image: 'base64', scale_factor: '2x' },
});
assert.equal(magnified.provider, 'Magnific Creative');
assert.equal(magnified.mimeType, 'image/png');
assert.equal(magnified.width, 1, '要從 PNG 標頭讀出寬度');
assert.equal(magnified.height, 1);
assert.equal(calls.length, 3, '建任務 + 一次輪詢 + 取圖');
assert.match(calls[0].body || '', /"scale_factor":"2x"/);
assert.equal(calls[0].url, 'https://api.magnific.com/v1/ai/image-upscaler');

// 3. Magnific：任務失敗要拋可降級的錯 ---------------------------------------

// 3b. 回應層級不一致：style-transfer 把任務放在頂層（task_id / task_status），
//     不是 data 裡；這條回歸就是真實 API 打出來的形狀。
mockFetch((call) => {
  if (call.method === 'POST') {
    return { status: 200, body: { task_id: 'task-top', task_status: 'IN_PROGRESS', generated: [] } };
  }
  if (call.url.includes('/image-style-transfer/task-top')) {
    return {
      status: 200,
      body: { task_id: 'task-top', task_status: 'COMPLETED', generated: ['https://cdn.test/style.png'] },
    };
  }
  return { status: 200, binary: ONE_PIXEL_PNG };
});
const styled = await runMagnificImage({
  path: 'image-style-transfer',
  label: 'Style Transfer',
  timeoutMs: 20_000,
  body: { image: 'x', reference_image: 'y' },
});
assert.equal(styled.provider, 'Magnific Style Transfer');
assert.equal(styled.width, 1);
assert.equal(calls[1].url, 'https://api.magnific.com/v1/ai/image-style-transfer/task-top');

// 3c. 連 generated 都沒有就要把原始 payload 帶出來，不然沒法查
mockFetch(() => ({ status: 200, body: { unexpected: true } }));
await assert.rejects(
  () => runMagnificImage({ path: 'image-relight', label: 'Relight', timeoutMs: 5_000, body: {} }),
  (error: unknown) =>
    error instanceof MagnificError
    && error.code === 'upstream_error'
    && error.message.includes('unexpected'),
);

mockFetch((call) => {
  if (call.method === 'POST') return { status: 200, body: { data: { task_id: 'task-2' } } };
  return { status: 200, body: { data: { task_id: 'task-2', status: 'FAILED', error: 'engine crashed' } } };
});
await assert.rejects(
  () => runMagnificImage({ path: 'image-relight', label: 'Relight', timeoutMs: 20_000, body: {} }),
  (error: unknown) => error instanceof MagnificError && error.code === 'upstream_error',
);

// 4. Magnific：402 → insufficient_credits（這是要換一家的訊號） -----------------
mockFetch(() => ({ status: 402, body: { message: 'Not enough credits' } }));
await assert.rejects(
  () => runMagnificImage({ path: 'image-relight', label: 'Relight', timeoutMs: 20_000, body: {} }),
  (error: unknown) => error instanceof MagnificError && error.code === 'insufficient_credits',
);

// 5. Magnific：429 → rate_limited -------------------------------------------
mockFetch(() => ({ status: 429, body: { message: 'Too many requests' } }));
await assert.rejects(
  () => runMagnificImage({ path: 'image-relight', label: 'Relight', timeoutMs: 20_000, body: {} }),
  (error: unknown) => error instanceof MagnificError && error.code === 'rate_limited',
);

// 6. Grok：回 url 就走取圖，回 b64 就直接解碼 ---------------------------------
mockFetch((call) => {
  if (call.url.endsWith('/v1/images/edits')) {
    return { status: 200, body: { data: [{ url: 'https://imgen.test/out.png' }] } };
  }
  return { status: 200, binary: ONE_PIXEL_PNG };
});
const grokUrl = await runGrokImageEdit({ prompt: 'restyle', imageUrl: 'https://signed.test/in.png' });
assert.match(grokUrl.provider, /^Grok /);
assert.equal(grokUrl.width, 1);
assert.match(calls[0].body || '', /"type":"image_url"/, 'Grok 的 image 要用 image_url 形式');
assert.match(calls[0].body || '', /"url":"https:\/\/signed.test\/in.png"/);

mockFetch((call) => {
  if (call.url.endsWith('/v1/images/edits')) {
    const base64 = btoa(String.fromCharCode(...ONE_PIXEL_PNG));
    return { status: 200, body: { data: [{ b64_json: base64, mime_type: 'image/png' }] } };
  }
  return { status: 500 };
});
const grokB64 = await runGrokImageEdit({ prompt: 'restyle', imageUrl: 'https://signed.test/in.png' });
assert.equal(grokB64.width, 1, 'b64_json 分支要能解析尺寸');

// 7. Grok：欠費與金鑰錯誤的分類 ----------------------------------------------
mockFetch(() => ({ status: 402, body: { error: { message: 'insufficient balance' } } }));
await assert.rejects(
  () => runGrokImageEdit({ prompt: 'x', imageUrl: 'https://signed.test/in.png' }),
  (error: unknown) => error instanceof GrokImageError && error.code === 'insufficient_credits',
);

mockFetch(() => ({ status: 401, body: { error: { message: 'bad key' } } }));
await assert.rejects(
  () => runGrokImageEdit({ prompt: 'x', imageUrl: 'https://signed.test/in.png' }),
  (error: unknown) => error instanceof GrokImageError && error.code === 'auth_invalid',
);

// 8. 沒有金鑰要回 not_configured --------------------------------------------
delete env.MAGNIFIC_API_KEY;
delete env.XAI_API_KEY;
mockFetch(() => ({ status: 200, body: {} }));
await assert.rejects(
  () => runMagnificImage({ path: 'image-relight', label: 'Relight', timeoutMs: 5_000, body: {} }),
  (error: unknown) => error instanceof MagnificError && error.code === 'not_configured',
);
await assert.rejects(
  () => runGrokImageEdit({ prompt: 'x', imageUrl: 'https://signed.test/in.png' }),
  (error: unknown) => error instanceof GrokImageError && error.code === 'not_configured',
);

// 9. 尺寸解析：Magnific 會回 WebP，只認 PNG/JPEG 就會拿到 0×0 ---------------
const { readImageSize } = await import('../supabase/functions/_shared/imageBytes.ts');
assert.deepEqual(readImageSize(ONE_PIXEL_PNG), { width: 1, height: 1 }, 'PNG 要讀得到');

function webpHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  ascii(0, 'RIFF');
  // RIFF size 佔 4 bytes，這裡不重要
  ascii(8, 'WEBP');
  ascii(12, 'VP8X');
  bytes[16] = 10; // chunk size little-endian
  bytes[20] = 0; // flags
  const w = width - 1;
  const h = height - 1;
  bytes[24] = w & 0xff;
  bytes[25] = (w >> 8) & 0xff;
  bytes[26] = (w >> 16) & 0xff;
  bytes[27] = h & 0xff;
  bytes[28] = (h >> 8) & 0xff;
  bytes[29] = (h >> 16) & 0xff;
  return bytes;
}

assert.deepEqual(readImageSize(webpHeader(800, 600)), { width: 800, height: 600 }, 'WebP(VP8X) 要讀得到');
assert.equal(readImageSize(new Uint8Array([1, 2, 3, 4])), null, '認不出來要回 null，不要亂猜');

console.log('image providers: ok');
