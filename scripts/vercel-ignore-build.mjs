// Vercel Ignored Build Step.
// Exit 0 skips the frontend build. Exit 1 continues it.
// https://vercel.com/docs/project-configuration/project-settings#ignored-build-step

import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Shared Edge modules imported by the Vite SPA or docs bundled via import.meta.glob.
const sharedFrontendFiles = new Set([
  "supabase/functions/_shared/readdy-layout-score.ts",
]);

const bundledDocPatterns = [
  /^docs\/05-Page-Specifications\/[^/]+\.md$/,
  /^docs\/development_plan\/[^/]+\/PRD-[^/]+\.md$/,
];

function git(args) {
  return spawnSync("git", args, { encoding: "utf8" });
}

export function affectsFrontend(path) {
  const normalized = path.replaceAll("\\", "/");
  if (sharedFrontendFiles.has(normalized)) return true;
  if (bundledDocPatterns.some((pattern) => pattern.test(normalized))) return true;
  if (normalized.startsWith("supabase/")) return false;
  if (normalized.startsWith("docs/")) return false;
  if (normalized.startsWith("tests/")) return false;
  if (normalized.startsWith("scripts/")) return false;
  if (normalized.startsWith(".github/")) return false;
  if (normalized.startsWith(".cursor/")) return false;
  if (normalized.startsWith(".githooks/")) return false;
  if (normalized.endsWith(".md")) return false;
  return true;
}

function main() {
  const current = process.env.VERCEL_GIT_COMMIT_SHA || "HEAD";
  let previous = process.env.VERCEL_GIT_PREVIOUS_SHA || "";

  if (!previous) {
    const parent = git(["rev-parse", "--verify", "HEAD^"]);
    if (parent.status !== 0) {
      console.log("No previous commit; building.");
      process.exit(1);
    }
    previous = "HEAD^";
  }

  const diff = git(["diff", "--name-only", previous, current]);
  if (diff.status !== 0) {
    console.log("Could not read the git diff; building.");
    if (diff.stderr) console.log(diff.stderr.trim());
    process.exit(1);
  }

  const changed = diff.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
  const relevant = changed.filter(affectsFrontend);

  if (relevant.length === 0) {
    console.log("No frontend changes; skipping Vercel build.");
    process.exit(0);
  }

  console.log(`Frontend changes detected (${relevant.length}); building.`);
  for (const path of relevant) console.log(path);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
