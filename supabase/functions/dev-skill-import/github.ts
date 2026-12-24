/** Re-export shared GitHub helpers so existing import paths keep working. */
export {
  fetchRepoFile,
  fetchRepoTree,
  githubToken,
  resolveRepoRef,
  type GitHubTreeEntry,
} from "../_shared/devSkillGithub.ts";
