/**
 * 76 站首頁唯讀探測（0 Token）：確認目前可達性與公開 HTML 平台特徵。
 * 執行：node scripts/probe-alt-sites.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { detectPlatformFromHtml } from '../src/lib/altDiagnostics.ts';

const ROOT = resolve(import.meta.dirname, '..');
const matrix = JSON.parse(readFileSync(resolve(ROOT, 'backups/alt-grokbot-site-matrix.json'), 'utf8')) as {
  rows: Array<{ id: string; publicUrl: string; finalUrl: string; measured: string }>;
};

interface Probe {
  id: string;
  url: string;
  ok: boolean;
  status: number;
  platform: string;
  evidence: string[];
  error: string;
  ms: number;
}

async function probeOnce(url: string): Promise<Probe> {
  const started = Date.now();
  const base = { url, ok: false, status: 0, platform: 'unknown', evidence: [] as string[], error: '', ms: 0 };
  if (!/^https?:\/\//i.test(url)) return { ...base, error: 'no public url' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; MPS-ALT-probe/1.0)' },
      });
      const html = (await response.text()).slice(0, 500_000);
      const detected = detectPlatformFromHtml(html, url);
      return {
        ...base,
        ok: response.ok,
        status: response.status,
        platform: detected.platform,
        evidence: detected.evidence,
        ms: Date.now() - started,
      };
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      const message = `${error instanceof Error ? error.message : String(error)}${cause?.code ? ` (${cause.code})` : ''}`;
      if (attempt === 1) return { ...base, error: message, ms: Date.now() - started };
    }
  }
  return base;
}

const results: Probe[] = [];
let cursor = 0;
const workers = Array.from({ length: 5 }, async () => {
  while (cursor < matrix.rows.length) {
    const index = cursor++;
    results[index] = await probeOnce(matrix.rows[index].publicUrl || '');
  }
});
await Promise.all(workers);

const report = results.map((item, index) => ({ ...item, id: matrix.rows[index].id, measured: matrix.rows[index].measured }));
writeFileSync(resolve(ROOT, 'backups/alt-grokbot-live-probe-all.json'), `${JSON.stringify(report, null, 2)}\n`);

const byPlatform: Record<string, number> = {};
for (const item of report) {
  const key = item.ok ? item.platform : item.status === 404 ? '404' : 'fail';
  byPlatform[key] = (byPlatform[key] || 0) + 1;
}
console.log(`probed ${report.length}: ${Object.entries(byPlatform).map(([key, value]) => `${key}:${value}`).join(' ')}`);
for (const item of report) {
  const flag = item.ok ? 'OK ' : 'XX ';
  console.log(`${flag}${item.id} HTTP ${item.status} ${item.platform} ${item.ms}ms ${item.error}`);
}
