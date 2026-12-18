import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  DEV_RULES,
  DEV_RULE_TYPES,
  devRuleScope,
  devRuleType,
  scopesForType,
} from '@/lib/devRules';

function chipClass(active: boolean) {
  return active
    ? 'border-[#0d1a2d] bg-[#0d1a2d] text-white'
    : 'border-[rgba(13,26,45,0.12)] bg-white text-[#0d1a2d] hover:border-[rgba(13,26,45,0.28)]';
}

export function DevRulesPage() {
  const [typeId, setTypeId] = useState(DEV_RULE_TYPES[0]?.id ?? 'system');
  const [scopeId, setScopeId] = useState('all');
  const [query, setQuery] = useState('');

  const scopes = useMemo(() => scopesForType(typeId), [typeId]);
  const searching = query.trim().length > 0;

  useEffect(() => {
    if (scopeId !== 'all' && !scopes.some((scope) => scope.id === scopeId)) {
      setScopeId('all');
    }
  }, [scopeId, scopes]);

  const rules = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle) {
      return DEV_RULES.filter((rule) => {
        const typeLabel = devRuleType(rule.type)?.label ?? '';
        const scopeLabel = devRuleScope(rule.scope)?.label ?? '';
        return `${rule.title}\n${rule.body}\n${rule.sourceName}\n${typeLabel}\n${scopeLabel}`
          .toLowerCase()
          .includes(needle);
      });
    }
    return DEV_RULES.filter((rule) => {
      if (rule.type !== typeId) return false;
      if (scopeId !== 'all' && rule.scope !== scopeId) return false;
      return true;
    });
  }, [query, scopeId, typeId]);

  const activeType = devRuleType(typeId);

  return (
    <div>
      <div className="sticky top-[48px] z-30 -mx-6 mb-5 space-y-3 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 pb-3 pt-1 backdrop-blur-sm">
        <div>
          <p className="text-[12px] font-medium tracking-wide text-muted-foreground">開發項目</p>
          <h1 className="text-[32px] font-bold tracking-tight text-[#0d1a2d]">志豐開發規則</h1>
          <p className="mt-1 max-w-[720px] text-[14px] leading-6 text-muted-foreground">
            給同事和 AI 讀的開發指南。先選開發類型，再選範圍。登入和金鑰只留在 Asana，這裡不存放。
          </p>
        </div>

        <label className="flex max-w-[420px] items-center gap-2 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜尋整本指南"
            className="w-full bg-transparent text-[14px] text-[#0d1a2d] outline-none placeholder:text-muted-foreground"
            aria-label="搜尋整本指南"
          />
        </label>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="開發類型">
          {DEV_RULE_TYPES.map((type) => (
            <button
              key={type.id}
              type="button"
              role="tab"
              aria-selected={!searching && type.id === typeId}
              onClick={() => {
                setTypeId(type.id);
                setQuery('');
                setScopeId('all');
              }}
              className={`rounded-full border px-3 py-1.5 text-[13px] font-medium ${chipClass(!searching && type.id === typeId)}`}
            >
              {type.label}
            </button>
          ))}
        </div>

        {!searching && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted-foreground">範圍</span>
            <button
              type="button"
              onClick={() => setScopeId('all')}
              className={`rounded-full border px-3 py-1 text-[12.5px] ${chipClass(scopeId === 'all')}`}
            >
              全部
            </button>
            {scopes.map((scope) => (
              <button
                key={scope.id}
                type="button"
                onClick={() => setScopeId(scope.id)}
                className={`rounded-full border px-3 py-1 text-[12.5px] ${chipClass(scope.id === scopeId)}`}
              >
                {scope.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {!searching && activeType && (
        <p className="mb-4 max-w-[720px] text-[13.5px] leading-6 text-muted-foreground">{activeType.summary}</p>
      )}

      {searching && (
        <p className="mb-4 text-[13px] text-muted-foreground">
          搜尋整本指南，共 {rules.length} 條
        </p>
      )}

      {rules.length === 0 ? (
        <p className="text-[14px] text-muted-foreground">
          {searching ? '沒有符合的規則。' : '這個範圍還沒有規則。'}
        </p>
      ) : (
        <ol className="space-y-3">
          {rules.map((rule) => {
            const typeLabel = devRuleType(rule.type)?.label ?? rule.type;
            const scopeLabel = devRuleScope(rule.scope)?.label ?? rule.scope;
            return (
              <li key={rule.id} className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                  <span>{typeLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>範圍 · {scopeLabel}</span>
                </div>
                <h2 className="text-[16px] font-semibold tracking-tight text-[#0d1a2d]">{rule.title}</h2>
                <p className="mt-1 text-[14px] leading-6 text-[#0d1a2d]">{rule.body}</p>
                <a
                  href={rule.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block text-[12.5px] text-[#1d4ed8] underline-offset-2 hover:underline"
                >
                  來源：{rule.sourceName}
                </a>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
