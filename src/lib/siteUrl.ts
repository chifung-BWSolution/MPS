// Canonical public URL of the app. Anything user-facing (OAuth redirects,
// invite links, copyable URLs) should be built off this so the host stays
// stable across the legacy Vercel preview domain and the production domain.
export const CANONICAL_SITE_URL = 'https://bwteam-marketing.com';

const LEGACY_HOSTS = new Set(['mps-lilac.vercel.app']);

// In-browser: prefer the runtime origin if it's already canonical, otherwise
// (e.g. user landed on the legacy vercel.app preview) return the canonical
// origin so that any URL we produce points at the right host.
export const getSiteOrigin = (): string => {
  if (typeof window === 'undefined') return CANONICAL_SITE_URL;
  try {
    const host = window.location.hostname;
    if (LEGACY_HOSTS.has(host)) return CANONICAL_SITE_URL;
    return window.location.origin;
  } catch {
    return CANONICAL_SITE_URL;
  }
};

const PUBLIC_HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// Blank input stays blank. A usable hostname comes back lowercased, without a
// scheme or path. Anything else is null so the form can say the value is wrong.
export function normalizeInquiryPublicHost(value: string): string | null {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');
  if (!host) return '';
  return PUBLIC_HOST_PATTERN.test(host) ? host : null;
}

// The mail field accepts either a hostname or a full address. noreply@form.example.com
// becomes form.example.com, which is the Resend domain the message is sent from.
export function normalizeInquiryEmailDomain(value: string): string | null {
  const trimmed = value.trim().toLowerCase().replace(/^mailto:/, '');
  const domain = trimmed.includes('@') ? trimmed.slice(trimmed.lastIndexOf('@') + 1) : trimmed;
  return normalizeInquiryPublicHost(domain);
}

export function isInquiryAppHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (host === 'bwteam-marketing.com' || host === 'www.bwteam-marketing.com') return true;
  if (host === 'localhost' || host === '127.0.0.1') return true;
  return host.endsWith('.vercel.app');
}

// Brand domains pointed at this same app. They may open a form, not the admin.
export function isInquiryPublicHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || isInquiryAppHost(host)) return false;
  return PUBLIC_HOST_PATTERN.test(host);
}

export function inquiryPublicUrl(slug: string, host = ''): string {
  const cleanHost = host.trim().toLowerCase();
  const origin = cleanHost ? `https://${cleanHost}` : CANONICAL_SITE_URL;
  return `${origin}/inquiry/${encodeURIComponent(slug)}`;
}

// One-shot boot redirect. Call from main.tsx before React mounts so the
// browser tab ends up on the canonical host without flashing the legacy URL.
export const redirectFromLegacyHost = () => {
  if (typeof window === 'undefined') return;
  try {
    const host = window.location.hostname;
    if (!LEGACY_HOSTS.has(host)) return;
    const target = new URL(
      window.location.pathname + window.location.search + window.location.hash,
      CANONICAL_SITE_URL,
    ).toString();
    window.location.replace(target);
  } catch {
    // If anything throws (e.g. URL parsing in an old WebView) just no-op —
    // the app still renders on the legacy host, which is the previous behavior.
  }
};
