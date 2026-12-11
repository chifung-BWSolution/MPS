import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface UserPreferences {
  email_notifications: boolean;
  inapp_notifications: boolean;
  daily_digest: boolean;
}

const DEFAULTS: UserPreferences = {
  email_notifications: true,
  inapp_notifications: true,
  daily_digest: false,
};

function table() {
  return supabase as unknown as {
    from: (name: string) => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => Promise<{
            data: Record<string, unknown> | null;
            error: { message: string } | null;
          }>;
        };
      };
      upsert: (value: unknown) => Promise<{ error: { message: string } | null }>;
    };
  };
}

export function useUserPreferences() {
  const [userId, setUserId] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const { data, error: err } = await table()
      .from('user_preferences')
      .select('email_notifications, inapp_notifications, daily_digest')
      .eq('user_id', userId)
      .maybeSingle();
    if (err) {
      setError(err.message);
    } else if (data) {
      setPreferences({
        email_notifications: data.email_notifications !== false,
        inapp_notifications: data.inapp_notifications !== false,
        daily_digest: data.daily_digest === true,
      });
      setError(null);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (patch: Partial<UserPreferences>) => {
      if (!userId) return { ok: false as const, error: '尚未登入' };
      const next = { ...preferences, ...patch };
      setPreferences(next);
      const { error: err } = await table()
        .from('user_preferences')
        .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() });
      if (err) {
        setError(err.message);
        return { ok: false as const, error: err.message };
      }
      setError(null);
      return { ok: true as const };
    },
    [preferences, userId],
  );

  return { preferences, loading, error, save };
}
