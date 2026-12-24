const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,80}$/;
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function shortHash(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash, 33) ^ value.charCodeAt(index);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function normalizeSkillName(value: string, fallback: string): string {
  const slug = slugify(value) || slugify(fallback) || 'skill';
  const clipped = slug.slice(0, 64).replace(/-+$/g, '') || 'skill';
  return NAME_PATTERN.test(clipped) ? clipped : `skill-${shortHash(value || fallback)}`.slice(0, 64);
}

export function newDevSkillSlug(owner: string, repo: string, skillName: string): string {
  const base = slugify(`${owner}-${repo}-${skillName}`) || `skill-${shortHash(`${owner}/${repo}/${skillName}`)}`;
  if (base.length >= 2 && base.length <= 81 && SLUG_PATTERN.test(base)) return base;
  const hash = shortHash(`${owner}/${repo}/${skillName}`);
  const clipped = `${base.slice(0, 72).replace(/-+$/g, '')}-${hash}`.replace(/^-+/, 's');
  if (!SLUG_PATTERN.test(clipped)) return `skill-${hash}`;
  return clipped;
}

/** Internal skills are not tied to a GitHub owner/repo, so the slug follows the skill folder name. */
export function newInternalDevSkillSlug(skillName: string): string {
  const name = slugify(skillName);
  if (SLUG_PATTERN.test(name) && name.length <= 81) return name;
  const prefixed = `internal-${name}`.replace(/-+$/g, '').slice(0, 81).replace(/-+$/g, '');
  if (SLUG_PATTERN.test(prefixed)) return prefixed;
  return `internal-${shortHash(skillName || 'skill')}`;
}
