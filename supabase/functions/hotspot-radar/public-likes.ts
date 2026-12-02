import type { serviceClient } from '../_shared/contentAuth.ts';

import { decodeHtmlEntities } from '../../../src/lib/altText.ts';

const CODE = /^[\w-]{5,32}$/;

function postMeta(html: string) {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const [, key, , value] of tag.matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
      attrs.set(key.toLowerCase(), value);
    }
    meta.set(attrs.get('property') || attrs.get('name') || '', decodeHtmlEntities(attrs.get('content') || ''));
  }
  return meta;
}

/** Only accept exact counters from the metadata of the requested permalink. */
export function instagramCounters(html: string, code: string) {
  if (!CODE.test(code)) return null;
  const meta = postMeta(html);
  const permalink = meta.get('og:url')?.match(/^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?)\/([\w-]+)\/?$/i);
  if (permalink?.[1] !== code) return null;
  const counts = /^(\d{1,3}(?:,\d{3})+|\d+) likes?, (\d{1,3}(?:,\d{3})+|\d+) comments? - /i.exec(meta.get('og:description') ?? '');
  if (!counts) return null;
  const likes = Number(counts[1].replaceAll(',', ''));
  const comments = Number(counts[2].replaceAll(',', ''));
  return likes + comments <= 2_147_483_647 ? { likes, comments } : null;
}

/** Revisit a small panel during the existing gate run, independently of the RSS rotation. */
export async function sampleInstagramLikes(db: ReturnType<typeof serviceClient>) {
  const now = Date.now();
  const { data: items, error } = await db.from('hotspot_receipts').select('id,url')
    .eq('platform', 'instagram').eq('state', 'watch')
    .gte('posted_at', new Date(now - 7 * 86_400_000).toISOString())
    .lte('posted_at', new Date(now).toISOString())
    .order('posted_at', { ascending: false }).order('id').limit(6);
  if (error) throw error;
  if (!items?.length) return 0;
  const { data: recent, error: recentError } = await db.from('hotspot_observations')
    .select('item_id').eq('likes_source', 'instagram_permalink')
    .in('item_id', items.map(item => item.id))
    .gte('observed_at', new Date(now - 15 * 60_000).toISOString());
  if (recentError) throw recentError;
  const sampled = new Set(recent?.map(row => row.item_id));
  const rows = [];
  for (let start = 0; start < items.length; start += 3) {
    const results = await Promise.all(items.slice(start, start + 3).map(async item => {
      const code = /^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?)\/([\w-]{5,32})\/?$/i.exec(item.url)?.[1];
      if (!code || sampled.has(item.id)) return null;
      try {
        const response = await fetch('https://www.instagram.com/p/' + code + '/', {
          headers: { 'accept-language': 'en-US' }, signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) return null;
        const counts = instagramCounters(await response.text(), code);
        if (!counts) return null;
        return { item_id: item.id, observed_at: new Date().toISOString(), ...counts,
          engagement: counts.likes + counts.comments, likes_source: 'instagram_permalink', source: 'scan' };
      } catch {
        return null;
      }
    }));
    for (const row of results) if (row) rows.push(row);
  }
  if (rows.length) {
    const { error: writeError } = await db.from('hotspot_observations').insert(rows);
    if (writeError) throw writeError;
  }
  return rows.length;
}

function postKey(value: string, platform: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
    const host = u.hostname.replace(/^(www|m)\./, '');
    if (platform === 'instagram' && host === 'instagram.com')
      return /^\/(?:[\w.]+\/)?(?:p|reels?)\/([\w-]+)\/?$/.exec(u.pathname)?.[1] ?? null;
    if (platform === 'threads' && (host === 'threads.com' || host === 'threads.net'))
      return /^\/(?:t|@[\w.]+\/post)\/([\w-]+)\/?$/.exec(u.pathname)?.[1] ?? null;
    if (platform === 'facebook' && host === 'facebook.com') {
      const id = /^\/(?:[\w.-]+\/posts|reel|[\w.-]+\/videos)\/([\w-]+)\/?$/.exec(u.pathname)?.[1];
      if (id) return id;
      if (/^\/(?:permalink|story)\.php$/.test(u.pathname)) return u.searchParams.get('story_fbid');
    }
  } catch { /* Invalid permalink. */ }
  return null;
}

/** Read only the original post; login pages and unrelated redirects remain retryable. */
export async function readPostForGate(url: string, platform: string) {
  const key = postKey(url, platform);
  if (!key) return null;
  let current = url;
  for (let n = 0; n < 3; n++) {
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(4000),
      headers: { 'accept-language': 'en-US' } });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return null;
      current = new URL(location, current).href;
      if (postKey(current, platform) !== key) return null;
      continue;
    }
    if (!res.ok) return null;
    const meta = postMeta(await res.text());
    if (postKey(meta.get('og:url') ?? '', platform) !== key) return null;
    let caption = (meta.get('og:description') || '').trim();
    if (platform === 'instagram') {
      const quote = /(?:^|: )["“]([\s\S]+)["”]\.?$/.exec(caption);
      if (!quote) return null;
      caption = quote[1].trim();
    }
    return caption ? { caption, thumbnail_url: meta.get('og:image') || null } : null;
  }
  return null;
}
