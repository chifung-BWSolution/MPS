import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { pickAllowlistEmail, normalizeAllowlistEmail } from "./newActiveAllowlist.ts";

export type EnrollNewActiveResult = {
  enrolled: number;
  skipped: number;
};

type StaffLoginRow = {
  id: string;
  status: string | null;
  work_email: string | null;
  private_email: string | null;
};

const PAGE = 1000;

async function loadTakenEmails(admin: SupabaseClient): Promise<Set<string>> {
  const taken = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("users")
      .select("email")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const batch = (data || []) as { email: string | null }[];
    for (const row of batch) {
      const email = normalizeAllowlistEmail(row.email);
      if (email) taken.add(email);
    }
    if (batch.length < PAGE) break;
  }
  return taken;
}

/**
 * Insert public.users rows for staff OTC just created.
 * Call this only with sync ids that were absent before this run.
 * Existing staff, including active colleagues who use other systems, are not passed in.
 */
export async function enrollNewActiveStaff(
  admin: SupabaseClient,
  syncIds: readonly string[],
): Promise<EnrollNewActiveResult> {
  if (syncIds.length === 0) return { enrolled: 0, skipped: 0 };

  const { data, error } = await admin
    .from("staffs")
    .select("id, status, work_email, private_email")
    .in("otc_staff_sync_id", [...syncIds]);
  if (error) throw new Error(error.message);

  const staffRows = ((data || []) as StaffLoginRow[]).filter(
    (row) => (row.status || "").toLowerCase() === "active" && row.id,
  );
  if (staffRows.length === 0) return { enrolled: 0, skipped: syncIds.length };

  const { data: existing, error: existingError } = await admin
    .from("users")
    .select("staff_id")
    .in("staff_id", staffRows.map((row) => row.id));
  if (existingError) throw new Error(existingError.message);

  const alreadyListed = new Set(
    ((existing || []) as { staff_id: string }[]).map((row) => row.staff_id),
  );
  const takenEmails = await loadTakenEmails(admin);

  const inserts: { staff_id: string; email: string; role_tag: string; updated_at: string }[] = [];
  let skipped = syncIds.length - staffRows.length;
  const now = new Date().toISOString();

  for (const staff of staffRows) {
    if (alreadyListed.has(staff.id)) {
      skipped += 1;
      continue;
    }
    const email = pickAllowlistEmail(staff.work_email, staff.private_email, takenEmails);
    if (!email) {
      skipped += 1;
      continue;
    }
    takenEmails.add(email);
    alreadyListed.add(staff.id);
    inserts.push({
      staff_id: staff.id,
      email,
      role_tag: "staff",
      updated_at: now,
    });
  }

  if (inserts.length === 0) return { enrolled: 0, skipped };

  const { error: insertError } = await admin.from("users").insert(inserts);
  if (insertError) throw new Error(insertError.message);

  return { enrolled: inserts.length, skipped };
}
