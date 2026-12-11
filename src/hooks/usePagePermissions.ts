import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const TABLE = 'page_permissions';

export interface PagePermissionRow {
  role: string;
  path: string;
  allowed: boolean;
}

function client() {
  return supabase as unknown as {
    from: (table: string) => {
      select: (columns: string) => Promise<{
        data: Record<string, unknown>[] | null;
        error: { message: string } | null;
      }>;
      delete: () => {
        eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>;
      };
      insert: (values: unknown[]) => Promise<{ error: { message: string } | null }>;
    };
  };
}

export async function fetchDeniedPathsForRole(role: string | null | undefined): Promise<Set<string>> {
  if (!role) return new Set();
  try {
    const { data, error } = await (supabase as unknown as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => {
            eq: (column: string, value: boolean) => Promise<{
              data: Record<string, unknown>[] | null;
              error: { message: string } | null;
            }>;
          };
        };
      };
    })
      .from(TABLE)
      .select('path')
      .eq('role', role)
      .eq('allowed', false);
    if (error || !data) return new Set();
    return new Set(data.map((row) => String(row.path)));
  } catch {
    return new Set();
  }
}

/** 設定頁用：讀全部角色的 deny 清單，儲存時只保留 denied rows。 */
export function usePagePermissions() {
  const [rows, setRows] = useState<PagePermissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await client().from(TABLE).select('role, path, allowed');
    if (err) {
      setError(err.message);
      setRows([]);
    } else {
      setRows(
        (data ?? []).map((row) => ({
          role: String(row.role ?? ''),
          path: String(row.path ?? ''),
          allowed: row.allowed !== false,
        })),
      );
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveRoleDeniedPaths = useCallback(
    async (role: string, deniedPaths: string[]) => {
      const deleteResult = await client().from(TABLE).delete().eq('role', role);
      if (deleteResult.error) return { ok: false as const, error: deleteResult.error.message };
      if (deniedPaths.length > 0) {
        const insertResult = await client()
          .from(TABLE)
          .insert(deniedPaths.map((path) => ({ role, path, allowed: false })));
        if (insertResult.error) return { ok: false as const, error: insertResult.error.message };
      }
      await refresh();
      return { ok: true as const };
    },
    [refresh],
  );

  const deniedByRole = useCallback(
    (role: string) => new Set(rows.filter((row) => row.role === role && !row.allowed).map((row) => row.path)),
    [rows],
  );

  return { rows, loading, error, refresh, saveRoleDeniedPaths, deniedByRole };
}
