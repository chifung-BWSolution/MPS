import { useMemo } from 'react';
import { FieldTitle } from '@/components/ui/required-mark';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { StaffAssignment } from '@/types/videoWorkflow';
import {
  resolveStaffOptionId,
  type StaffDirectoryOption,
} from '@/services/staffDirectoryService';

type Props = {
  label: string;
  value?: StaffAssignment;
  staffOptions: StaffDirectoryOption[];
  onChange: (next?: StaffAssignment) => void;
};

export function StaffAssignmentField({ label, value, staffOptions, onChange }: Props) {
  // Legacy schedule JSON may still store Bubble staff ids; map to staffs.id for the Select.
  const resolvedUserId = useMemo(
    () => resolveStaffOptionId(value?.userId, staffOptions, value?.displayName),
    [value?.displayName, value?.userId, staffOptions],
  );
  const matchedStaff = staffOptions.find((s) => s.staffId === resolvedUserId);
  /** 找不到現任員工時仍顯示舊資料名稱，不讓欄位變成空白。 */
  const legacyFallback = value?.userId && !matchedStaff
    ? { id: value.userId, name: value.displayName?.trim() || value.userId }
    : null;
  const selectedInactive = matchedStaff?.inactive || Boolean(legacyFallback);

  const handleStaff = (userId: string) => {
    const staff = staffOptions.find(s => s.staffId === userId);
    onChange({
      userId,
      displayName: staff?.displayName ?? userId,
      scheduledAt: value?.scheduledAt ?? '',
    });
  };

  const handleTime = (scheduledAt: string) => {
    if (!resolvedUserId) {
      onChange(undefined);
      return;
    }
    const staff = staffOptions.find(s => s.staffId === resolvedUserId);
    onChange({
      userId: resolvedUserId,
      displayName: staff?.displayName ?? value?.displayName ?? resolvedUserId,
      scheduledAt,
    });
  };

  return (
    <div className="border border-border/60 rounded-md p-3 bg-slate-50/50 space-y-2">
      <FieldTitle as="p" className="text-[12px] font-semibold text-slate-700">{label}</FieldTitle>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] text-muted-foreground block mb-1">負責人</label>
          <Select value={resolvedUserId || ''} onValueChange={handleStaff}>
            <SelectTrigger className={cn('h-8 text-[12px]', selectedInactive && 'line-through')}>
              <SelectValue placeholder="選擇人員" />
            </SelectTrigger>
            <SelectContent>
              {legacyFallback && (
                <SelectItem key={legacyFallback.id} value={legacyFallback.id} className="line-through">
                  {legacyFallback.name}（舊資料）
                </SelectItem>
              )}
              {staffOptions.map(s => (
                <SelectItem
                  key={s.staffId}
                  value={s.staffId}
                  className={s.inactive ? 'line-through' : undefined}
                >
                  {s.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-[11px] text-muted-foreground block mb-1">計劃時間</label>
          <Input
            type="datetime-local"
            value={value?.scheduledAt ?? ''}
            onChange={e => handleTime(e.target.value)}
            className="h-8 text-[12px]"
          />
        </div>
      </div>
    </div>
  );
}
