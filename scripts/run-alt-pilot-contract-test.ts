/**
 * ALT Pilot · Edge Function 契約測試（本地 mock，不連網、不碰 DB）
 *
 * 覆蓋：
 *   - fetchPageHtml：正常 HTML、host allowlist、跨網域 redirect、8MB 串流上限、
 *     redirect 鏈、DNS／TLS／逾時分類、HTML_TOO_LARGE
 *   - diagnoseSite：成功與失敗都要回傳逐跳資料
 *   - fetchImageBytes：PNG、SVG 拒絕、private IP 拒絕、6MB 上限
 *   - renderer：沒有設定時明確回傳 RENDERER_NOT_CONFIGURED（analyze 會轉成 JS_RENDER_REQUIRED）
 *   - generateVision：Gemini 成功、Gemini 429 → Grok fallback、
 *     Grok 429 → DeepSeek fallback、無 key
 *
 * 執行：node scripts/run-alt-pilot-contract-test.ts
 */

import assert from 'node:assert/strict';
import {
  ALT_HTML_BYTE_LIMIT,
  AltFetchError,
  diagnoseSite,
  fetchImageBytes,
  fetchPageHtml,
  fetchSitemapText,
  readBodyLimited,
  resolveHtmlByteLimit,
} from '../supabase/functions/alt-pilot/guard.ts';
import { AltProviderError, generateVision } from '../supabase/functions/alt-pilot/providers.ts';
import { readRendererConfig, renderPage, rendererConfigured } from '../supabase/functions/alt-pilot/renderer.ts';
import { classifyHttpStatus, classifyNetworkError } from '../src/lib/altDiagnostics.ts';

const realFetch = globalThis.fetch;
const hadDeno = Object.prototype.hasOwnProperty.call(globalThis, 'Deno');
const realDeno = (globalThis as unknown as { Deno?: unknown }).Deno;

function installEnv(values: Record<string, string>): void {
  (globalThis as unknown as { Deno: unknown }).Deno = {
    env: {
      get: (name: string) => values[name],
    },
    resolveDns: async () => ['93.184.216.34'],
  };
}

function installFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): void {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = handler as typeof fetch;
}

