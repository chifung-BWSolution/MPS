import { supabase } from '@/lib/supabase';
import {
  isActiveStaffEmployment,
  sortStaffByActiveThenName,
} from '@/lib/staffSelectOptions';

export type StaffDirectoryOption = {
  staffId: string;
  displayName: string;
  inactive: boolean;
};

export async function fetchStaffDirectoryOptions(): Promise<StaffDirectoryOption[]> {
  const { data, error } = await supabase
    .from('staffs')
    .select('id, display_name, status, termination_date')
    .not('id', 'is', null)
    .order('display_name');

  if (error) throw error;

  const options = (data ?? [])
    .filter(r => r.id)
    .map(r => ({
      staffId: r.id as string,
      displayName: (r.display_name as string) || (r.id as string),
      inactive: !isActiveStaffEmployment({
        status: r.status as string | null,
        termination_date: r.termination_date as string | null,
      }),
    }));

  return sortStaffByActiveThenName(
    options,
    (row) => row.displayName,
    (row) => !row.inactive,
  );
}

/** Map a stored staff key onto staffs.id. */
export function resolveStaffOptionId(
  storedId: string | null | undefined,
  staffOptions: StaffDirectoryOption[],
): string {
  if (!storedId) return '';
  if (staffOptions.some(s => s.staffId === storedId)) return storedId;
  return storedId;
}
