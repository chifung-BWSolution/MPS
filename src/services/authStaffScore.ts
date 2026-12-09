export function normalizeLoginEmail(email: string | null | undefined): string {
  return (email || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .toLowerCase()
    .trim();
}

export function scoreWhitelistCandidate(opts: {
  staffActive: boolean;
  emailMatch?: boolean;
  /** staffs.work_email or staffs.private_email is this login email. */
  ownsMailbox?: boolean;
  /** This allowlist row is already linked to the current Auth user. */
  linkedToSession?: boolean;
}): number {
  let score = 0;
  if (opts.staffActive) score += 100;
  if (opts.ownsMailbox) score += 80;
  if (opts.linkedToSession) score += 40;
  if (opts.emailMatch) score += 30;
  return score;
}

export function pickPreferredWhitelistRow<T>(
  rows: T[],
  scoreOf: (row: T) => number,
): T | null {
  if (rows.length === 0) return null;
  const scored = rows.map((row) => ({ row, score: scoreOf(row) }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.row ?? null;
}
