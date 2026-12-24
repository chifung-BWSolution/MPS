/** Read and rewrite Agent Skill YAML frontmatter without a YAML library. */

export interface SkillFrontmatter {
  name: string;
  description: string;
  raw: string;
  body: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed;
}

function readField(block: string, key: string): string {
  const lines = block.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(new RegExp(`^${key}:\\s*(.*)$`));
    if (!match) continue;
    const first = match[1].trim();
    if (first === '|' || first === '>' || first === '|-' || first === '>-') {
      const collected: string[] = [];
      for (let next = index + 1; next < lines.length; next += 1) {
        if (/^\S/.test(lines[next]) && lines[next].includes(':')) break;
        collected.push(lines[next].replace(/^\s{2}/, ''));
      }
      return collected.join('\n').trim();
    }
    if ((first.startsWith('"') && !first.endsWith('"')) || (first.startsWith("'") && !first.endsWith("'"))) {
      const quote = first[0];
      let value = first;
      for (let next = index + 1; next < lines.length; next += 1) {
        value += `\n${lines[next]}`;
        if (lines[next].trim().endsWith(quote)) break;
      }
      return unquote(value);
    }
    return unquote(first);
  }
  return '';
}

export function parseSkillFrontmatter(markdown: string): SkillFrontmatter | null {
  const match = String(markdown || '').match(FRONTMATTER);
  if (!match) return null;
  const raw = match[1];
  const name = readField(raw, 'name').trim();
  const description = readField(raw, 'description').trim();
  if (!name) return null;
  return { name, description, raw, body: match[2] ?? '' };
}

export function replaceSkillDescription(markdown: string, description: string): string {
  const parsed = parseSkillFrontmatter(markdown);
  if (!parsed) return markdown;
  const quoted = JSON.stringify(description);
  const nextRaw = /^description:\s*/m.test(parsed.raw)
    ? parsed.raw.replace(/^description:\s*[\s\S]*?(?=^\w|\Z)/m, `description: ${quoted}\n`)
    : `${parsed.raw.trimEnd()}\ndescription: ${quoted}\n`;
  return `---\n${nextRaw.trimEnd()}\n---\n${parsed.body.replace(/^\r?\n/, '')}`;
}

export function restoreSkillName(markdown: string, name: string): string {
  const parsed = parseSkillFrontmatter(markdown);
  if (!parsed) return markdown;
  const nextRaw = /^name:\s*/m.test(parsed.raw)
    ? parsed.raw.replace(/^name:\s*.*$/m, `name: ${name}`)
    : `name: ${name}\n${parsed.raw}`;
  return `---\n${nextRaw.trimEnd()}\n---\n${parsed.body.replace(/^\r?\n/, '')}`;
}
