import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  failJson,
  guardMethod,
  okJson,
  requireServiceRole,
  serviceClient,
} from "../_shared/contentAuth.ts";
import {
  fetchRepoFile,
  fetchRepoTree,
  githubToken,
  resolveRepoRef,
} from "../_shared/devSkillGithub.ts";
import { translateSkillFiles } from "../_shared/devSkillTranslate.ts";
import { discoverSkillsFromTree, relativeSkillFiles } from "../../../src/lib/devSkills/discover.ts";
import { githubSkillSourceUrl } from "../../../src/lib/devSkills/githubUrl.ts";
import {
  DEV_SKILL_SYNC_MAX_ATTEMPTS,
  DEV_SKILL_SYNC_TIME_BUDGET_MS,
  DEV_SKILL_SYNC_TRANSLATE_RESERVE_MS,
  finalizeTranslatedSkillPack,
  nextSkillSyncBatch,
  originalSkillFilesChanged,
  skillSyncUpdatePayload,
  skillSyncWeekKey,
} from "../../../src/lib/devSkills/sync.ts";
import { asSkillFiles, type DevSkillFiles } from "../../../src/lib/devSkills/types.ts";

/**
 * 志豐開發規則 · 每週一 06:00 香港時間重新整理已匯入的 GitHub skills。
 * verify_jwt = true：cron 送 service_role JWT。函式內再拒絕非 service_role。
 * 不匯入新 skill，失敗時保留現有譯文。
 */

const FEATURE = "dev-skill-sync";
const LOCK_MS = 3 * 60 * 1000;
const OPEN_STATUSES = ["pending", "checking", "translating"] as const;

type Db = ReturnType<typeof serviceClient>;

interface SkillRow {
  id: string;
  skill_name: string;
  source_kind: string;
  github_owner: string | null;
  github_repo: string | null;
  github_path: string | null;
  github_ref: string | null;
  github_sha: string | null;
  original_files: unknown;
}

interface JobRow {
  id: string;
  skill_id: string;
  week_key: string;
  status: string;
  github_sha: string;
  original_files: unknown;
  translated_files: unknown;
  error: string | null;
  attempts: number;
  locked_until: string | null;
}

function remainingMs(startedAt: number): number {
  return DEV_SKILL_SYNC_TIME_BUDGET_MS - (Date.now() - startedAt);
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}

async function enqueueCurrentWeek(db: Db, weekKey: string): Promise<number> {
  const { count, error: countError } = await db
    .from("dev_skill_sync_jobs")
    .select("id", { count: "exact", head: true })
    .eq("week_key", weekKey);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) > 0) return 0;

  const { data: skills, error: skillError } = await db.from("dev_skills").select("id").eq("source_kind", "github");
  if (skillError) throw new Error(skillError.message);
  const rows = (skills ?? []).map((skill) => ({
    skill_id: skill.id as string,
    week_key: weekKey,
    status: "pending",
  }));
  if (rows.length === 0) return 0;

  const { error: insertError } = await db
    .from("dev_skill_sync_jobs")
    .upsert(rows, { onConflict: "skill_id,week_key", ignoreDuplicates: true });
  if (insertError) throw new Error(insertError.message);
  return rows.length;
}

async function claimNextJob(db: Db): Promise<JobRow | null> {
  const nowIso = new Date().toISOString();
  const { data, error } = await db
    .from("dev_skill_sync_jobs")
    .select("id, skill_id, week_key, status, github_sha, original_files, translated_files, error, attempts, locked_until")
    .in("status", [...OPEN_STATUSES])
    .or(`locked_until.is.null,locked_until.lt."${nowIso}"`)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;

  const job = data as JobRow;
  const nextStatus = job.status === "translating" ? "translating" : "checking";
  const lockedUntil = new Date(Date.now() + LOCK_MS).toISOString();
  const { data: claimed, error: claimError } = await db
    .from("dev_skill_sync_jobs")
    .update({
      status: nextStatus,
      locked_until: lockedUntil,
    })
    .eq("id", job.id)
    .eq("status", job.status)
    .or(`locked_until.is.null,locked_until.lt."${nowIso}"`)
    .select("id, skill_id, week_key, status, github_sha, original_files, translated_files, error, attempts, locked_until")
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  return (claimed as JobRow | null) ?? null;
}

