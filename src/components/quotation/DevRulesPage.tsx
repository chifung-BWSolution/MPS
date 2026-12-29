import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Lock, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import JSZip from 'jszip';
import { CrudModal, DeleteConfirmModal } from '@/components/ui/crud-modal';
import { Button } from '@/components/ui/button';
import { PageFilterResultBar, PagePillGroup, PagePillRow, pagePillClass } from '@/components/layout/PageControls';
import { Input } from '@/components/ui/input';
import { RequiredMark } from '@/components/ui/required-mark';
import { Textarea } from '@/components/ui/textarea';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { useDevRules } from '@/hooks/useDevRules';
import { useDevSkills } from '@/hooks/useDevSkills';
import {
  DEV_RULE_SCOPES,
  DEV_RULE_TYPES,
  devRuleScope,
  devRuleType,
  scopesForType,
} from '@/lib/devRules';
import { type DevRuleDraft, type DevRuleRecord } from '@/lib/devRules/edit';
import { buildDevInstallPack } from '@/lib/devSkills/exportPack';
import { type DevSkillRecord } from '@/lib/devSkills/types';
import { DevSkillImportDialog } from '@/components/quotation/DevSkillImportDialog';
import { DevSkillEditorDialog } from '@/components/quotation/DevSkillEditorDialog';

function chipClass(active: boolean) {
  return pagePillClass(active);
}

function skillSyncNote(skill: DevSkillRecord): string | null {
  if (skill.sourceKind === 'internal') return null;
  if (skill.lastGithubSyncError) {
    const checked = skill.lastGithubCheckedAt
      ? `（${new Date(skill.lastGithubCheckedAt).toLocaleString('zh-HK')}）`
      : '';
    return `GitHub 更新失敗${checked}：${skill.lastGithubSyncError}`;
  }
  if (skill.lastGithubCheckedAt) {
    return `GitHub 已於 ${new Date(skill.lastGithubCheckedAt).toLocaleString('zh-HK')} 檢查`;
  }
  return null;
}

function emptyDraft(typeId: string, scopeId: string): DevRuleDraft {
  const scope = DEV_RULE_SCOPES.some((item) => item.id === scopeId)
    ? scopeId
    : DEV_RULE_SCOPES[0]?.id ?? 'process';
  return {
    type: DEV_RULE_TYPES.some((item) => item.id === typeId) ? typeId : DEV_RULE_TYPES[0]?.id ?? 'system',
    scope,
    title: '',
    body: '',
    sourceName: '',
    sourceUrl: '',
    isRequired: false,
    howTo: '',
  };
}

