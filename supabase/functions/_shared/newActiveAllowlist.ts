/** A staff row this sync is about to write. */
export type AllowlistSyncRow = {
  otcStaffSyncId: string;
  status: "active" | "inactive";
};

/**
 * Allowlist only people OTC is adding for the first time, and only while they
 * are active. Staff already stored in MPS stay off the list even if they are
 * active in the company directory.
 */
export function selectNewActiveSyncIds(
  rows: readonly AllowlistSyncRow[],
  existingSyncIds: ReadonlySet<string>,
): string[] {
  const selected: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.otcStaffSyncId.trim();
    if (!id || seen.has(id)) continue;
    if (row.status !== "active") continue;
    if (existingSyncIds.has(id)) continue;
    seen.add(id);
    selected.push(id);
  }
  return selected;
}

export function normalizeAllowlistEmail(email: string | null | undefined): string {
  return (email || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "")
    .toLowerCase()
    .trim();
}

/** Work mailbox first. A private mailbox is used only when work email is empty. */
export function pickAllowlistEmail(
  workEmail: string | null | undefined,
  privateEmail: string | null | undefined,
  taken: ReadonlySet<string>,
): string | null {
  const work = normalizeAllowlistEmail(workEmail);
  if (work && !taken.has(work)) return work;
  const personal = normalizeAllowlistEmail(privateEmail);
  if (personal && personal !== work && !taken.has(personal)) return personal;
  return null;
}