async function loadSkill(db: Db, skillId: string): Promise<SkillRow> {
  const { data, error } = await db
    .from("dev_skills")
    .select("id, skill_name, source_kind, github_owner, github_repo, github_path, github_ref, github_sha, original_files")
    .eq("id", skillId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("這個 skill 已不存在");
  return data as SkillRow;
}

async function markSkillChecked(db: Db, skillId: string, errorText: string | null, sha?: string): Promise<void> {
  const patch: Record<string, unknown> = {
    last_github_checked_at: new Date().toISOString(),
    last_github_sync_error: errorText,
  };
  if (sha) patch.github_sha = sha;
  const { error } = await db.from("dev_skills").update(patch).eq("id", skillId);
  if (error) throw new Error(error.message);
}

async function finishJob(
  db: Db,
  jobId: string,
  status: "done" | "skipped" | "failed",
  errorText: string | null,
): Promise<void> {
  const { error } = await db
    .from("dev_skill_sync_jobs")
    .update({
      status,
      error: errorText,
      locked_until: null,
    })
    .eq("id", jobId);
  if (error) throw new Error(error.message);
}

async function retryOrFail(db: Db, job: JobRow, skillId: string, message: string): Promise<void> {
  const attempts = job.attempts + 1;
  if (attempts >= DEV_SKILL_SYNC_MAX_ATTEMPTS) {
    await finishJob(db, job.id, "failed", message);
    await markSkillChecked(db, skillId, message);
    return;
  }
  const nextStatus = job.status === "translating" ? "translating" : "pending";
  const { error } = await db
    .from("dev_skill_sync_jobs")
    .update({
      status: nextStatus,
      attempts,
      error: message,
      locked_until: null,
    })
    .eq("id", job.id);
  if (error) throw new Error(error.message);
}

function githubCoords(skill: SkillRow): { owner: string; repo: string; path: string; ref: string } {
  const owner = String(skill.github_owner || "").trim();
  const repo = String(skill.github_repo || "").trim();
  const path = String(skill.github_path || "").trim();
  const ref = String(skill.github_ref || "").trim();
  if (!owner || !repo || !ref) throw new Error("這個 GitHub skill 缺少來源資料");
  return { owner, repo, path, ref };
}

async function fetchImportedSkillFiles(skill: SkillRow, sha: string, token: string): Promise<DevSkillFiles> {
  const coords = githubCoords(skill);
  const tree = await fetchRepoTree(coords.owner, coords.repo, sha, token);
  const discovered = discoverSkillsFromTree(tree, {
    repo: coords.repo,
    pathHint: coords.path,
  });
  const match = discovered.find((item) => item.skillPath === coords.path);
  if (!match) throw new Error("GitHub 已找不到這個 skill");

  const files: DevSkillFiles = {};
  for (const path of relativeSkillFiles(match)) {
    const fullPath = match.skillPath ? `${match.skillPath}/${path}` : path;
    files[path] = await fetchRepoFile(coords.owner, coords.repo, fullPath, sha, token);
  }
  if (!files["SKILL.md"]) throw new Error("GitHub 已找不到這個 skill 的 SKILL.md");
  return files;
}

async function checkJob(db: Db, job: JobRow, skill: SkillRow, token: string): Promise<"skipped" | "translating"> {
  const coords = githubCoords(skill);
  const { sha } = await resolveRepoRef(coords.owner, coords.repo, coords.ref, token);
  if (skill.github_sha && skill.github_sha === sha) {
    await markSkillChecked(db, skill.id, null, sha);
    await finishJob(db, job.id, "skipped", null);
    return "skipped";
  }

  const fetched = await fetchImportedSkillFiles(skill, sha, token);
  const stored = asSkillFiles(skill.original_files);
  if (!originalSkillFilesChanged(stored, fetched)) {
    await markSkillChecked(db, skill.id, null, sha);
    await finishJob(db, job.id, "skipped", null);
    return "skipped";
  }

  const { error } = await db
    .from("dev_skill_sync_jobs")
    .update({
      status: "translating",
      github_sha: sha,
      original_files: fetched,
      translated_files: {},
      error: null,
    })
    .eq("id", job.id);
  if (error) throw new Error(error.message);
  job.status = "translating";
  job.github_sha = sha;
  job.original_files = fetched;
  job.translated_files = {};
  return "translating";
}

async function translateJobBatch(db: Db, job: JobRow, skill: SkillRow): Promise<"translating" | "done"> {
  const originalFiles = asSkillFiles(job.original_files);
  const translatedFiles = asSkillFiles(job.translated_files);
  const batch = nextSkillSyncBatch(originalFiles, translatedFiles);
  if (batch.length === 0) {
    await commitTranslatedSkill(db, job, skill, originalFiles, translatedFiles);
    return "done";
  }

  const slice: DevSkillFiles = {};
  for (const path of batch) slice[path] = originalFiles[path];
  const translated = await translateSkillFiles(slice, FEATURE);
  const merged = { ...translatedFiles, ...translated };

  const { error } = await db
    .from("dev_skill_sync_jobs")
    .update({
      status: "translating",
      translated_files: merged,
      error: null,
    })
    .eq("id", job.id);
  if (error) throw new Error(error.message);
  job.translated_files = merged;

  if (nextSkillSyncBatch(originalFiles, merged).length === 0) {
    await commitTranslatedSkill(db, job, skill, originalFiles, merged);
    return "done";
  }
  return "translating";
}

async function commitTranslatedSkill(
  db: Db,
  job: JobRow,
  skill: SkillRow,
  originalFiles: DevSkillFiles,
  translatedFiles: DevSkillFiles,
): Promise<void> {
  const finalized = finalizeTranslatedSkillPack(originalFiles, translatedFiles, skill.skill_name);
  if (!finalized.ok) throw new Error(finalized.error);

  const coords = githubCoords(skill);
  const sourceUrl = githubSkillSourceUrl(
    { owner: coords.owner, repo: coords.repo, ref: coords.ref, path: coords.path },
    coords.path,
    coords.ref,
  );
  const payload = skillSyncUpdatePayload({
    skillName: finalized.skillName,
    title: finalized.title,
    description: finalized.description,
    sourceUrl,
    githubSha: job.github_sha,
    files: finalized.files,
    originalFiles,
  });
  const { error } = await db.from("dev_skills").update(payload).eq("id", skill.id);
  if (error) throw new Error(error.message);
  await finishJob(db, job.id, "done", null);
}

Deno.serve(async (req) => {
  const guarded = guardMethod(req);
  if (guarded) return guarded;
  const denied = requireServiceRole(req);
  if (denied) return denied;

  const startedAt = Date.now();
  const weekKey = skillSyncWeekKey();
  const db = serviceClient();
  const token = githubToken();

  try {
    const enqueued = await enqueueCurrentWeek(db, weekKey);
    let processed = 0;
    let skipped = 0;
    let translated = 0;
    let failed = 0;

    while (remainingMs(startedAt) > 5_000) {
      const job = await claimNextJob(db);
      if (!job) break;

      let skill: SkillRow | null = null;
      try {
        skill = await loadSkill(db, job.skill_id);
        if (skill.source_kind !== "github") {
          await finishJob(db, job.id, "skipped", null);
          skipped += 1;
          continue;
        }
        if (job.status !== "translating") {
          const result = await checkJob(db, job, skill, token);
          processed += 1;
          if (result === "skipped") {
            skipped += 1;
            continue;
          }
        }

        if (remainingMs(startedAt) < DEV_SKILL_SYNC_TRANSLATE_RESERVE_MS) {
          await db
            .from("dev_skill_sync_jobs")
            .update({ locked_until: null })
            .eq("id", job.id);
          break;
        }

        const result = await translateJobBatch(db, job, skill);
        processed += 1;
        if (result === "done") translated += 1;
        await db
          .from("dev_skill_sync_jobs")
          .update({ locked_until: null })
          .eq("id", job.id)
          .in("status", [...OPEN_STATUSES]);
      } catch (error) {
        failed += 1;
        const message = errorMessage(error);
        try {
          await retryOrFail(db, job, job.skill_id, message);
        } catch {
          // Keep going so one job write failure does not stop the rest of the tick.
        }
      }
    }

    return okJson({
      weekKey,
      enqueued,
      processed,
      skipped,
      translated,
      failed,
    });
  } catch (error) {
    return failJson(500, "sync_failed", errorMessage(error));
  }
});
