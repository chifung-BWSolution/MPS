export type StaffEmploymentFields = {
  status?: string | null;
  termination_date?: string | null;
  inactive?: boolean;
};

export function isActiveStaffEmployment(staff: StaffEmploymentFields): boolean {
  if (staff.inactive === true) return false;
  const status = (staff.status || '').trim().toLowerCase();
  const terminationDate = (staff.termination_date || '').trim();
  if (staff.inactive === false && !status && !terminationDate) return true;
  return status === 'active' && !terminationDate;
}

export function compareStaffName(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
}

export function sortStaffByActiveThenName<T>(
  rows: T[],
  getName: (row: T) => string,
  isActive: (row: T) => boolean = (row) => isActiveStaffEmployment(row as StaffEmploymentFields),
): T[] {
  return [...rows].sort((left, right) => {
    const leftActive = isActive(left);
    const rightActive = isActive(right);
    if (leftActive !== rightActive) return leftActive ? -1 : 1;
    return compareStaffName(getName(left), getName(right));
  });
}

export function sortActiveStaffByName<T>(
  rows: T[],
  getName: (row: T) => string,
): T[] {
  return [...rows].sort((left, right) => compareStaffName(getName(left), getName(right)));
}