function htmlResponse(html: string, init: ResponseInit = {}): Response {
  return new Response(html, {
    status: 200,
    ...init,
    headers: { 'content-type': 'text/html; charset=utf-8', ...(init.headers || {}) },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function expectCode(fn: () => Promise<unknown>, code: string): Promise<any> {
  try {
    await fn();
    assert.fail(`expected ${code}, but resolved`);
  } catch (error) {
    const actual = (error as { code?: string })?.code;
    assert.equal(actual, code, `expected code ${code}, got ${actual}: ${String(error)}`);
    return error;
  }
}

try {
  // -------------------------------------------------------------------------
  // 1) 正常頁面
  // -------------------------------------------------------------------------
  installEnv({});
  installFetch(async (url) => {
    assert.equal(url, 'https://example.com/page');
    return htmlResponse('<!doctype html><html lang="zh-HK"><head><title>Test</title></head><body><h1>Hello</h1><p>Body text</p><img src="/a.jpg" alt="A"></body></html>');
  });

  const page = await fetchPageHtml('https://example.com/page', ['example.com']);
  assert.equal(page.finalUrl, 'https://example.com/page');
  assert.match(page.html, /<h1>Hello<\/h1>/);
  assert.equal(page.status, 200);
  assert.ok(page.bytes > 0);
  assert.equal(page.hops.length, 1);
  assert.equal(page.hops[0].allowed, true);
  assert.equal(page.hops[0].error_code, '');

  // -------------------------------------------------------------------------
  // 2) 非白名單 host
  // -------------------------------------------------------------------------
  const hostError = await expectCode(
    () => fetchPageHtml('https://evil.example/page', ['example.com']),
    'HOST_NOT_ALLOWED',
  );
  assert.equal(hostError.status, 403);

  // -------------------------------------------------------------------------
  // 3) 跨網域 redirect → REDIRECT_HOST_NOT_ALLOWED（PRD §2.1）
  // -------------------------------------------------------------------------
  installFetch(async () =>
    new Response(null, { status: 302, headers: { location: 'https://evil.example/page' } }),
  );
  const redirectError = await expectCode(
    () => fetchPageHtml('https://example.com/page', ['example.com']),
    'REDIRECT_HOST_NOT_ALLOWED',
  );
  assert.equal(redirectError.hops.length, 1);
  assert.equal(redirectError.hops[0].allowed, false);
  assert.equal(redirectError.hops[0].status, 302);
  assert.equal(redirectError.hops[0].location, 'https://evil.example/page');

  // 同網域的正常轉址（http→https、尾斜線）可以通過。
  let redirectStep = 0;
  installFetch(async (url) => {
    redirectStep += 1;
    if (redirectStep === 1) {
      return new Response(null, { status: 301, headers: { location: 'https://example.com/page/' } });
    }
    assert.equal(url, 'https://example.com/page/');
    return htmlResponse('<html><body><h1>Final</h1></body></html>');
  });
  const followed = await fetchPageHtml('https://example.com/page', ['example.com']);
  assert.equal(followed.finalUrl, 'https://example.com/page/');
  assert.equal(followed.hops.length, 2);

  // -------------------------------------------------------------------------
  // 4) 頁面過大：declared length 與串流累計兩種都要擋
  // -------------------------------------------------------------------------
  installFetch(async () => htmlResponse('x', { headers: { 'content-length': '30000000' } }));
  await expectCode(
    () => fetchPageHtml('https://example.com/page', ['example.com']),
    'HTML_TOO_LARGE',
  );

  installFetch(async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(120);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // 10MB，且沒有 content-length；必須在讀到第 9 個 MB 時中止。
        for (let index = 0; index < 10; index += 1) controller.enqueue(chunk);
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/html' } });
  });
  const streamError = await expectCode(
    () => fetchPageHtml('https://example.com/page', ['example.com']),
    'HTML_TOO_LARGE',
  );
  assert.equal(streamError.status, 413);

  // 8MB 上限本身要能通過（v1 的 2MB 會誤殺 4MB 的站）
  installFetch(async () => htmlResponse('x', { headers: { 'content-length': String(4 * 1024 * 1024) } }));
  const fourMegabytes = await fetchPageHtml('https://example.com/page', ['example.com']);
  assert.equal(fourMegabytes.status, 200);
  assert.equal(fourMegabytes.bytes, 1);

  assert.equal(ALT_HTML_BYTE_LIMIT, 8 * 1024 * 1024);
  assert.equal(resolveHtmlByteLimit(undefined), ALT_HTML_BYTE_LIMIT);
  assert.equal(resolveHtmlByteLimit('4194304'), 4 * 1024 * 1024);
  assert.equal(resolveHtmlByteLimit('999'), 512 * 1024);
  assert.equal(resolveHtmlByteLimit('999999999'), 16 * 1024 * 1024);

  // readBodyLimited 可直接驗證硬上限
  const limited = await readBodyLimited(
    new Response(new Uint8Array(2048), { status: 200 }),
    1024,
    () => new AltFetchError('HTML_TOO_LARGE', 'too large', 413),
  ).then(
    () => assert.fail('expected limit error'),
    (error: AltFetchError) => error,
  );
  assert.equal(limited.code, 'HTML_TOO_LARGE');

  // -------------------------------------------------------------------------
  // 4b) Sitemap 抓取
  // -------------------------------------------------------------------------
  installFetch(async () =>
    new Response(
      '<?xml version="1.0"?><urlset><url><loc>https://example.com/a</loc></url></urlset>',
      { status: 200, headers: { 'content-type': 'application/xml' } },
    ),
  );
  const sitemap = await fetchSitemapText('https://example.com/sitemap.xml', ['example.com']);
  assert.match(sitemap.xml, /<loc>https:\/\/example\.com\/a<\/loc>/);
  assert.equal(sitemap.finalUrl, 'https://example.com/sitemap.xml');

  await expectCode(
    () => fetchSitemapText('https://evil.example/sitemap.xml', ['example.com']),
    'HOST_NOT_ALLOWED',
  );

  // -------------------------------------------------------------------------
  // 4c) 網路錯誤分類（DNS／TLS／逾時／5xx）
  // -------------------------------------------------------------------------
  installFetch(async () => {
    throw new TypeError('getaddrinfo ENOTFOUND example.com');
  });
  const dnsError = await expectCode(
    () => fetchPageHtml('https://example.com/page', ['example.com']),
    'DNS_OR_TLS_ERROR',
  );
  assert.equal(dnsError.hops.length, 1);

  installFetch(async () => {
    throw new TypeError('The operation was aborted due to timeout');
  });
  await expectCode(() => fetchPageHtml('https://example.com/page', ['example.com']), 'TIMEOUT');

  installFetch(async () => htmlResponse('error', { status: 502 }));
  const upstreamError = await expectCode(
    () => fetchPageHtml('https://example.com/page', ['example.com']),
    'UPSTREAM_UNAVAILABLE',
  );
  assert.equal(upstreamError.hops[0].status, 502);

  installFetch(async () => htmlResponse('forbidden', { status: 403 }));
  await expectCode(() => fetchPageHtml('https://example.com/page', ['example.com']), 'UPSTREAM_FORBIDDEN');

  // -------------------------------------------------------------------------
  // 4d) diagnoseSite：成敗都要有逐跳資料
  // -------------------------------------------------------------------------
  installFetch(async () => htmlResponse('<html><body><h1>OK</h1><p>診斷內容</p></body></html>'));
  const diagnosedOk = await diagnoseSite('https://example.com/page', ['example.com']);
  assert.equal(diagnosedOk.ok, true);
  assert.equal(diagnosedOk.errorCode, '');
  assert.equal(diagnosedOk.hops.length, 1);
  assert.ok(diagnosedOk.bytes > 0);
  assert.match(diagnosedOk.html, /診斷內容/);

  installFetch(async () =>
    new Response(null, { status: 302, headers: { location: 'https://other.example/page' } }),
  );
  const diagnosedFail = await diagnoseSite('https://example.com/page', ['example.com']);
  assert.equal(diagnosedFail.ok, false);
  assert.equal(diagnosedFail.errorCode, 'REDIRECT_HOST_NOT_ALLOWED');
  assert.equal(diagnosedFail.hops.length, 1);
  assert.equal(diagnosedFail.hops[0].allowed, false);
  assert.ok(diagnosedFail.errorMessage.length > 0);

  // -------------------------------------------------------------------------
  // 4e) renderer：沒有設定時要明確報錯，不可回空分析成功
  // -------------------------------------------------------------------------
  installEnv({});
  assert.equal(rendererConfigured(), false);
  assert.equal(readRendererConfig(), null);
  await expectCode(
    () => renderPage('https://example.com/page'),
    'RENDERER_NOT_CONFIGURED',
  );

  installEnv({ ALT_RENDERER_URL: 'https://chrome.browserless.io/content', ALT_RENDERER_TOKEN: 'secret' });
  assert.equal(rendererConfigured(), true);
  installFetch(async (url, init) => {
    assert.match(url, /token=secret/);
    const payload = JSON.parse(String(init?.body || '{}')) as { url?: string };
    assert.equal(payload.url, 'https://example.com/page');
    return new Response('<html><body><h1>Rendered</h1></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  });
  const rendered = await renderPage('https://example.com/page');
  assert.match(rendered.html, /Rendered/);
  assert.equal(rendered.renderer, 'browserless');

  installFetch(async () => new Response('{"html":""}', {
    status: 200,
    headers: { 'content-type': 'application/json' },
  }));
  await expectCode(() => renderPage('https://example.com/page'), 'RENDERER_FAILED');

  installFetch(async () => new Response('nope', { status: 500 }));
  await expectCode(() => renderPage('https://example.com/page'), 'RENDERER_FAILED');

  // -------------------------------------------------------------------------
  // 5) 圖片下載
  // -------------------------------------------------------------------------
  installEnv({});
  installFetch(async () =>
    new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: { 'content-type': 'image/png' },
    }),
  );
  const image = await fetchImageBytes('https://cdn.example.com/a.png');
  assert.equal(image.mimeType, 'image/png');
  assert.equal(image.bytes.length, 4);
  assert.equal(image.hash.length, 64);
  assert.equal(image.finalUrl, 'https://cdn.example.com/a.png');

  // -------------------------------------------------------------------------
  // 6) SVG 拒絕
  // -------------------------------------------------------------------------
  installFetch(async () =>
    new Response('<svg></svg>', {
      status: 200,
      headers: { 'content-type': 'image/svg+xml' },
    }),
  );
  await expectCode(
    () => fetchImageBytes('https://cdn.example.com/a.svg'),
    'IMAGE_UNSUPPORTED',
  );

  installFetch(async () =>
    new Response(new Uint8Array(5), {
      status: 200,
      headers: { 'content-type': 'image/png', 'content-length': String(7 * 1024 * 1024) },
    }),
  );
  await expectCode(
    () => fetchImageBytes('https://cdn.example.com/big.png'),
    'IMAGE_TOO_LARGE',
  );

  // -------------------------------------------------------------------------
  // 7) private IP 拒絕
  // -------------------------------------------------------------------------
  await expectCode(() => fetchImageBytes('http://127.0.0.1/a.png'), 'HOST_NOT_ALLOWED');

  // -------------------------------------------------------------------------
  // 7b) 錯誤碼分類輔助
  // -------------------------------------------------------------------------
  assert.equal(classifyHttpStatus(401), 'UPSTREAM_FORBIDDEN');
  assert.equal(classifyHttpStatus(404), 'UPSTREAM_NOT_FOUND');
  assert.equal(classifyHttpStatus(429), 'UPSTREAM_RATE_LIMITED');
  assert.equal(classifyHttpStatus(500), 'UPSTREAM_UNAVAILABLE');
  assert.equal(classifyNetworkError('certificate has expired'), 'DNS_OR_TLS_ERROR');

  // -------------------------------------------------------------------------
  // 8) Gemini 429 → Grok fallback
  // -------------------------------------------------------------------------
  installEnv({
    GEMINI_API_KEY: 'gemini-test-key',
    XAI_API_KEY: 'xai-test-key',
    GEMINI_MODEL: 'gemini-test-model',
    GROK_MODEL: 'grok-test-model',
  });

  const seen: string[] = [];
  installFetch(async (url) => {
    seen.push(url);
    if (url.includes('generativelanguage')) {
      return jsonResponse({ error: 'rate limited' }, 429);
    }
    if (url.includes('api.x.ai')) {
      return jsonResponse({
        choices: [{ message: { content: '{"alt":"from grok"}' } }],
        usage: { prompt_tokens: 120, completion_tokens: 30 },
      });
    }
    throw new Error(`unexpected URL: ${url}`);
  });

  const fallback = await generateVision({
    system: 'system',
    user: 'user',
    mimeType: 'image/png',
    base64: 'AA==',
    model: 'gemini-2.5-flash',
    fallbackModel: 'grok-4.5',
  });
  assert.equal(fallback.provider, 'grok');
  assert.equal(fallback.model, 'grok-test-model');
  assert.equal(fallback.text, '{"alt":"from grok"}');
  assert.equal(fallback.tokensIn, 120);
  assert.equal(fallback.tokensOut, 30);
  assert.equal(seen.length, 2);

  // -------------------------------------------------------------------------
  // 9) Gemini 成功
  // -------------------------------------------------------------------------
  installEnv({
    GEMINI_API_KEY: 'gemini-test-key',
    GEMINI_MODEL: 'gemini-test-model',
  });
  installFetch(async () =>
    jsonResponse({
      candidates: [{ content: { parts: [{ text: '{"alt":"from gemini"}' }] } }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
    }),
  );

  const gemini = await generateVision({
    system: 'system',
    user: 'user',
    mimeType: 'image/png',
    base64: 'AA==',
    model: 'gemini-2.5-flash',
    fallbackModel: 'grok-4.5',
  });
  assert.equal(gemini.provider, 'gemini');
  assert.equal(gemini.model, 'gemini-test-model');
  assert.equal(gemini.text, '{"alt":"from gemini"}');
  assert.equal(gemini.tokensIn, 100);
  assert.equal(gemini.tokensOut, 20);
  assert.ok(gemini.costUsd > 0);

  // -------------------------------------------------------------------------
  // 9b) Grok 主：model=grok-4.5，不應先打 Gemini
  // -------------------------------------------------------------------------
  installEnv({
    GEMINI_API_KEY: 'gemini-test-key',
    XAI_API_KEY: 'xai-test-key',
    GEMINI_MODEL: 'gemini-test-model',
    GROK_MODEL: 'grok-test-model',
  });

  const grokSeen: string[] = [];
  installFetch(async (url) => {
    grokSeen.push(url);
    if (url.includes('api.x.ai')) {
      return jsonResponse({
        choices: [{ message: { content: '{"alt":"grok primary"}' } }],
        usage: { prompt_tokens: 80, completion_tokens: 20 },
      });
    }
    throw new Error(`Gemini should not be called first: ${url}`);
  });

  const grokPrimary = await generateVision({
    system: 'system',
    user: 'user',
    mimeType: 'image/png',
    base64: 'AA==',
    model: 'grok-4.5',
    fallbackModel: 'gemini-2.5-flash',
  });
  assert.equal(grokPrimary.provider, 'grok');
  assert.equal(grokPrimary.model, 'grok-test-model');
  assert.equal(grokPrimary.text, '{"alt":"grok primary"}');
  assert.equal(grokSeen.length, 1);
  assert.match(grokSeen[0], /api\.x\.ai/);

  // -------------------------------------------------------------------------
  // 9c) Grok 429 → Gemini 備援
  // -------------------------------------------------------------------------
  const fallbackSeen: string[] = [];
  installFetch(async (url) => {
    fallbackSeen.push(url);
    if (url.includes('api.x.ai')) {
      return jsonResponse({ error: 'grok rate limited' }, 429);
    }
    if (url.includes('generativelanguage')) {
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{"alt":"gemini fallback"}' }] } }],
        usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 10 },
      });
    }
    throw new Error(`unexpected URL: ${url}`);
  });

  const grokFallback = await generateVision({
    system: 'system',
    user: 'user',
    mimeType: 'image/png',
    base64: 'AA==',
    model: 'grok-4.5',
    fallbackModel: 'gemini-2.5-flash',
  });
  assert.equal(grokFallback.provider, 'gemini');
  assert.equal(grokFallback.text, '{"alt":"gemini fallback"}');
  assert.equal(fallbackSeen.length, 2);

  // -------------------------------------------------------------------------
  // 9d) 只有 Grok、且 Grok 失敗時，不再改走 OpenCode DeepSeek
  // -------------------------------------------------------------------------
  installEnv({
    XAI_API_KEY: 'xai-test-key',
    GROK_MODEL: 'grok-test-model',
    OPENCODE_GO_API_KEY: 'opencode-test-key',
    OPENCODE_GO_MODEL: 'deepseek-v4.1-flash',
  });

  const deepseekSeen: string[] = [];
  installFetch(async (url) => {
    deepseekSeen.push(url);
    if (url.includes('api.x.ai')) {
      return jsonResponse({ error: 'grok rate limited' }, 429);
    }
    throw new Error(`unexpected URL: ${url}`);
  });

  await expectCode(
    () =>
      generateVision({
        system: 'system',
        user: 'user',
        mimeType: 'image/png',
        base64: 'AA==',
        model: 'grok-4.7',
        fallbackModel: 'deepseek-v4.1-flash',
      }),
    'provider_error',
  );
  assert.equal(deepseekSeen.some((url) => url.includes('opencode.ai')), false);

  // -------------------------------------------------------------------------
  // 10) 無 key
  // -------------------------------------------------------------------------
  installEnv({});
  await expectCode(
    () =>
      generateVision({
        system: 'system',
        user: 'user',
        mimeType: 'image/png',
        base64: 'AA==',
        model: 'gemini-2.5-flash',
        fallbackModel: 'grok-4.5',
      }),
    'provider_not_configured',
  );

  console.log('alt pilot contract tests passed');
} finally {
  globalThis.fetch = realFetch;
  if (hadDeno) {
    (globalThis as unknown as { Deno: unknown }).Deno = realDeno;
  } else {
    delete (globalThis as unknown as { Deno?: unknown }).Deno;
  }
}
