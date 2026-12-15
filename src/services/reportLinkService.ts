import { supabase } from '@/lib/supabase';
import type { AITool } from '@/data/dayReportDataV2';
import type { DayReportOutput } from '@/lib/dayReportOutput';
import type { DayReportProgressLevel, DayReportWorkUrgency } from '@/lib/dayReportWorkload';
import {
  chooseStaffUuid,
  isStaffUuid,
  remapStaleStaffUuid,
} from '@/services/staffIdentity';

export {
  chooseStaffUuid,
  isPlaceholderStaff,
  isStaffUuid,
  localDateString,
  remapStaleStaffUuid,
} from '@/services/staffIdentity';

export type ReportFormEntry = {
  category: string;
  relatedId: string;
  relatedName: string;
  title: string;
  hours: number;
  output: DayReportOutput;
  progressLevel: DayReportProgressLevel | null;
  workUrgency: DayReportWorkUrgency | null;
  outputFiles: File[];
  isAiAssisted: boolean;
  aiTools: AITool[];
  aiToolsV2: {
    copywriting: string[];
    copywritingOther: string;
    image: string[];
    imageOther: string;
    video: string[];
    videoOther: string;
  };
};

type SystemUserLike = {
  staff_id?: string;
  auth_user_id?: string | null;
  bubble_staff_id?: string;
  email?: string;
} | null;

async function lookupLoginStaffIdByAuthUserId(authUserId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('staff_id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  const id = remapStaleStaffUuid((data as { staff_id?: string } | null)?.staff_id);
  return isStaffUuid(id) ? id : null;
}

/** Sync staffs.id from the already-verified session profile. No network. */
export function staffUuidFromSession(systemUser: SystemUserLike): string | null {
  if (!systemUser) return null;
  const sessionStaffId = remapStaleStaffUuid(systemUser.staff_id);
  return isStaffUuid(sessionStaffId) ? sessionStaffId : null;
}

/**
 * Resolve staffs.id for report load/save.
 * Default: trust the session staff_id (Google / bypass already verified at login).
 * Pass `{ refreshFromLogin: true }` to re-read users.staff_id via auth_user_id.
 */
export async function resolveStaffUuid(
  systemUser: SystemUserLike,
  options?: { refreshFromLogin?: boolean },
): Promise<string | null> {
  if (!systemUser) return null;

  const sessionStaffId = remapStaleStaffUuid(systemUser.staff_id);
  if (!options?.refreshFromLogin && isStaffUuid(sessionStaffId)) {
    return sessionStaffId;
  }

  const authUserId = (systemUser.auth_user_id || '').trim();
  let loginStaffId: string | null = null;
  if (authUserId) {
    loginStaffId = await lookupLoginStaffIdByAuthUserId(authUserId);
  }

  return chooseStaffUuid({ loginStaffId, sessionStaffId });
}

/** @deprecated Use resolveStaffUuid — FK columns now store staffs.id (uuid). */
export async function resolveBubbleStaffId(systemUser: SystemUserLike): Promise<string | null> {
  return resolveStaffUuid(systemUser);
}
