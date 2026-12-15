import { CANONICAL_SITE_URL } from './siteUrl.ts';
import { progressLevelButtonLabel, type DayReportProgressLevel } from './dayReportWorkload.ts';

/** Fixed To. Override with PROJECT_PROGRESS_DIGEST_TO. */
export const PROJECT_PROGRESS_DIGEST_TO = [
  'franco.kaffa@gmail.com',
  'angel.kaffa@gmail.com',
] as const;

/** Fixed Bcc. Override with PROJECT_PROGRESS_DIGEST_BCC. */
export const PROJECT_PROGRESS_DIGEST_BCC = [
  'brandingworks.online@gmail.com',
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALERT_LEVELS = [1, 2, 3] as const;
type AlertLevel = (typeof ALERT_LEVELS)[number];

const SECTION_TITLE: Record<AlertLevel, string> = {
  1: '1 分 — 有明顯阻滯',
  2: '2 分 — 有問題,有機會解決',
  3: '3 分 — 一般，按計劃進行',
};

export type ProjectProgressDigestSource = {
  progressLevel: number;
  hours: number;
  workLabel: string;
  description: string;
  reporterName: string;
  helpNeeded?: string | null;
  hubId: string;
  hubName: string;
  relatedType: string;
  relatedRecordId: string;
  profileType?: string | null;
  clientStatus?: string | null;
  pitchingCode?: string | null;
  clientName?: string | null;
  mainPmName?: string | null;
};

export type ProjectProgressDigestRow = {
  projectId: string;
  label: string;
  url: string;
  mainPmName: string;
  progressLevel: AlertLevel;
  reporterName: string;
  hours: number;
  workLabel: string;
  description: string;
  helpNeeded: string;
};

export type ProjectProgressDigestCounts = {
  blocked: number;
  problem: number;
  steady: number;
};

export type ProjectProgressDigestEmail = {
  subject: string;
  html: string;
  text: string;
  counts: ProjectProgressDigestCounts;
  projectCount: number;
};

export function previousHongKongIsoDate(now = new Date(), today = hongKongIsoDate(now)): string {
  return shiftIsoDate(today, -1);
}

export function nextIsoDate(isoDate: string): string {
  return shiftIsoDate(isoDate, 1);
}

export function hongKongIsoDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function selectDigestAddresses(override: string | null | undefined, fallback: readonly string[]): string[] {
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

export function projectProgressDigestIdempotencyKey(coveredDate: string): string {
  return `project-progress-digest/${coveredDate}`.slice(0, 256);
}

export function formatDigestHelp(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  if (!text || text === '不需要') return '—';
  return text;
}

export function formatDigestHours(hours: number): string {
  const rounded = Math.round((Number(hours) || 0) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Linked projects only. Pitching stays off the mail. Brand is not a split. */
export function isDigestProject(source: ProjectProgressDigestSource): boolean {
  if (!source.hubId.trim()) return false;
  if (source.relatedType === 'quotation_client') {
    return source.clientStatus === 'confirmed' || source.clientStatus === 'closed';
  }
  return source.relatedType === 'webandsystem' || source.relatedType === 'vchannel';
}

export function projectProgressDigestHash(source: ProjectProgressDigestSource): string {
  if (source.relatedType === 'quotation_client' && source.relatedRecordId.trim()) {
    return `quotation/projects?id=${encodeURIComponent(source.relatedRecordId.trim())}`;
  }
  if (source.relatedType === 'webandsystem' && source.relatedRecordId.trim()) {
    const page = source.profileType === 'system' ? 'system-list' : 'list';
    return `website/${page}?id=${encodeURIComponent(source.relatedRecordId.trim())}`;
  }
  return `dashboard/project-detail?id=${encodeURIComponent(source.hubId.trim())}`;
}

export function projectProgressLabel(source: ProjectProgressDigestSource): string {
  if (source.relatedType === 'quotation_client') {
    const code = String(source.pitchingCode ?? '').trim();
    const name = String(source.clientName ?? '').trim() || String(source.hubName ?? '').trim();
    if (code && name && !name.startsWith(code)) return `${code} ${name}`;
    return name || code || '未命名項目';
  }
  return String(source.hubName ?? '').trim() || '未命名項目';
}

export function toProjectProgressDigestRows(
  sources: ProjectProgressDigestSource[],
  siteOrigin = CANONICAL_SITE_URL,
): ProjectProgressDigestRow[] {
  const origin = siteOrigin.replace(/\/$/, '');
  const rows: ProjectProgressDigestRow[] = [];
  for (const source of sources) {
    const level = alertLevel(source.progressLevel);
    if (!isDigestProject(source) || !level) continue;
    const hash = projectProgressDigestHash(source);
    rows.push({
      projectId: source.hubId.trim(),
      label: projectProgressLabel(source),
      url: `${origin}/#${hash}`,
      mainPmName: String(source.mainPmName ?? '').trim(),
      progressLevel: level,
      reporterName: String(source.reporterName ?? '').trim() || '—',
      hours: Number(source.hours) || 0,
      workLabel: String(source.workLabel ?? '').trim() || '—',
      description: String(source.description ?? '').trim() || '—',
      helpNeeded: formatDigestHelp(source.helpNeeded),
    });
  }
  return rows;
}

export function buildProjectProgressDigestEmail(input: {
  reportDate: string;
  coveredDate: string;
  rows: ProjectProgressDigestRow[];
}): ProjectProgressDigestEmail {
  const groups = groupProjects(input.rows);
  const counts: ProjectProgressDigestCounts = {
    blocked: groups.filter((group) => group.worst === 1).length,
    problem: groups.filter((group) => group.worst === 2).length,
    steady: groups.filter((group) => group.worst === 3).length,
  };
  const subject = `MPS 項目進度（${input.coveredDate}）阻滯 ${counts.blocked} · 有問題 ${counts.problem} · 一般 ${counts.steady}`;
  return {
    subject,
    html: renderHtml(input.reportDate, input.coveredDate, groups, subject),
    text: renderText(input.reportDate, input.coveredDate, groups, subject),
    counts,
    projectCount: groups.length,
  };
}

type ProjectGroup = {
  projectId: string;
  label: string;
  url: string;
  mainPmName: string;
  worst: AlertLevel;
  lines: ProjectProgressDigestRow[];
};

function groupProjects(rows: ProjectProgressDigestRow[]): ProjectGroup[] {
  const grouped = new Map<string, ProjectGroup>();
  for (const row of rows) {
    const level = alertLevel(row.progressLevel);
    if (!level) continue;
    const existing = grouped.get(row.projectId);
    if (!existing) {
      grouped.set(row.projectId, {
        projectId: row.projectId,
        label: row.label,
        url: row.url,
        mainPmName: row.mainPmName,
        worst: level,
        lines: [row],
      });
      continue;
    }
    existing.lines.push(row);
    if (level < existing.worst) existing.worst = level;
  }
  return [...grouped.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh-Hant') || a.projectId.localeCompare(b.projectId));
}

function renderHtml(reportDate: string, coveredDate: string, groups: ProjectGroup[], subject: string): string {
  const sections = ALERT_LEVELS.map((level) => {
    const projects = groups.filter((group) => group.worst === level);
    if (projects.length === 0) return '';
    const blocks = projects.map((project) => renderProjectHtml(project)).join('');
    return `<h2 style="margin:28px 0 12px;font-size:18px;line-height:1.4;color:#0d1a2d;">${escapeHtml(SECTION_TITLE[level])}（${projects.length} 個項目）</h2>${blocks}`;
  }).join('');
  const body = sections || '<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#0d1a2d;">前一個香港日沒有符合的項目。</p>';
  return `<!DOCTYPE html>
<html lang="zh-Hant">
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
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0d1a2d;">MPS 項目進度</h1>
              <p style="margin:0 0 4px;font-size:14px;line-height:1.6;color:#0d1a2d;">報告日期：${escapeHtml(reportDate)}（香港時間）</p>
              <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#0d1a2d;">涵蓋工時日期：${escapeHtml(coveredDate)}</p>
              <p style="margin:0;font-size:14px;line-height:1.7;color:#0d1a2d;">只列有人在工時報告把「項目進度程度」評為 1、2 或 3 的項目。4 大致順利、5 非常順利不列。未連結項目、提案不列。</p>
              <p style="margin:8px 0 0;font-size:14px;line-height:1.7;color:#0d1a2d;">同一項目當日有多過一次 1–3，只出現在最差分數那一節，表內列出每一次。</p>
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 24px;border-top:1px solid #d7dee8;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#4b5b70;">此郵件由 MPS 於每個工作天 08:00（香港時間）自動發送。前一個香港日沒有符合的項目時不會寄出。</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderProjectHtml(project: ProjectGroup): string {
  const lines = [...project.lines].sort(compareLines);
  const pm = project.mainPmName || '—';
  const rows = lines.map((line) => `<tr>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(progressLevelButtonLabel(line.progressLevel as DayReportProgressLevel))}</td>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(line.reporterName)}</td>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(formatDigestHours(line.hours))}</td>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(line.workLabel)}</td>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(line.description)}</td>
    <td style="padding:8px 10px;border:1px solid #d7dee8;font-size:13px;line-height:1.5;color:#0d1a2d;">${escapeHtml(line.helpNeeded)}</td>
  </tr>`).join('');
  return `<div style="margin:0 0 22px;">
    <p style="margin:0 0 4px;font-size:15px;line-height:1.5;"><a href="${escapeHtml(project.url)}" style="color:#1d4ed8;font-weight:700;text-decoration:underline;">${escapeHtml(project.label)}</a></p>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#4b5b70;">主要 PM ${escapeHtml(pm)} · 當日最差 ${project.worst} 分</p>
    <table role="table" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">
      <thead>
        <tr>
          ${headerCell('評分')}${headerCell('報告人')}${headerCell('工時')}${headerCell('工作')}${headerCell('描述')}${headerCell('需要協助')}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function renderText(reportDate: string, coveredDate: string, groups: ProjectGroup[], subject: string): string {
  const lines = [
    subject,
    '',
    `報告日期：${reportDate}（香港時間）`,
    `涵蓋工時日期：${coveredDate}`,
    '',
    '只列有人在工時報告把「項目進度程度」評為 1、2 或 3 的項目。4 大致順利、5 非常順利不列。未連結項目、提案不列。',
    '同一項目當日有多過一次 1–3，只出現在最差分數那一節，表內列出每一次。',
    '',
  ];
  for (const level of ALERT_LEVELS) {
    const projects = groups.filter((group) => group.worst === level);
    if (projects.length === 0) continue;
    lines.push(`${SECTION_TITLE[level]}（${projects.length} 個項目）`);
    for (const project of projects) {
      lines.push(project.label);
      lines.push(project.url);
      lines.push(`主要 PM ${project.mainPmName || '—'} · 當日最差 ${project.worst} 分`);
      for (const line of [...project.lines].sort(compareLines)) {
        lines.push(`${progressLevelButtonLabel(line.progressLevel as DayReportProgressLevel)}｜${line.reporterName}｜${formatDigestHours(line.hours)}｜${line.workLabel}｜${line.description}｜${line.helpNeeded}`);
      }
      lines.push('');
    }
  }
  lines.push('此郵件由 MPS 於每個工作天 08:00（香港時間）自動發送。');
  return lines.join('\n');
}

function headerCell(label: string): string {
  return `<th scope="col" style="padding:8px 10px;border:1px solid #d7dee8;background:#eef3f8;font-size:13px;line-height:1.4;text-align:left;color:#0d1a2d;">${escapeHtml(label)}</th>`;
}

function compareLines(a: ProjectProgressDigestRow, b: ProjectProgressDigestRow): number {
  return a.progressLevel - b.progressLevel || a.reporterName.localeCompare(b.reporterName, 'zh-Hant');
}

function alertLevel(value: number): AlertLevel | null {
  if (value === 1 || value === 2 || value === 3) return value;
  return null;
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
