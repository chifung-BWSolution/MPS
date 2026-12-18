import { formatInstagramDisplay, instagramProfileUrl } from './instagram.ts';
import { CANONICAL_SITE_URL } from './siteUrl.ts';

/** Fixed To. Override with KOL_NEW_APPLY_TO. */
export const KOL_NEW_APPLY_TO = [
  'franco.kaffa@gmail.com',
  'angel.kaffa@gmail.com',
] as const;

/** Fixed Bcc. Override with KOL_NEW_APPLY_BCC. */
export const KOL_NEW_APPLY_BCC = [
  'brandingworks.online@gmail.com',
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HONG_KONG_TIME_ZONE = 'Asia/Hong_Kong';
const SEND_MINUTES = 8 * 60;

const SOURCE_LABELS: Record<string, string> = {
  artist_form: '藝人表單',
  emailmeform: 'EmailMeForm',
  foodies: 'Foodies',
  beauty100: 'Beauty 100',
  Beauty100: 'Beauty 100',
  beauty18: '新美容',
};

const SOURCE_RANK: Record<string, number> = {
  artist_form: 0,
  '手動新增': 1,
  emailmeform: 2,
  foodies: 3,
  beauty100: 4,
  Beauty100: 4,
  beauty18: 5,
};

const STATUS_LABELS: Record<string, string> = {
  pending_review: '待審核',
  auto_passed: '自動通過',
  approved: '已批准',
  added_to_db: '已加入資料庫',
  rejected: '已拒絕',
};

const TALENT_CATEGORY_LABELS: Record<string, string> = {
  photo_model: '平面拍攝模特兒',
  event_model: '活動模特兒',
  host: '主持人（上台型）',
  vo: 'VO（聲音演出）',
  self_media: '自媒體 / 直播藝人',
};

export type KolApplyDigestWindow = {
  /** Inclusive start. 08:00 Hong Kong, stored as UTC. */
  startIso: string;
  /** Exclusive end. 08:00 Hong Kong, stored as UTC. */
  endIso: string;
  startLabel: string;
  endLabel: string;
  /** Hong Kong date of the 08:00 send. */
  reportDate: string;
};

export type KolApplyDigestRow = {
  id: string;
  name: string | null;
  nameEn: string | null;
  email: string | null;
  phone: string | null;
  instagramAccount: string | null;
  instagramFollowers: number | null;
  specialty: string | null;
  blogThemes: string[] | null;
  talentCategories: string[] | null;
  auditStatus: string | null;
  source: string | null;
  createdAt: string;
};

export type KolApplyDigestSourceCount = {
  key: string;
  label: string;
  count: number;
};

export type KolApplyDigestEmail = {
  subject: string;
  html: string;
  text: string;
  count: number;
  sources: KolApplyDigestSourceCount[];
};

type SourceGroup = {
  key: string;
  label: string;
  listLabel: string;
  hash: string;
  rows: KolApplyDigestRow[];
};

export function kolApplyDigestWindow(now = new Date()): KolApplyDigestWindow {
  const today = hongKongIsoDate(now);
  const endDate = hongKongMinutes(now) >= SEND_MINUTES ? today : shiftIsoDate(today, -1);
  const startDate = shiftIsoDate(endDate, -daysBackToPreviousWeekday(hongKongWeekday(endDate)));
  return {
    startIso: `${startDate}T00:00:00.000Z`,
    endIso: `${endDate}T00:00:00.000Z`,
    startLabel: `${startDate} 08:00`,
    endLabel: `${endDate} 08:00`,
    reportDate: endDate,
  };
}

export function kolNewApplyIdempotencyKey(reportDate: string): string {
  return `kol-new-apply/${reportDate}`.slice(0, 256);
}

export function selectKolApplyAddresses(
  override: string | null | undefined,
  fallback: readonly string[],
): string[] {
  const source = String(override ?? '').trim()
    ? String(override).split(/[,;\s]+/)
    : fallback;
  const seen = new Set<string>();
  const addresses: string[] = [];
  for (const item of source) {
    const email = String(item ?? '').trim();
    const key = email.toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(key)) continue;
    seen.add(key);
    addresses.push(email);
  }
  return addresses;
}

export function kolApplySourceLabel(source: string | null | undefined): string {
  const key = String(source ?? '').trim();
  if (!key) return '未填來源';
  return SOURCE_LABELS[key] ?? key;
}

export function kolApplyStatusLabel(status: string | null | undefined): string {
  const key = String(status ?? '').trim();
  if (!key) return '—';
  return STATUS_LABELS[key] ?? key;
}

export function formatKolApplyFollowers(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const count = Number(value);
  if (count >= 10000) {
    const wan = count / 10000;
    const text = wan >= 10 ? wan.toFixed(0) : wan.toFixed(1).replace(/\.0$/, '');
    return `${text}萬`;
  }
  return count.toLocaleString('en-US');
}

export function formatKolApplyDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HONG_KONG_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year')}-${pick('month')}-${pick('day')} ${hour}:${pick('minute')}`;
}