function RuleActions({
  rule,
  canWrite,
  onEdit,
  onDelete,
}: {
  rule: DevRuleRecord;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <a
        href={rule.sourceUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-[12.5px] text-[#1d4ed8] underline-offset-2 hover:underline"
      >
        來源：{rule.sourceName}
      </a>
      {canWrite ? (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-md px-2 py-1 text-[12.5px] text-[#0d1a2d] hover:bg-[rgba(13,26,45,0.06)]"
          >
            編輯
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="rounded-md px-2 py-1 text-[12.5px] text-rose-700 hover:bg-rose-50"
          >
            刪除
          </button>
        </div>
      ) : null}
    </div>
  );
}

function RuleDetail({
  rule,
  showType,
  canWrite,
  onEdit,
  onDelete,
}: {
  rule: DevRuleRecord;
  showType: boolean;
  canWrite: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const typeLabel = devRuleType(rule.type)?.label ?? rule.type;
  const scopeLabel = devRuleScope(rule.scope)?.label ?? rule.scope;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        {rule.isRequired ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#0d1a2d] px-2 py-0.5 text-[11px] font-medium text-white">
            <Lock className="h-3 w-3" aria-hidden="true" />
            必備
          </span>
        ) : (
          <span className="rounded-full border border-[rgba(13,26,45,0.12)] px-2 py-0.5 text-[11px] font-medium text-[#0d1a2d]">
            選用
          </span>
        )}
        <span>{showType ? `${typeLabel} · ` : ''}範圍 · {scopeLabel}</span>
      </div>
      <h2 className="text-[18px] font-semibold tracking-tight text-[#0d1a2d]">{rule.title}</h2>
      <p className="mt-3 text-[12px] font-medium text-muted-foreground">要做什麼</p>
      <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-[#0d1a2d]">{rule.body}</p>
      {rule.howTo ? (
        <div className="mt-3 rounded-md bg-[#f5f8fc] px-3 py-2">
          <p className="text-[12px] font-medium text-muted-foreground">怎樣做到</p>
          <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-[#0d1a2d]">{rule.howTo}</p>
        </div>
      ) : null}
      <RuleActions rule={rule} canWrite={canWrite} onEdit={onEdit} onDelete={onDelete} />
    </div>
  );
}

function draftFromRule(rule: DevRuleRecord): DevRuleDraft {
  return {
    type: rule.type,
    scope: rule.scope,
    title: rule.title,
    body: rule.body,
    sourceName: rule.sourceName,
    sourceUrl: rule.sourceUrl,
    isRequired: rule.isRequired,
    howTo: rule.howTo,
  };
}

export function DevRulesPage() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { rules: storedRules, loading, error, canWrite, addRule, updateRule, deleteRule } = useDevRules();
  const {
    skills: storedSkills,
    loading: skillsLoading,
    error: skillsError,
    canWrite: canWriteSkills,
    saveImported,
    saveInternal,
    updateSkill,
    deleteSkill,
  } = useDevSkills();
  const [listMode, setListMode] = useState<'rules' | 'skills'>('rules');
  const [typeId, setTypeId] = useState('all');
  const [scopeId, setScopeId] = useState('all');
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [editingInternalSkill, setEditingInternalSkill] = useState<DevSkillRecord | null>(null);
  const [editing, setEditing] = useState<DevRuleRecord | null>(null);
  const [form, setForm] = useState<DevRuleDraft>(() => emptyDraft(DEV_RULE_TYPES[0]?.id ?? 'system', 'process'));
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<DevRuleRecord | null>(null);
  const [pendingSkillDelete, setPendingSkillDelete] = useState<DevSkillRecord | null>(null);
  const [editingSkill, setEditingSkill] = useState<DevSkillRecord | null>(null);
  const [skillForm, setSkillForm] = useState({ type: 'system', scope: 'backend' });
  const [deleting, setDeleting] = useState(false);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [selectedSkillSlugs, setSelectedSkillSlugs] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeSkillId, setActiveSkillId] = useState<string | null>(null);
  const [openHowId, setOpenHowId] = useState<string | null>(null);

  const showingSkills = listMode === 'skills';
  const showingAllTypes = typeId === 'all';
  const scopes = useMemo(
    () => scopesForType(typeId, showingSkills ? storedSkills : storedRules),
    [showingSkills, storedRules, storedSkills, typeId],
  );
  const searching = query.trim().length > 0;
  const showType = searching || showingAllTypes;
  const exportPack = useMemo(
    () => buildDevInstallPack(storedRules, selectedSlugs, storedSkills, selectedSkillSlugs),
    [selectedSkillSlugs, selectedSlugs, storedRules, storedSkills],
  );
  const optionalOfType = useMemo(
    () => storedRules.filter((rule) => (showingAllTypes || rule.type === typeId) && !rule.isRequired),
    [showingAllTypes, storedRules, typeId],
  );
  const optionalSkillsOfType = useMemo(
    () => storedSkills.filter((skill) => (showingAllTypes || skill.type === typeId) && !skill.isRequired),
    [showingAllTypes, storedSkills, typeId],
  );
  const allTypeSelected = optionalOfType.length > 0 && optionalOfType.every((rule) => selectedSlugs.includes(rule.slug));
  const allSkillTypeSelected = optionalSkillsOfType.length > 0
    && optionalSkillsOfType.every((skill) => selectedSkillSlugs.includes(skill.slug));

  useEffect(() => {
    const optional = new Set(storedRules.filter((rule) => !rule.isRequired).map((rule) => rule.slug));
    setSelectedSlugs((current) => {
      const next = current.filter((slug) => optional.has(slug));
      return next.length === current.length ? current : next;
    });
  }, [storedRules]);

  useEffect(() => {
    if (scopeId !== 'all' && !scopes.some((scope) => scope.id === scopeId)) {
      setScopeId('all');
    }
  }, [scopeId, scopes]);

  const rules = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle) {
      return storedRules.filter((rule) => {
        const typeLabel = devRuleType(rule.type)?.label ?? '';
        const scopeLabel = devRuleScope(rule.scope)?.label ?? '';
        return `${rule.title}\n${rule.body}\n${rule.howTo}\n${rule.sourceName}\n${typeLabel}\n${scopeLabel}`
          .toLowerCase()
          .includes(needle);
      });
    }
    return storedRules.filter((rule) => {
      if (!showingAllTypes && rule.type !== typeId) return false;
      if (scopeId !== 'all' && rule.scope !== scopeId) return false;
      return true;
    });
  }, [query, scopeId, showingAllTypes, storedRules, typeId]);

  const visibleSkills = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle) {
      return storedSkills.filter((skill) => {
        const typeLabel = devRuleType(skill.type)?.label ?? '';
        const scopeLabel = devRuleScope(skill.scope)?.label ?? '';
        return `${skill.title}\n${skill.description}\n${skill.skillName}\n${skill.sourceName}\n${typeLabel}\n${scopeLabel}\n${skill.files['SKILL.md'] ?? ''}`
          .toLowerCase()
          .includes(needle);
      });
    }
    return storedSkills.filter((skill) => {
      if (!showingAllTypes && skill.type !== typeId) return false;
      if (scopeId !== 'all' && skill.scope !== scopeId) return false;
      return true;
    });
  }, [query, scopeId, showingAllTypes, storedSkills, typeId]);
  const activeType = devRuleType(typeId);
  const activeRule = rules.find((rule) => rule.id === activeId) ?? rules[0] ?? null;
  const activeSkill = visibleSkills.find((skill) => skill.id === activeSkillId) ?? visibleSkills[0] ?? null;

  useEffect(() => {
    if (rules.length === 0) {
      setActiveId(null);
      return;
    }
    if (!rules.some((rule) => rule.id === activeId)) setActiveId(rules[0].id);
  }, [activeId, rules]);

  useEffect(() => {
    const optional = new Set(storedSkills.filter((skill) => !skill.isRequired).map((skill) => skill.slug));
    setSelectedSkillSlugs((current) => {
      const next = current.filter((slug) => optional.has(slug));
      return next.length === current.length ? current : next;
    });
  }, [storedSkills]);

  useEffect(() => {
    if (visibleSkills.length === 0) {
      setActiveSkillId(null);
      return;
    }
    if (!visibleSkills.some((skill) => skill.id === activeSkillId)) setActiveSkillId(visibleSkills[0].id);
  }, [activeSkillId, visibleSkills]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyDraft(showingAllTypes ? DEV_RULE_TYPES[0]?.id ?? 'system' : typeId, scopeId === 'all' ? scopes[0]?.id ?? 'process' : scopeId));
    setModalOpen(true);
  };

  const openEdit = (rule: DevRuleRecord) => {
    setEditing(rule);
    setForm(draftFromRule(rule));
    setModalOpen(true);
  };

  const handleSave = async () => {
    setSaving(true);
    const result = editing ? await updateRule(editing.id, form) : await addRule(form);
    setSaving(false);
    if (!result.ok) {
      toast.error(editing ? '更新規則失敗' : '新增規則失敗', { description: result.error });
      return;
    }
    toast.success(editing ? '已更新規則' : '已新增規則');
    setModalOpen(false);
    setEditing(null);
  };

  const handleDelete = async () => {
    if (deleting) return;
    if (pendingSkillDelete) {
      setDeleting(true);
      const result = await deleteSkill(pendingSkillDelete.id);
      setDeleting(false);
      if (!result.ok) {
        toast.error('刪除 skill 失敗', { description: result.error });
        return;
      }
      toast.success('已刪除 skill');
      setPendingSkillDelete(null);
      return;
    }
    if (!pendingDelete) return;
    setDeleting(true);
    const result = await deleteRule(pendingDelete.id);
    setDeleting(false);
    if (!result.ok) {
      toast.error('刪除規則失敗', { description: result.error });
      return;
    }
    toast.success('已刪除規則');
    setPendingDelete(null);
  };

  const toggleSlug = (slug: string) => {
    setSelectedSlugs((current) => (
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug]
    ));
  };

  const toggleTypeSelection = () => {
    const slugs = optionalOfType.map((rule) => rule.slug);
    setSelectedSlugs((current) => {
      if (allTypeSelected) return current.filter((slug) => !slugs.includes(slug));
      return [...new Set([...current, ...slugs])];
    });
  };

  const toggleSkillTypeSelection = () => {
    const slugs = optionalSkillsOfType.map((skill) => skill.slug);
    setSelectedSkillSlugs((current) => {
      if (allSkillTypeSelected) return current.filter((slug) => !slugs.includes(slug));
      return [...new Set([...current, ...slugs])];
    });
  };

  const openSkillEdit = (skill: DevSkillRecord) => {
    if (skill.sourceKind === 'internal') {
      setEditingInternalSkill(skill);
      setSkillEditorOpen(true);
      return;
    }
    setEditingSkill(skill);
    setSkillForm({ type: skill.type, scope: skill.scope });
  };

  const handleSkillSave = async () => {
    if (!editingSkill) return;
    setSaving(true);
    const result = await updateSkill(editingSkill.id, skillForm);
    setSaving(false);
    if (!result.ok) {
      toast.error('更新 skill 失敗', { description: result.error });
      return;
    }
    toast.success('已更新 skill');
    setEditingSkill(null);
  };

  const copyPrompt = async () => {
    if (!exportPack.prompt) return;
    try {
      await navigator.clipboard.writeText(exportPack.prompt);
      toast.success('已複製安裝提示');
    } catch {
      toast.error('無法複製安裝提示');
    }
  };

  const downloadPack = async () => {
    if (exportPack.files.length === 0 || exporting) return;
    setExporting(true);
    try {
      const zip = new JSZip();
      for (const file of exportPack.files) zip.file(file.filename, file.contents);
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `chi-fung-install-${exportPack.revision}.zip`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('無法下載安裝檔');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className={
        isModern
          ? '-mx-[26px] -mt-5 -mb-11 flex h-[calc(100dvh-var(--app-top-h))] flex-col overflow-hidden bg-[#f4f8fb] px-[26px] pb-4'
          : '-mx-6 -mt-6 -mb-6 flex h-[calc(100dvh-var(--app-top-h))] flex-col overflow-hidden bg-[#f5f8fc] px-6 pb-4'
      }
    >
      <div
        className={
          isModern
            ? 'shrink-0 space-y-2 border-b border-[rgba(13,26,45,0.06)] bg-[#f4f8fb] pb-2 pt-3'
            : 'shrink-0 space-y-2 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc] pb-2 pt-3'
        }
      >
        <div className={isModern ? 'space-y-2' : 'flex flex-wrap items-start justify-between gap-2'}>
          <PageHeader
            kicker="超級管理員"
            title="志豐開發規則"
            description={isModern ? undefined : '超級管理員'}
            className="min-w-0"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copyPrompt()}
              disabled={!exportPack.prompt}
              className="rounded-md border border-[rgba(13,26,45,0.16)] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0d1a2d] hover:border-[rgba(13,26,45,0.28)] disabled:opacity-50"
            >
              複製安裝提示
            </button>
            <button
              type="button"
              onClick={() => void downloadPack()}
              disabled={exportPack.files.length === 0 || exporting}
              className="inline-flex items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.16)] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0d1a2d] hover:border-[rgba(13,26,45,0.28)] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting ? '準備中…' : '下載安裝檔'}
            </button>
            {canWriteSkills ? (
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="rounded-md border border-[rgba(13,26,45,0.16)] bg-white px-3 py-1.5 text-[13px] font-medium text-[#0d1a2d] hover:border-[rgba(13,26,45,0.28)]"
              >
                從 GitHub 加入
              </button>
            ) : null}
            {canWriteSkills && showingSkills ? (
              <button
                type="button"
                onClick={() => {
                  setEditingInternalSkill(null);
                  setSkillEditorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1a2d4a]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                新增 Skill
              </button>
            ) : null}
            {canWrite && !showingSkills ? (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#1a2d4a]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                新增規則
              </button>
            ) : null}
          </div>
        </div>

        <div className="page-filter-controls flex flex-wrap items-center gap-2">
          <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-3 py-1.5">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={showingSkills ? '搜尋 Skills' : '搜尋整本指南'}
              className="w-full bg-transparent text-[14px] text-[#0d1a2d] outline-none placeholder:text-[#0d1a2d]"
              aria-label={showingSkills ? '搜尋 Skills' : '搜尋整本指南'}
            />
          </label>
          <span className="text-[12px] text-muted-foreground">
            必備 {storedRules.filter((rule) => rule.isRequired).length} 條 · 已選 {selectedSlugs.length} 條
            {storedSkills.length > 0 ? ` · Skills ${storedSkills.length}` : ''}
          </span>
        </div>
        <PageFilterResultBar
          filteredCount={showingSkills ? visibleSkills.length : rules.length}
          totalCount={showingSkills ? storedSkills.length : storedRules.length}
          onReset={() => {
            setQuery('');
            setTypeId('all');
            setScopeId('all');
          }}
        />

        <PagePillRow>
          <PagePillGroup role="tablist" aria-label="規則與 Skills">
            <button
              type="button"
              role="tab"
              aria-selected={!showingSkills}
              onClick={() => setListMode('rules')}
              className={chipClass(!showingSkills)}
            >
              規則
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={showingSkills}
              onClick={() => {
                setListMode('skills');
                setQuery('');
              }}
              className={chipClass(showingSkills)}
            >
              Skills
            </button>
          </PagePillGroup>

          <PagePillGroup role="tablist" aria-label="開發類型">
            <button
              type="button"
              role="tab"
              aria-selected={!searching && showingAllTypes}
              onClick={() => {
                setTypeId('all');
                setQuery('');
                setScopeId('all');
              }}
              className={chipClass(!searching && showingAllTypes)}
            >
              全部
            </button>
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
                className={chipClass(!searching && type.id === typeId)}
              >
                {type.label}
              </button>
            ))}
          </PagePillGroup>
        </PagePillRow>

        {!searching && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted-foreground">範圍</span>
            <PagePillGroup aria-label="範圍">
            {showingSkills ? (
              optionalSkillsOfType.length > 0 ? (
                <button
                  type="button"
                  onClick={toggleSkillTypeSelection}
                  className={chipClass(allSkillTypeSelected)}
                >
                  {allSkillTypeSelected ? (showingAllTypes ? '取消全部' : '取消此類型') : (showingAllTypes ? '選全部' : '選此類型')}
                </button>
              ) : null
            ) : optionalOfType.length > 0 ? (
              <button
                type="button"
                onClick={toggleTypeSelection}
                className={chipClass(allTypeSelected)}
              >
                {allTypeSelected ? (showingAllTypes ? '取消全部' : '取消此類型') : (showingAllTypes ? '選全部' : '選此類型')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setScopeId('all')}
              className={chipClass(scopeId === 'all')}
            >
              全部
            </button>
            {scopes.map((scope) => (
              <button
                key={scope.id}
                type="button"
                onClick={() => setScopeId(scope.id)}
                className={chipClass(scope.id === scopeId)}
              >
                {scope.label}
              </button>
            ))}
            </PagePillGroup>
          </div>
        )}
      </div>

      <div className="mb-3 shrink-0 pt-3">
        <button
          type="button"
          onClick={() => setGuideOpen((open) => !open)}
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[#0d1a2d]"
          aria-expanded={guideOpen}
        >
          怎樣使用
          <ChevronDown className={`h-4 w-4 transition-transform ${guideOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        <p className="mt-1 text-[12.5px] text-muted-foreground">勾選規則和 Skills，下載檔案，貼上安裝提示。登入和金鑰只留在 Asana。</p>
        {guideOpen ? (
          <ol className="mt-2 max-w-[720px] list-decimal space-y-0.5 pl-5 text-[12.5px] leading-5 text-muted-foreground">
            <li>必備規則每次都會匯出。勾選要用的選用規則和 Skills。</li>
            <li>下載安裝檔，並複製安裝提示。</li>
            <li>在目標專案的 Cursor 對話裡附上這些檔，貼上提示。規則寫入 `.cursor/rules/`，Skills 寫入 `.cursor/skills/`。</li>
            <li>有改動時，再選一次同一組選用項目，重新下載並再貼一次提示。只會覆蓋這次列出的檔。專案裡其他規則和 Skills 不會被改。</li>
            <li>要停用某一類選用規則，在專案裡刪掉對應的 chi-fung- 檔。要停用某個 Skill，刪掉對應的 `.cursor/skills/` 資料夾。</li>
          </ol>
        ) : null}
      </div>

      {!searching && !showingSkills && !showingAllTypes && activeType && (
        <p className="mb-3 shrink-0 max-w-[720px] text-[13px] leading-5 text-muted-foreground">{activeType.summary}</p>
      )}

      {showingSkills && !searching ? (
        <p className="mb-3 shrink-0 max-w-[720px] text-[13px] leading-5 text-muted-foreground">
          可從 GitHub 加入，也可人手新增內部 Skill。頁面和下載檔都是繁體中文，安裝到專案的 `.cursor/skills/`。
        </p>
      ) : null}

      {searching && (
        <p className="mb-3 shrink-0 text-[13px] text-muted-foreground">
          {showingSkills ? `搜尋 Skills，共 ${visibleSkills.length} 個` : `搜尋整本指南，共 ${rules.length} 條`}
        </p>
      )}

      {error ? <p className="mb-3 shrink-0 text-[13px] text-red-600">{error}</p> : null}
      {showingSkills && skillsError ? <p className="mb-3 shrink-0 text-[13px] text-red-600">{skillsError}</p> : null}

      {showingSkills ? (
        skillsLoading ? (
          <p className="text-[14px] text-muted-foreground">載入中…</p>
        ) : visibleSkills.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">
            {searching ? '沒有符合的 skill。' : storedSkills.length === 0 ? '還沒有 Skill。' : '這個範圍還沒有 skill。'}
          </p>
        ) : (
          <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
            <ol className="min-h-0 space-y-2 overflow-y-auto pr-1">
              {visibleSkills.map((skill) => {
                const selected = activeSkill?.id === skill.id;
                return (
                  <li
                    key={skill.id}
                    className={`rounded-lg border bg-white px-3 py-2.5 ${selected ? 'border-[#0d1a2d]' : 'border-[rgba(13,26,45,0.08)]'}`}
                  >
                    <div className="flex items-start gap-2">
                      {skill.isRequired ? (
                        <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#0d1a2d] px-2 py-0.5 text-[11px] font-medium text-white">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          必備
                        </span>
                      ) : (
                        <label className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[#0d1a2d]">
                          <input
                            type="checkbox"
                            checked={selectedSkillSlugs.includes(skill.slug)}
                            onChange={() => {
                              setSelectedSkillSlugs((current) => (
                                current.includes(skill.slug)
                                  ? current.filter((item) => item !== skill.slug)
                                  : [...current, skill.slug]
                              ));
                            }}
                            aria-label={`選用 ${skill.title}`}
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveSkillId(skill.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block text-[14px] font-semibold leading-5 text-[#0d1a2d]">{skill.title}</span>
                        <span className="mt-0.5 block text-[12px] text-muted-foreground">
                          {showType ? `${devRuleType(skill.type)?.label ?? skill.type} · ` : ''}範圍 · {devRuleScope(skill.scope)?.label ?? skill.scope}
                        </span>
                      </button>
                    </div>
                    <div className="mt-2 lg:hidden">
                      <p className="whitespace-pre-wrap text-[14px] leading-6 text-[#0d1a2d]">{skill.description}</p>
                      {skillSyncNote(skill) ? (
                        <p className={`mt-2 text-[12px] leading-5 ${skill.lastGithubSyncError ? 'text-rose-700' : 'text-muted-foreground'}`}>
                          {skillSyncNote(skill)}
                        </p>
                      ) : null}
                      {canWriteSkills ? (
                        <button
                          type="button"
                          onClick={() => openSkillEdit(skill)}
                          className="mt-2 rounded-md px-2 py-1 text-[12.5px] text-[#0d1a2d] hover:bg-[rgba(13,26,45,0.06)]"
                        >
                          編輯
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            {activeSkill ? (
              <aside className="hidden min-h-0 overflow-y-auto rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-5 py-4 lg:block">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                  {activeSkill.isRequired ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#0d1a2d] px-2 py-0.5 text-[11px] font-medium text-white">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      必備
                    </span>
                  ) : (
                    <span className="rounded-full border border-[rgba(13,26,45,0.12)] px-2 py-0.5 text-[11px] font-medium text-[#0d1a2d]">
                      選用
                    </span>
                  )}
                  <span>{showType ? `${devRuleType(activeSkill.type)?.label ?? activeSkill.type} · ` : ''}範圍 · {devRuleScope(activeSkill.scope)?.label ?? activeSkill.scope}</span>
                </div>
                <h2 className="text-[18px] font-semibold tracking-tight text-[#0d1a2d]">{activeSkill.title}</h2>
                <p className="mt-3 whitespace-pre-wrap text-[14px] leading-6 text-[#0d1a2d]">{activeSkill.description}</p>
                {skillSyncNote(activeSkill) ? (
                  <p className={`mt-2 text-[12px] leading-5 ${activeSkill.lastGithubSyncError ? 'text-rose-700' : 'text-muted-foreground'}`}>
                    {skillSyncNote(activeSkill)}
                  </p>
                ) : null}
                <pre className="mt-3 whitespace-pre-wrap rounded-md bg-[#f5f8fc] px-3 py-2 text-[13px] leading-6 text-[#0d1a2d]">
                  {activeSkill.files['SKILL.md'] || ''}
                </pre>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  {activeSkill.sourceKind === 'internal' || !activeSkill.sourceUrl ? (
                    <span className="inline-block text-[12.5px] text-muted-foreground">
                      來源：{activeSkill.sourceName}
                    </span>
                  ) : (
                    <a
                      href={activeSkill.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block text-[12.5px] text-[#1d4ed8] underline-offset-2 hover:underline"
                    >
                      來源：{activeSkill.sourceName}
                    </a>
                  )}
                  {canWriteSkills ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openSkillEdit(activeSkill)}
                        className="rounded-md px-2 py-1 text-[12.5px] text-[#0d1a2d] hover:bg-[rgba(13,26,45,0.06)]"
                      >
                        編輯
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateSkill(activeSkill.id, { isRequired: !activeSkill.isRequired }).then((result) => {
                          if (!result.ok) toast.error('更新 skill 失敗', { description: result.error });
                        })}
                        className="rounded-md px-2 py-1 text-[12.5px] text-[#0d1a2d] hover:bg-[rgba(13,26,45,0.06)]"
                      >
                        {activeSkill.isRequired ? '改為選用' : '改為必備'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingSkillDelete(activeSkill)}
                        className="rounded-md px-2 py-1 text-[12.5px] text-rose-700 hover:bg-rose-50"
                      >
                        刪除
                      </button>
                    </div>
                  ) : null}
                </div>
              </aside>
            ) : null}
          </div>
        )
      ) : loading ? (
        <p className="text-[14px] text-muted-foreground">載入中…</p>
      ) : rules.length === 0 ? (
        <p className="text-[14px] text-muted-foreground">
          {searching ? '沒有符合的規則。' : '這個範圍還沒有規則。'}
        </p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
          <ol className="min-h-0 space-y-2 overflow-y-auto pr-1">
            {rules.map((rule) => {
              const typeLabel = devRuleType(rule.type)?.label ?? rule.type;
              const scopeLabel = devRuleScope(rule.scope)?.label ?? rule.scope;
              const selected = activeRule?.id === rule.id;
              const howOpen = openHowId === rule.id;
              return (
                <li
                  key={rule.id}
                  className={`rounded-lg border bg-white px-3 py-2.5 ${selected ? 'border-[#0d1a2d]' : 'border-[rgba(13,26,45,0.08)]'}`}
                >
                  <div className="flex items-start gap-2">
                    {rule.isRequired ? (
                      <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#0d1a2d] px-2 py-0.5 text-[11px] font-medium text-white">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        必備
                      </span>
                    ) : (
                      <label className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[#0d1a2d]">
                        <input
                          type="checkbox"
                          checked={selectedSlugs.includes(rule.slug)}
                          onChange={() => toggleSlug(rule.slug)}
                          aria-label={`選用 ${rule.title}`}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveId(rule.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block text-[14px] font-semibold leading-5 text-[#0d1a2d]">{rule.title}</span>
                      <span className="mt-0.5 block text-[12px] text-muted-foreground">
                        {showType ? `${typeLabel} · ` : ''}範圍 · {scopeLabel}
                      </span>
                    </button>
                  </div>

                  <div className="mt-2 lg:hidden">
                    <p className="text-[12px] font-medium text-muted-foreground">要做什麼</p>
                    <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-[#0d1a2d]">{rule.body}</p>
                    {rule.howTo ? (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setOpenHowId(howOpen ? null : rule.id)}
                          className="text-[12.5px] font-medium text-[#0d1a2d]"
                          aria-expanded={howOpen}
                        >
                          {howOpen ? '收起怎樣做到' : '怎樣做到'}
                        </button>
                        {howOpen ? (
                          <p className="mt-1 whitespace-pre-wrap rounded-md bg-[#f5f8fc] px-3 py-2 text-[14px] leading-6 text-[#0d1a2d]">
                            {rule.howTo}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    <RuleActions
                      rule={rule}
                      canWrite={canWrite}
                      onEdit={() => openEdit(rule)}
                      onDelete={() => setPendingDelete(rule)}
                    />
                  </div>
                </li>
              );
            })}
          </ol>

          {activeRule ? (
            <aside className="hidden min-h-0 overflow-y-auto rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-5 py-4 lg:block">
              <RuleDetail
                rule={activeRule}
                showType={showType}
                canWrite={canWrite}
                onEdit={() => openEdit(activeRule)}
                onDelete={() => setPendingDelete(activeRule)}
              />
            </aside>
          ) : null}
        </div>
      )}

      <CrudModal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? '編輯規則' : '新增規則'}
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                開發類型<RequiredMark />
              </label>
              <select
                value={form.type}
                onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value }))}
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {DEV_RULE_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                範圍<RequiredMark />
              </label>
              <select
                value={form.scope}
                onChange={(event) => setForm((prev) => ({ ...prev, scope: event.target.value }))}
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {DEV_RULE_SCOPES.map((scope) => (
                  <option key={scope.id} value={scope.id}>
                    {scope.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              標題<RequiredMark />
            </label>
            <Input
              value={form.title}
              onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
              placeholder="這條規則在說什麼"
              className="h-9 text-[13px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              要做什麼<RequiredMark />
            </label>
            <Textarea
              value={form.body}
              onChange={(event) => setForm((prev) => ({ ...prev, body: event.target.value }))}
              placeholder="這條規則要達到什麼。"
              className="min-h-[120px] text-[13px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              怎樣做到<RequiredMark />
            </label>
            <Textarea
              value={form.howTo}
              onChange={(event) => setForm((prev) => ({ ...prev, howTo: event.target.value }))}
              placeholder="AI 和同事要做哪些檢查、寫進哪裡、什麼情況要停下來。"
              className="min-h-[120px] text-[13px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              來源名稱<RequiredMark />
            </label>
            <Input
              value={form.sourceName}
              onChange={(event) => setForm((prev) => ({ ...prev, sourceName: event.target.value }))}
              placeholder="例如 Asana 任務名稱"
              className="h-9 text-[13px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              來源連結<RequiredMark />
            </label>
            <Input
              value={form.sourceUrl}
              onChange={(event) => setForm((prev) => ({ ...prev, sourceUrl: event.target.value }))}
              placeholder="https://app.asana.com/..."
              className="h-9 text-[13px]"
            />
          </div>
          <label className="flex items-start gap-2 rounded-md border border-border px-3 py-2.5">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.isRequired}
              onChange={(event) => setForm((prev) => ({ ...prev, isRequired: event.target.checked }))}
            />
            <span>
              <span className="block text-[13px] font-medium text-[#0d1a2d]">必備</span>
              <span className="block text-[12px] leading-5 text-muted-foreground">每次匯出都會包含。選用規則才可以在列表勾選。</span>
            </span>
          </label>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" disabled={saving} onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button
              className="bg-teal-600 text-white hover:bg-teal-700"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? '儲存中…' : '儲存'}
            </Button>
          </div>
        </div>
      </CrudModal>

      <DeleteConfirmModal
        isOpen={pendingDelete !== null || pendingSkillDelete !== null}
        onClose={() => {
          if (deleting) return;
          setPendingDelete(null);
          setPendingSkillDelete(null);
        }}
        onConfirm={() => void handleDelete()}
        itemName={pendingSkillDelete?.title ?? pendingDelete?.title ?? ''}
        canDelete
      />

      <CrudModal
        isOpen={editingSkill !== null}
        onClose={() => !saving && setEditingSkill(null)}
        title="編輯 Skill"
        size="md"
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                開發類型<RequiredMark />
              </label>
              <select
                value={skillForm.type}
                onChange={(event) => setSkillForm((prev) => ({ ...prev, type: event.target.value }))}
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {DEV_RULE_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>{type.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                範圍<RequiredMark />
              </label>
              <select
                value={skillForm.scope}
                onChange={(event) => setSkillForm((prev) => ({ ...prev, scope: event.target.value }))}
                className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
              >
                {DEV_RULE_SCOPES.map((scope) => (
                  <option key={scope.id} value={scope.id}>{scope.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" disabled={saving} onClick={() => setEditingSkill(null)}>取消</Button>
            <Button
              className="bg-teal-600 text-white hover:bg-teal-700"
              disabled={saving}
              onClick={() => void handleSkillSave()}
            >
              {saving ? '儲存中…' : '儲存'}
            </Button>
          </div>
        </div>
      </CrudModal>

      <DevSkillImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSave={saveImported}
        defaultType={showingAllTypes ? DEV_RULE_TYPES[0]?.id ?? 'system' : typeId}
        defaultScope={scopeId === 'all' ? (scopes[0]?.id ?? 'process') : scopeId}
      />
      <DevSkillEditorDialog
        open={skillEditorOpen}
        skill={editingInternalSkill}
        defaultType={showingAllTypes ? 'security' : typeId}
        defaultScope={scopeId === 'all' ? 'security' : scopeId}
        onClose={() => {
          setSkillEditorOpen(false);
          setEditingInternalSkill(null);
        }}
        onSave={saveInternal}
      />
    </div>
  );
}
