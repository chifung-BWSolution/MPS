import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  bearerToken,
  failJson,
  guardMethod,
  okJson,
  readBody,
  requireActor,
  SUPABASE_ANON_KEY,
} from "../_shared/contentAuth.ts";
import {
  fetchRepoFile,
  fetchRepoTree,
  githubToken,
  resolveRepoRef,
} from "../_shared/devSkillGithub.ts";
import { translateSkillFiles } from "../_shared/devSkillTranslate.ts";
import { discoverSkillsFromTree, relativeSkillFiles } from "../../../src/lib/devSkills/discover.ts";
import { parseSkillFrontmatter } from "../../../src/lib/devSkills/frontmatter.ts";
import { githubSkillSourceUrl, parseGitHubSkillUrl } from "../../../src/lib/devSkills/githubUrl.ts";
import { normalizeSkillName } from "../../../src/lib/devSkills/slug.ts";
import { finalizeTranslatedSkillPack, titleFromSkillMarkdown } from "../../../src/lib/devSkills/sync.ts";

/**
 * 志豐開發規則 · 從 GitHub 匯入 Agent Skill。
 * verify_jwt = false：登入 token 是 ES256。函式內 requireActor()，拒絕 anon key。
 */

const FEATURE = "dev-skill-import";
const MAX_SKILLS = 20;

Deno.serve(async (req) => {
  const guarded = guardMethod(req);
  if (guarded) return guarded;

  const token = bearerToken(req);
  if (SUPABASE_ANON_KEY && token === SUPABASE_ANON_KEY) {
    return failJson(401, "invalid_session", "需要登入，不接受 anon key");
  }
  const actor = await requireActor(req);
  if (actor.response) return actor.response;
  if (!actor.actor || actor.actor.kind !== "user") {
    return failJson(401, "invalid_session", "需要登入後才能匯入 skill");
  }

  const body = await readBody<{
    action?: string;
    url?: string;
    skillPaths?: unknown;
    filePaths?: unknown;
  }>(req);
  const action = String(body.action || "").trim();
  const parsed = parseGitHubSkillUrl(String(body.url || ""));
  if (!parsed) return failJson(400, "invalid_url", "請貼上 GitHub 儲存庫或 skill 網址");

  try {
    const ghToken = githubToken();
    const { ref, sha } = await resolveRepoRef(parsed.owner, parsed.repo, parsed.ref, ghToken);
    const tree = await fetchRepoTree(parsed.owner, parsed.repo, sha, ghToken);
    const discovered = discoverSkillsFromTree(tree, { repo: parsed.repo, pathHint: parsed.path }).slice(0, MAX_SKILLS);
    if (discovered.length === 0) {
      return failJson(404, "no_skills", "這個網址找不到 SKILL.md，不能當成 skill 匯入");
    }

    if (action === "discover") {
      const skills = [];
      for (const skill of discovered) {
        const markdown = await fetchRepoFile(parsed.owner, parsed.repo, skill.skillFile, sha, ghToken);
        const frontmatter = parseSkillFrontmatter(markdown);
        const skillName = normalizeSkillName(frontmatter?.name || skill.skillName, skill.skillName);
        skills.push({
          skillName,
          skillPath: skill.skillPath,
          skillFile: skill.skillFile,
          description: frontmatter?.description || "",
          files: relativeSkillFiles(skill),
        });
      }
      return okJson({
        owner: parsed.owner,
        repo: parsed.repo,
        ref,
        sha,
        skills,
      });
    }

    if (action !== "translate") {
      return failJson(400, "invalid_action", "不支援這個操作");
    }

    const wanted = Array.isArray(body.skillPaths)
      ? body.skillPaths.map((item) => String(item || ""))
      : discovered.map((skill) => skill.skillPath);
    const selected = discovered.filter((skill) => wanted.includes(skill.skillPath));
    if (selected.length !== 1) return failJson(400, "none_selected", "請一次翻譯一個 skill");
    const skill = selected[0];
    const relative = relativeSkillFiles(skill);
    const requested = Array.isArray(body.filePaths)
      ? body.filePaths.map((item) => String(item || "")).filter((path) => relative.includes(path))
      : relative;
    if (requested.length === 0 || requested.length > 6) {
      return failJson(400, "too_many_files", "請分批翻譯，每批最多 6 個檔案");
    }

    const originalFiles: Record<string, string> = {};
    await Promise.all(requested.map(async (path) => {
      const fullPath = skill.skillPath ? `${skill.skillPath}/${path}` : path;
      originalFiles[path] = await fetchRepoFile(parsed.owner, parsed.repo, fullPath, sha, ghToken);
    }));

    let skillName = normalizeSkillName(skill.skillName, skill.skillName);
    let title = skillName;
    let description = "";
    if (originalFiles["SKILL.md"]) {
      const originalFrontmatter = parseSkillFrontmatter(originalFiles["SKILL.md"]);
      if (!originalFrontmatter) {
        return failJson(422, "bad_skill", `${skill.skillFile} 缺少合法的 name frontmatter`);
      }
      skillName = normalizeSkillName(originalFrontmatter.name, skill.skillName);
      description = originalFrontmatter.description;
    }

    const translated = await translateSkillFiles(originalFiles, FEATURE);
    if (translated["SKILL.md"]) {
      const finalized = finalizeTranslatedSkillPack(originalFiles, translated, skill.skillName);
      if (!finalized.ok) return failJson(422, "bad_translation", finalized.error);
      skillName = finalized.skillName;
      title = finalized.title;
      description = finalized.description;
      translated["SKILL.md"] = finalized.files["SKILL.md"];
    } else {
      title = titleFromSkillMarkdown("", skillName);
    }

    const translatedSkills = [{
      skillName,
      skillPath: skill.skillPath,
      title,
      description,
      sourceName: `${parsed.owner}/${parsed.repo}`,
      sourceUrl: githubSkillSourceUrl(parsed, skill.skillPath, ref),
      githubOwner: parsed.owner,
      githubRepo: parsed.repo,
      githubRef: ref,
      githubSha: sha,
      files: translated,
      originalFiles,
    }];

    return okJson({ skills: translatedSkills });
  } catch (error) {
    const message = error instanceof Error ? error.message : "匯入失敗";
    return failJson(422, "import_failed", message);
  }
});
