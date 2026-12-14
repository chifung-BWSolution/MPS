import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isAbortError } from '@/lib/queryCache';
import { resolveRelatedProjectHubIds } from '@/lib/resolveProjectHub';
import { PROJECTS_TABLE } from '@/lib/projectsHub';
import {
  COMPANY_BV_RATIO,
  QUOTATION_BV_TABLE,
  parseBvRatio,
  parseCompanyBvRatio,
  staffPoolForCompany,
  sumBvRatios,
  wouldExceedStaffBvPool,
  type QuotationBvInput,
  type QuotationBvRecord,
} from '@/lib/quotationBv';

type StaffEmbed = {
  display_name: string | null;
} | null;

type DbRow = {
  id: string;
  project_id: string;
  staff_id: string;
  bv_ratio: number | string;
  created_at: string;
  updated_at: string;
  staff?: StaffEmbed;
};

function mapRow(row: DbRow): QuotationBvRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    staffId: row.staff_id,
    staffName: row.staff?.display_name?.trim() || '—',
    bvRatio: Number(row.bv_ratio),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function useQuotationBv(relatedType: string | undefined, relatedId: string | undefined) {
  const [rows, setRows] = useState<QuotationBvRecord[]>([]);
  const [companyBvRatio, setCompanyBvRatio] = useState(COMPANY_BV_RATIO);
  const [hubProjectId, setHubProjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(relatedType && relatedId));
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!relatedType || !relatedId?.trim()) {
      setRows([]);
      setCompanyBvRatio(COMPANY_BV_RATIO);
      setHubProjectId(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const resolved = await resolveRelatedProjectHubIds(relatedType, relatedId);
    if (resolved.error || !resolved.data) {
      if (isAbortError(resolved.error)) {
        setLoading(false);
        return;
      }
      setError(resolved.error?.message ?? '找不到對應的 projects 紀錄');
      setRows([]);
      setCompanyBvRatio(COMPANY_BV_RATIO);
      setHubProjectId(null);
      setLoading(false);
      return;
    }

    setHubProjectId(resolved.data.writeProjectId);
    const { data: projectRow, error: projectError } = await supabase
      .from(PROJECTS_TABLE)
      .select('company_bv_ratio')
      .eq('id', resolved.data.writeProjectId)
      .maybeSingle();
    if (projectError && !isAbortError(projectError)) {
      setError(projectError.message);
      setRows([]);
      setLoading(false);
      return;
    }
    setCompanyBvRatio(parseCompanyBvRatio(projectRow?.company_bv_ratio ?? COMPANY_BV_RATIO) ?? COMPANY_BV_RATIO);
    const { data, error: err } = await supabase
      .from(QUOTATION_BV_TABLE)
      .select('*, staff:staffs!staff_id ( display_name )')
      .in('project_id', resolved.data.projectIds)
      .order('created_at', { ascending: true });

    if (err) {
      if (isAbortError(err)) {
        setLoading(false);
        return;
      }
      setError(err.message);
      setRows([]);
    } else {
      setError(null);
      setRows(((data as DbRow[] | null) ?? []).map(mapRow));
    }
    setLoading(false);
  }, [relatedType, relatedId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addRow = useCallback(
    async (input: QuotationBvInput) => {
      if (!hubProjectId) return { data: null, error: { message: '缺少項目' } };
      const staffId = input.staffId.trim();
      const bvRatio = parseBvRatio(input.bvRatio);
      if (!staffId) return { data: null, error: { message: '請選擇協作者' } };
      if (bvRatio == null) return { data: null, error: { message: 'BV 比例須為大於 0、不大於協作者上限的數字' } };

      const now = new Date().toISOString();
      const { data, error: err } = await supabase
        .from(QUOTATION_BV_TABLE)
        .insert({
          project_id: hubProjectId,
          staff_id: staffId,
          bv_ratio: bvRatio,
          created_at: now,
          updated_at: now,
        })
        .select('*, staff:staffs!staff_id ( display_name )')
        .single();

      if (!err && data) {
        const mapped = mapRow(data as DbRow);
        setRows((prev) => [...prev, mapped]);
        return { data: mapped, error: null };
      }
      return { data: null, error: err };
    },
    [hubProjectId],
  );

  const updateRow = useCallback(async (id: string, input: Partial<QuotationBvInput>) => {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.staffId !== undefined) {
      const staffId = input.staffId.trim();
      if (!staffId) return { error: { message: '請選擇協作者' } };
      patch.staff_id = staffId;
    }
    if (input.bvRatio !== undefined) {
      const bvRatio = parseBvRatio(input.bvRatio);
      if (bvRatio == null) return { error: { message: 'BV 比例須為大於 0、不大於協作者上限的數字' } };
      patch.bv_ratio = bvRatio;
    }

    const { data, error: err } = await supabase
      .from(QUOTATION_BV_TABLE)
      .update(patch)
      .eq('id', id)
      .select('*, staff:staffs!staff_id ( display_name )')
      .single();

    if (!err && data) {
      const mapped = mapRow(data as DbRow);
      setRows((prev) => prev.map((row) => (row.id === id ? mapped : row)));
    }
    return { error: err };
  }, []);

  const deleteRow = useCallback(async (id: string) => {
    const { error: err } = await supabase.from(QUOTATION_BV_TABLE).delete().eq('id', id);
    if (!err) setRows((prev) => prev.filter((row) => row.id !== id));
    return { error: err };
  }, []);

  const saveBulk = useCallback(
    async (inputs: QuotationBvInput[], companyRatio: number = companyBvRatio) => {
      if (!hubProjectId) return { error: { message: '缺少項目' } };
      const nextCompany = parseCompanyBvRatio(companyRatio);
      if (nextCompany == null) return { error: { message: '公司 BV 比例須為大於 0、小於 100 的數字' } };
      const staffPool = staffPoolForCompany(nextCompany);

      const next: QuotationBvInput[] = [];
      const seen = new Set<string>();
      for (const input of inputs) {
        const staffId = input.staffId.trim();
        if (!staffId) return { error: { message: '請選擇協作者' } };
        if (seen.has(staffId)) return { error: { message: '同一同事不可重複分配' } };
        const bvRatio = parseBvRatio(input.bvRatio, staffPool);
        if (bvRatio == null) return { error: { message: `BV 比例須為大於 0、不大於 ${staffPool} 的數字` } };
        seen.add(staffId);
        next.push({ staffId, bvRatio });
      }

      if (wouldExceedStaffBvPool(0, sumBvRatios(next.map((row) => row.bvRatio)), staffPool)) {
        return { error: { message: `協作者 BV 合計不可超過 ${staffPool}%` } };
      }

      const { error: companyError } = await supabase
        .from(PROJECTS_TABLE)
        .update({ company_bv_ratio: nextCompany, updated_at: new Date().toISOString() })
        .eq('id', hubProjectId);
      if (companyError) return { error: companyError };

      const existingByStaff = new Map(rows.map((row) => [row.staffId, row]));
      const nextStaff = new Set(next.map((row) => row.staffId));
      const now = new Date().toISOString();

      for (const item of next) {
        const existing = existingByStaff.get(item.staffId);
        if (existing) {
          if (existing.bvRatio === item.bvRatio) continue;
          const { error: err } = await supabase
            .from(QUOTATION_BV_TABLE)
            .update({ bv_ratio: item.bvRatio, updated_at: now })
            .eq('id', existing.id);
          if (err) return { error: err };
        } else {
          const { error: err } = await supabase.from(QUOTATION_BV_TABLE).insert({
            project_id: hubProjectId,
            staff_id: item.staffId,
            bv_ratio: item.bvRatio,
            created_at: now,
            updated_at: now,
          });
          if (err) return { error: err };
        }
      }

      for (const row of rows) {
        if (nextStaff.has(row.staffId)) continue;
        const { error: err } = await supabase.from(QUOTATION_BV_TABLE).delete().eq('id', row.id);
        if (err) return { error: err };
      }

      await refresh();
      return { error: null };
    },
    [companyBvRatio, hubProjectId, rows, refresh],
  );

  return { rows, companyBvRatio, hubProjectId, loading, error, refresh, addRow, updateRow, deleteRow, saveBulk };
}
