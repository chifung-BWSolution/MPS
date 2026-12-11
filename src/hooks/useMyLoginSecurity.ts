import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export interface LoginLogItem {
  id: string;
  email: string;
  login_method: string;
  ip_address: string | null;
  created_at: string;
  success: boolean;
}

export interface MfaState {
  enabled: boolean;
  factorCount: number;
  error: string | null;
}

export function useMyLoginSecurity() {
  const { session, systemUser, signOut } = useAuth();
  const [logs, setLogs] = useState<LoginLogItem[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [mfa, setMfa] = useState<MfaState>({ enabled: false, factorCount: 0, error: null });
  const [signingOut, setSigningOut] = useState(false);
  const [mfaBusy, setMfaBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);

  const email = systemUser?.email || session?.user?.email || '';

  const refreshLogs = useCallback(async () => {
    if (!email) {
      setLogs([]);
      setLogsLoading(false);
      return;
    }
    setLogsLoading(true);
    try {
      const { data, error } = await (supabase as unknown as {
        from: (name: string) => {
          select: (columns: string) => {
            eq: (column: string, value: string) => {
              order: (column: string, options: { ascending: boolean }) => {
                limit: (count: number) => Promise<{
                  data: Record<string, unknown>[] | null;
                  error: { message: string } | null;
                }>;
              };
            };
          };
        };
      })
        .from('login_logs')
        .select('id, email, login_method, ip_address, created_at, success')
        .eq('email', email)
        .order('created_at', { ascending: false })
        .limit(12);
      if (error) throw new Error(error.message);
      setLogs(
        (data ?? []).map((row) => ({
          id: String(row.id ?? ''),
          email: String(row.email ?? ''),
          login_method: String(row.login_method ?? ''),
          ip_address: (row.ip_address as string | null) ?? null,
          created_at: String(row.created_at ?? ''),
          success: row.success !== false,
        })),
      );
    } catch {
      setLogs([]);
    } finally {
      setLogsLoading(false);
    }
  }, [email]);

  const refreshMfa = useCallback(async () => {
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) {
        setMfa({ enabled: false, factorCount: 0, error: error.message });
        return;
      }
      const factors = data?.totp ?? [];
      const verified = factors.filter((factor) => factor.status === 'verified');
      setMfa({ enabled: verified.length > 0, factorCount: verified.length, error: null });
    } catch (e) {
      setMfa({ enabled: false, factorCount: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void refreshLogs();
    void refreshMfa();
  }, [refreshLogs, refreshMfa]);

  const startMfaEnrollment = useCallback(async () => {
    setMfaBusy(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'MPS',
      });
      if (error) throw new Error(error.message);
      const totp = (data as unknown as { id: string; totp?: { qr_code?: string; secret?: string } });
      setEnrollment({
        factorId: totp.id,
        qrCode: totp.totp?.qr_code ?? '',
        secret: totp.totp?.secret ?? '',
      });
      return { ok: true as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    } finally {
      setMfaBusy(false);
    }
  }, []);

  const verifyMfaEnrollment = useCallback(async (code: string) => {
    if (!enrollment) return { ok: false as const, error: '尚未開始綁定' };
    setMfaBusy(true);
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: enrollment.factorId,
      });
      if (challengeError) throw new Error(challengeError.message);
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: enrollment.factorId,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verifyError) throw new Error(verifyError.message);
      setEnrollment(null);
      await refreshMfa();
      return { ok: true as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    } finally {
      setMfaBusy(false);
    }
  }, [enrollment, refreshMfa]);

  const cancelMfaEnrollment = useCallback(async () => {
    if (!enrollment) {
      setEnrollment(null);
      return;
    }
    try {
      await supabase.auth.mfa.unenroll({ factorId: enrollment.factorId });
    } catch {
      // 綁定未完成時 unenroll 可能失敗；清掉本機狀態即可。
    }
    setEnrollment(null);
  }, [enrollment]);

  const signOutEverywhere = useCallback(async () => {
    setSigningOut(true);
    try {
      await supabase.auth.signOut({ scope: 'global' });
      await signOut();
      return { ok: true as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    } finally {
      setSigningOut(false);
    }
  }, [signOut]);

  return {
    email,
    logs,
    logsLoading,
    mfa,
    signingOut,
    signOutEverywhere,
    refreshLogs,
    refreshMfa,
    mfaBusy,
    enrollment,
    startMfaEnrollment,
    verifyMfaEnrollment,
    cancelMfaEnrollment,
  };
}