export function buildKolNewApplyEmail(input: {
  window: KolApplyDigestWindow;
  rows: KolApplyDigestRow[];
  siteOrigin?: string;
}): KolApplyDigestEmail {
  const origin = (input.siteOrigin || CANONICAL_SITE_URL).replace(/\/$/, '');
  const groups = groupBySource(input.rows);
  const sources = groups.map((group) => ({ key: group.key, label: group.label, count: group.rows.length }));
  const count = sources.reduce((sum, source) => sum + source.count, 0);
  const subject = `KOL 新申請（${input.window.reportDate}）共 ${count} 筆`;
  return {
    subject,
    html: renderHtml(input.window, groups, origin, subject, count),
    text: renderText(input.window, groups, origin, subject, count),
    count,
    sources,
  };
}

function groupBySource(rows: KolApplyDigestRow[]): SourceGroup[] {
  const grouped = new Map<string, KolApplyDigestRow[]>();
  for (const row of rows) {
    const key = String(row.source ?? '').trim();
    const list = grouped.get(key);
    if (list) list.push(row);
    else grouped.set(key, [row]);
  }
  return [...grouped.entries()]
    .map(([key, items]) => ({
      key,
      label: kolApplySourceLabel(key),
      listLabel: key === 'artist_form' ? '開啟新增與面試' : '開啟 KOL申請列表',
      hash: key === 'artist_form' ? 'talent/invite' : 'talent/kol-apply',
      rows: [...items].sort(compareRows),
    }))
    .sort((a, b) => sourceRank(a.key) - sourceRank(b.key) || a.label.localeCompare(b.label, 'zh-Hant') || a.key.localeCompare(b.key));
}

function renderHtml(
  window: KolApplyDigestWindow,
  groups: SourceGroup[],
  origin: string,
  subject: string,
  count: number,
): string {
  const summary = count === 0
    ? '這個時段沒有新申請。'
    : `共 ${count} 筆。${groups.map((group) => `${group.label} ${group.rows.length} 筆`).join(' · ')}。`;
  const sections = groups.map((group) => renderGroupHtml(group, origin)).join('')
    || '<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#0d1a2d;">這個時段沒有新申請。</p>';
  return `<!DOCTYPE html>
<html lang="zh-Hant" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f7fb;color:#0d1a2d;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(subject)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7fb;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="760" cellpadding="0" cellspacing="0" border="0" style="width:760px;max-width:760px;background:#ffffff;border:1px solid #d7dee8;">
          <tr>
            <td style="padding:28px 28px 8px;">
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0d1a2d;">KOL 新申請</h1>
              <p style="margin:0 0 4px;font-size:14px;line-height:1.6;color:#0d1a2d;">報告日期：${escapeHtml(window.reportDate)}（香港時間）</p>
              <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#0d1a2d;">涵蓋：${escapeHtml(window.startLabel)} 至 ${escapeHtml(window.endLabel)}（香港時間）</p>
              <p style="margin:0;font-size:14px;line-height:1.7;color:#0d1a2d;">以下是這段時間新建立的申請，按申請來源分開。星期一由上星期五 08:00 起計，週末的新申請會在星期一列出。</p>
              <p style="margin:8px 0 0;font-size:14px;line-height:1.7;color:#0d1a2d;">${escapeHtml(summary)}</p>
              ${sections}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 24px;border-top:1px solid #d7dee8;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#4b5b70;">此郵件由 MPS 於每個工作天 08:00（香港時間）自動發送。沒有新申請時不會寄出。</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderGroupHtml(group: SourceGroup, origin: string): string {
  const url = `${origin}/#${group.hash}`;
  const rows = group.rows.map((row) => renderRowHtml(row)).join('');
  return `<h2 style="margin:28px 0 8px;font-size:18px;line-height:1.4;color:#0d1a2d;">${escapeHtml(group.label)}（${group.rows.length} 筆）</h2>
<p style="margin:0 0 10px;font-size:13px;line-height:1.5;"><a href="${escapeHtml(url)}" style="color:#1d4ed8;font-weight:700;text-decoration:underline;">${escapeHtml(group.listLabel)}</a></p>
<table role="table" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">
  <thead>
    <tr>
      ${headerCell('姓名')}${headerCell('聯絡')}${headerCell('IG')}${headerCell('範疇')}${headerCell('狀態')}${headerCell('建立時間')}
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>`;
}

function renderRowHtml(row: KolApplyDigestRow): string {
  return `<tr>
    <td style="${cellStyle}">${escapeHtml(displayName(row))}</td>
    <td style="${cellStyle}">${contactHtml(row)}</td>
    <td style="${cellStyle}">${instagramHtml(row)}</td>
    <td style="${cellStyle}">${escapeHtml(scopeText(row))}</td>
    <td style="${cellStyle}">${escapeHtml(kolApplyStatusLabel(row.auditStatus))}</td>
    <td style="${cellStyle}">${escapeHtml(formatKolApplyDateTime(row.createdAt))}</td>
  </tr>`;
}

