import { useMemo, useState } from 'react';
import { Check, RefreshCw, Save, Search, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/PageHeader';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { mainMenuItems, useApp } from '@/context/AppContext';
import { usePagePermissions } from '@/hooks/usePagePermissions';
import { PAGE_PERMISSION_ROLES, pagePermissionRoleLabel, type AccessRole } from '@/lib/pagePermissionRoles';
import { cn } from '@/lib/utils';

interface PageRow {
  module: string;
  moduleLabel: string;
  subModule?: string;
  subLabel?: string;
  path: string;
}

function buildRows(): PageRow[] {
  const rows: PageRow[] = [];
  for (const menu of mainMenuItems) {
    if (menu.retired) continue;
    rows.push({ module: menu.id, moduleLabel: menu.label, path: menu.id });
    for (const sub of menu.subMenus) {
      if (sub.retired) continue;
      rows.push({
        module: menu.id,
        moduleLabel: menu.label,
        subModule: sub.id,
        subLabel: sub.label,
        path: `${menu.id}/${sub.id}`,
      });
    }
  }
  return rows;
}

const ALL_ROWS = buildRows();

export function PermissionMatrixPage() {
  const { refreshPagePermissions } = useApp();
  const { rows, loading, error, refresh, saveRoleDeniedPaths, deniedByRole } = usePagePermissions();
  const [role, setRole] = useState<AccessRole>(PAGE_PERMISSION_ROLES[0].value);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const serverDenied = useMemo(() => deniedByRole(role), [deniedByRole, role]);
  const activeDenied = dirty ? draft : serverDenied;

  const selectRole = (nextRole: AccessRole) => {
    setRole(nextRole);
    setDraft(new Set(rows.filter((row) => row.role === nextRole && !row.allowed).map((row) => row.path)));
    setDirty(false);
  };

  const isAllowed = (path: string) => !activeDenied.has(path);

  const setPathAllowed = (path: string, allowed: boolean) => {
    const next = new Set(activeDenied);
    if (allowed) next.delete(path);
    else next.add(path);
    setDraft(next);
    setDirty(true);
  };

  const setModuleAllowed = (module: string, allowed: boolean) => {
    const next = new Set(activeDenied);
    const related = ALL_ROWS.filter((row) => row.module === module);
    for (const row of related) {
      if (allowed) next.delete(row.path);
      else next.add(row.path);
    }
    setDraft(next);
    setDirty(true);
  };

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return ALL_ROWS;
    return ALL_ROWS.filter((row) =>
      `${row.moduleLabel} ${row.subLabel ?? ''} ${row.path}`.toLowerCase().includes(needle),
    );
  }, [query]);

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; rows: PageRow[] }>();
    for (const row of filteredRows) {
      const group = map.get(row.module) ?? { label: row.moduleLabel, rows: [] };
      group.rows.push(row);
      map.set(row.module, group);
    }
    return [...map.entries()];
  }, [filteredRows]);

  const handleSave = async () => {
    setSaving(true);
    const result = await saveRoleDeniedPaths(role, [...activeDenied]);
    setSaving(false);
    if (!result.ok) {
      toast.error('儲存權限失敗', { description: result.error });
      return;
    }
    setDirty(false);
    await refreshPagePermissions();
    toast.success(`已更新「${pagePermissionRoleLabel(role)}」的頁面權限`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        kicker="系統設定 · 連接與存取"
        title="權限矩陣"
        badge={`${PAGE_PERMISSION_ROLES.length} 個角色`}
        description="以 staffs.user_role 的四個等級控制每個一級模組與二級頁面可否進入。沒有設定的頁面沿用允許。User 與 Senior User 依這張表；Admin 依這張表，但永遠可以進入系統設定；Super Admin 不受這張表限制。"
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋頁面、模組或路徑…',
          ariaLabel: '搜尋頁面權限',
        }}
        actions={
          <>
            <button type="button" className="m-btn m-btn-ghost" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
              重新整理
            </button>
            <button type="button" className="m-btn m-btn-primary" onClick={() => void handleSave()} disabled={saving || !dirty}>
              <Save size={14} /> {saving ? '儲存中…' : '儲存變更'}
            </button>
          </>
        }
        stats={[
          {
            label: '角色',
            icon: <Shield aria-hidden="true" />,
            value: PAGE_PERMISSION_ROLES.length,
            unit: '個',
            foot: <span>來自 staffs.user_role</span>,
          },
          {
            label: '可設定頁面',
            icon: <Check aria-hidden="true" />,
            value: ALL_ROWS.length,
            unit: '個',
            foot: <span>模組＋二級頁</span>,
          },
          {
            label: '目前角色',
            icon: <Shield aria-hidden="true" />,
            value: pagePermissionRoleLabel(role),
            foot: <span>{activeDenied.size} 個路徑被拒絕</span>,
          },
          {
            label: '預設',
            icon: <Check aria-hidden="true" />,
            value: '允許',
            foot: <span>只儲存被拒絕的路徑</span>,
          },
        ]}
      />

      {error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] leading-6 text-amber-800">
          無法讀取權限矩陣：{error}
          <br />
          請確認已套用 <span className="font-mono">20261211120000_modern_settings_expansion.sql</span>。
        </div>
      ) : null}

      <PagePillGroup aria-label="選擇角色">
        {PAGE_PERMISSION_ROLES.map((item) => (
          <button
            key={item.value}
            type="button"
            className={pagePillClass(role === item.value)}
            aria-pressed={role === item.value}
            onClick={() => selectRole(item.value)}
          >
            {item.label}
          </button>
        ))}
      </PagePillGroup>

      <div className="m-card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-bold">
            <Shield size={14} /> {pagePermissionRoleLabel(role)} 的頁面權限
          </h2>
          <span className="m-tag">{ALL_ROWS.length - activeDenied.size} / {ALL_ROWS.length} 可進入</span>
        </div>

        <div className="max-h-[620px] overflow-y-auto">
          {grouped.map(([module, group]) => {
            const moduleRow = group.rows.find((row) => !row.subModule);
            const moduleAllowed = moduleRow ? isAllowed(moduleRow.path) : true;
            return (
              <div key={module} className="border-b border-[rgba(13,26,45,0.06)] last:border-0">
                <label className="flex cursor-pointer items-center gap-2.5 bg-[#f8fbfd] px-4 py-2.5">
                  <input
                    type="checkbox"
                    checked={moduleAllowed}
                    onChange={(event) => setModuleAllowed(module, event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border"
                  />
                  <span className="text-[12px] font-bold">{group.label}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{module}</span>
                </label>
                <div className="grid grid-cols-1 gap-x-6 px-8 py-2 sm:grid-cols-2 xl:grid-cols-3">
                  {group.rows.filter((row) => row.subModule).map((row) => {
                    const allowed = moduleAllowed && isAllowed(row.path);
                    return (
                      <label
                        key={row.path}
                        className={cn(
                          'flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[11.5px]',
                          moduleAllowed ? 'text-[#334a61] hover:bg-[#f7fafc]' : 'cursor-not-allowed text-muted-foreground/60',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={allowed}
                          disabled={!moduleAllowed}
                          onChange={(event) => setPathAllowed(row.path, event.target.checked)}
                          className="h-3.5 w-3.5 rounded border-border"
                        />
                        <span className="truncate">{row.subLabel}</span>
                        <span className="ml-auto shrink-0 font-mono text-[9px] text-muted-foreground/70">{row.subModule}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[rgba(13,26,45,0.06)] bg-[#fbfdff] px-4 py-2.5">
          <span className="text-[10.5px] text-muted-foreground">
            只儲存「被拒絕」的路徑；沒有列出的頁面＝允許。等級存在員工的 user_role。Super Admin 不受這張表限制。Admin 依這張表，但永遠可以進入系統設定。
          </span>
          {dirty ? (
            <button type="button" className="m-btn m-btn-primary m-btn-sm" onClick={() => void handleSave()} disabled={saving}>
              <Save size={12} /> 儲存
            </button>
          ) : (
            <span className="text-[10.5px] text-teal-700">已同步</span>
          )}
        </div>
      </div>
    </div>
  );
}
