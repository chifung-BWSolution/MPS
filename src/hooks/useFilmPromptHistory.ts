import { useCallback, useEffect, useState } from 'react';
import {
  deleteFilmPromptGeneration,
  isMissingFilmPromptTable,
  listFilmPromptGenerations,
  type FilmPromptKind,
  type FilmPromptRecord,
} from '@/lib/filmPromptHistoryApi';

export function useFilmPromptHistory(kind: FilmPromptKind) {
  const [records, setRecords] = useState<FilmPromptRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);
    try {
      const rows = await listFilmPromptGenerations(kind);
      setRecords(rows);
      setError(null);
      setAvailable(true);
    } catch (err) {
      const missing = isMissingFilmPromptTable(err);
      setAvailable(!missing);
      setError(missing ? '歷史功能尚未啟用（資料表未建立）' : err instanceof Error ? err.message : '載入歷史失敗');
    } finally {
      if (!options?.silent) setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const remove = useCallback(async (id: string) => {
    await deleteFilmPromptGeneration(id);
    setRecords((previous) => previous.filter((row) => row.id !== id));
  }, []);

  return { records, loading, error, available, refresh, remove };
}
