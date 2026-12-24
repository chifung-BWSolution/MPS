import { DEV_RULE_TYPES, devRuleScope, devRuleType } from './index';

/** Fields the export needs. Matches a stored rule without requiring the database id. */
export interface ExportableDevRule {
  slug: string;
  type: string;
  scope: string;
  title: string;
  body: string;
  howTo: string;
  sourceName: string;
  sourceUrl: string;
  isRequired: boolean;
  sortIndex: number;
}

export interface ExportedRuleFile {
  filename: string;
  contents: string;
}

export interface DevRuleExportPack {
  files: ExportedRuleFile[];
  prompt: string;
  revision: string;
}

const REQUIRED_FILENAME = 'chi-fung-required.mdc';

function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s+/g, ' ').trim()}"`;
}

/** Stable short revision so a re-download of the same wording keeps the same mark. */
export function devRulePackRevision(parts: readonly string[]): string {
  let hash = 5381;
  const text = parts.join('\n');
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash, 33) ^ text.charCodeAt(index);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function bySort(a: ExportableDevRule, b: ExportableDevRule): number {
  return a.sortIndex - b.sortIndex || a.slug.localeCompare(b.slug);
}

function ruleBlock(rule: ExportableDevRule): string {
  const scopeLabel = devRuleScope(rule.scope)?.label ?? rule.scope;
  return [
    `## ${rule.title}`,
    `<!-- rule: ${rule.slug} -->`,
    '',
    `範圍：${scopeLabel}`,
    '',
    rule.body.trim(),
    '',
    '怎樣做到：',
    rule.howTo.trim(),
    '',
    `來源：${rule.sourceName}`,
    rule.sourceUrl,
  ].join('\n');
}

function renderFile(options: {
  filename: string;
  packId: string;
  description: string;
  alwaysApply: boolean;
  heading: string;
  rules: ExportableDevRule[];
}): ExportedRuleFile {
  const ordered = [...options.rules].sort(bySort);
  const revision = devRulePackRevision(ordered.map((rule) => `${rule.slug}\n${rule.title}\n${rule.body}\n${rule.howTo}`));
  const contents = [
    '---',
    `description: ${yamlQuote(options.description)}`,
    `alwaysApply: ${options.alwaysApply ? 'true' : 'false'}`,
    '---',
    '',
    `<!-- chi-fung-pack: ${options.packId} -->`,
    `<!-- pack-revision: ${revision} -->`,
    '',
    `# ${options.heading}`,
    '',
    ordered.map(ruleBlock).join('\n\n'),
    '',
  ].join('\n');
  return { filename: options.filename, contents };
}

function installPrompt(filenames: string[]): string {
  const list = filenames.map((name) => `- ${name}`).join('\n');
  return [
    '這些檔案是志豐開發規則。請把它們寫進這個專案的 `.cursor/rules/`。',
    '',
    '只可以新增或覆蓋這次列出的檔名：',
    list,
    '',
    '不要刪除 `.cursor/rules/` 裡其他檔案。不要改寫規則內容。不要把多個檔合成一個。',
    '完成後列出你寫入的檔名。',
  ].join('\n');
}

/**
 * Compulsory rules always go in chi-fung-required.mdc.
 * Selected optional rules go in chi-fung-<type>.mdc, and are not repeated in the required file.
 */
export function buildDevRuleExportPack(
  rules: readonly ExportableDevRule[],
  selectedSlugs: readonly string[],
): DevRuleExportPack {
  const selected = new Set(selectedSlugs);
  const required = rules.filter((rule) => rule.isRequired).sort(bySort);
  const files: ExportedRuleFile[] = [];

  if (required.length > 0) {
    files.push(renderFile({
      filename: REQUIRED_FILENAME,
      packId: 'required',
      description: '志豐開發規則 · 必備。每次開發都要遵守。',
      alwaysApply: true,
      heading: '志豐開發規則 · 必備',
      rules: required,
    }));
  }

  for (const type of DEV_RULE_TYPES) {
    const optional = rules.filter((rule) => !rule.isRequired && rule.type === type.id && selected.has(rule.slug));
    if (optional.length === 0) continue;
    files.push(renderFile({
      filename: `chi-fung-${type.id}.mdc`,
      packId: type.id,
      description: `志豐開發規則 · ${type.label}。${type.summary}`,
      alwaysApply: false,
      heading: `志豐開發規則 · ${devRuleType(type.id)?.label ?? type.label}`,
      rules: optional,
    }));
  }

  const revision = devRulePackRevision(files.map((file) => `${file.filename}\n${file.contents}`));
  return {
    files,
    prompt: files.length > 0 ? installPrompt(files.map((file) => file.filename)) : '',
    revision,
  };
}
