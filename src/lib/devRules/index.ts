import { adsSeoRules } from './adsSeo';
import { clientProjectRules } from './clientProject';
import { securityRules } from './security';
import { shopifyRules } from './shopify';
import { systemRules } from './system';
import { toolsRules } from './tools';
import { trainingRules } from './training';
import { DEV_RULE_HOW } from './howTo';
import { DEV_RULE_SCOPES, DEV_RULE_TYPES, type DevRule, type DevRuleScope, type DevRuleType } from './types';
import { websiteRules } from './website';

export type { DevRule, DevRuleScope, DevRuleType };
export { DEV_RULE_SCOPES, DEV_RULE_TYPES };

const SOURCE_RULES: readonly DevRule[] = [
  ...systemRules,
  ...websiteRules,
  ...shopifyRules,
  ...clientProjectRules,
  ...adsSeoRules,
  ...toolsRules,
  ...securityRules,
  ...trainingRules,
];

export const DEV_RULES: readonly DevRule[] = SOURCE_RULES.map((rule) => ({
  ...rule,
  howTo: DEV_RULE_HOW[rule.id] ?? '',
}));

export function devRuleType(id: string): DevRuleType | undefined {
  return DEV_RULE_TYPES.find((item) => item.id === id);
}

export function devRuleScope(id: string): DevRuleScope | undefined {
  return DEV_RULE_SCOPES.find((item) => item.id === id);
}

/** 這個開發類型實際用到的範圍，順序跟範圍表。`all` 會列出所有類型用到的範圍。 */
export function scopesForType(
  typeId: string,
  rules: readonly Pick<DevRule, 'type' | 'scope'>[] = DEV_RULES,
): DevRuleScope[] {
  const used = new Set(
    rules.filter((rule) => typeId === 'all' || rule.type === typeId).map((rule) => rule.scope),
  );
  return DEV_RULE_SCOPES.filter((scope) => used.has(scope.id));
}