function renderText(
  window: KolApplyDigestWindow,
  groups: SourceGroup[],
  origin: string,
  subject: string,
  count: number,
): string {
  const lines = [
    subject,
    '',
    `報告日期：${window.reportDate}（香港時間）`,
    `涵蓋：${window.startLabel} 至 ${window.endLabel}（香港時間）`,
    '',
    '以下是這段時間新建立的申請，按申請來源分開。星期一由上星期五 08:00 起計，週末的新申請會在星期一列出。',
    '',
  ];
  if (count === 0) {
    lines.push('這個時段沒有新申請。');
  } else {
    lines.push(`共 ${count} 筆。${groups.map((group) => `${group.label} ${group.rows.length} 筆`).join(' · ')}。`);
    lines.push('');
    for (const group of groups) {
      lines.push(`${group.label}（${group.rows.length} 筆）`);
      lines.push(`${group.listLabel}：${origin}/#${group.hash}`);
      for (const row of group.rows) {
        lines.push([
          displayName(row),
          contactText(row).replace(/\n/g, ' / '),
          instagramText(row),
          scopeText(row),
          kolApplyStatusLabel(row.auditStatus),
          formatKolApplyDateTime(row.createdAt),
        ].join('｜'));
      }
      lines.push('');
    }
  }
  lines.push('此郵件由 MPS 於每個工作天 08:00（香港時間）自動發送。沒有新申請時不會寄出。');
  return lines.join('\n');
}

function instagramHtml(row: KolApplyDigestRow): string {
  const label = formatInstagramDisplay(row.instagramAccount);
  const followers = formatKolApplyFollowers(row.instagramFollowers);
  if (!label) return escapeHtml(followers === '—' ? '—' : `粉絲 ${followers}`);
  const url = instagramProfileUrl(row.instagramAccount);
  const handle = url
    ? `<a href="${escapeHtml(url)}" style="color:#1d4ed8;text-decoration:underline;">${escapeHtml(label)}</a>`
    : escapeHtml(label);
  const followerLine = followers === '—' ? '' : `<br />粉絲 ${escapeHtml(followers)}`;
  return `${handle}${followerLine}`;
}

function instagramText(row: KolApplyDigestRow): string {
  const label = formatInstagramDisplay(row.instagramAccount);
  const followers = formatKolApplyFollowers(row.instagramFollowers);
  if (!label) return followers === '—' ? '—' : `粉絲 ${followers}`;
  return followers === '—' ? label : `${label} 粉絲 ${followers}`;
}

function displayName(row: KolApplyDigestRow): string {
  const name = String(row.name ?? '').trim();
  const nameEn = String(row.nameEn ?? '').trim();
  if (name && nameEn && name !== nameEn) return `${name}（${nameEn}）`;
  return name || nameEn || '未填姓名';
}

function contactLines(row: KolApplyDigestRow): string[] {
  return [String(row.phone ?? '').trim(), String(row.email ?? '').trim()].filter(Boolean);
}

function contactHtml(row: KolApplyDigestRow): string {
  const lines = contactLines(row).map((line) => escapeHtml(line));
  return lines.length > 0 ? lines.join('<br />') : '—';
}

function contactText(row: KolApplyDigestRow): string {
  const lines = contactLines(row);
  return lines.length > 0 ? lines.join('\n') : '—';
}

function scopeText(row: KolApplyDigestRow): string {
  const parts: string[] = [];
  const talents = (row.talentCategories ?? []).map((item) => talentLabel(item)).filter(Boolean);
  if (talents.length) parts.push(talents.join('、'));
  const themes = (row.blogThemes ?? []).map((item) => String(item ?? '').trim()).filter(Boolean);
  if (themes.length) parts.push(themes.join('、'));
  const specialty = String(row.specialty ?? '').trim();
  if (specialty && !parts.some((part) => part.includes(specialty))) parts.push(specialty);
  return parts.join(' · ') || '—';
}

function talentLabel(value: string): string {
  const key = String(value ?? '').trim();
  if (!key) return '';
  return TALENT_CATEGORY_LABELS[key] ?? key;
}

function sourceRank(key: string): number {
  if (!key) return 10000;
  return SOURCE_RANK[key] ?? 100;
}

function compareRows(a: KolApplyDigestRow, b: KolApplyDigestRow): number {
  const time = createdAtMillis(a.createdAt) - createdAtMillis(b.createdAt);
  if (time !== 0) return time;
  return displayName(a).localeCompare(displayName(b), 'zh-Hant') || a.id.localeCompare(b.id);
}

function createdAtMillis(iso: string): number {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function headerCell(label: string): string {
  return `<th scope="col" style="padding:8px 10px;border:1px solid #d7dee8;background:#eef3f8;font-size:13px;line-height:1.4;text-align:left;color:#0d1a2d;">${escapeHtml(label)}</th>`;
}

const cellStyle = 'padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;vertical-align:top;';

function hongKongIsoDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: HONG_KONG_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function hongKongMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: HONG_KONG_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

function hongKongWeekday(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return 0;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)).getUTCDay();
}

function daysBackToPreviousWeekday(weekday: number): number {
  if (weekday === 1) return 3;
  if (weekday === 0) return 2;
  return 1;
}

function shiftIsoDate(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
