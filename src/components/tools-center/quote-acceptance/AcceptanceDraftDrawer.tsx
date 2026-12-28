import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RefreshCw, X } from 'lucide-react';
import {
  fetchAcceptanceSyncSource,
  fetchProjectAcceptance,
  fetchProjectAcceptanceNos,
  useProjectAcceptances,
} from '@/hooks/useProjectAcceptances';
import { suggestAcceptanceNo } from '@/lib/projectAcceptance';
import type { ProjectAcceptance, ProjectAcceptanceForm } from '@/types/projectAcceptance';
import { AcceptanceBuilder } from './AcceptanceBuilder';

interface Props {
  open: boolean;
  /** quotation_client_project.id（必須是 system-dev 的 confirmed / closed 專案）。 */
  projectId: string;
  /** 傳 null 表示新建（自動同步主要報價單草稿）。 */
  acceptanceId: string | null;
  onClose: () => void;
  /** 建立、儲存、換版後通知外層刷新關聯驗收單卡片。 */
  onSaved?: () => void;
}

/**
 * 開驗收單・右側抽屜。
 * 載入完成後由 AcceptanceBuilder 自己畫全高雙欄抽屜（左側可展開 A4 預覽）；
 * 這裡只負責讀取既有驗收單或從主要報價單建立新草稿。
 */
export function AcceptanceDraftDrawer({ open, projectId, acceptanceId, onClose, onSaved }: Props) {
  const state = useProjectAcceptances(open ? projectId : null);
  const [record, setRecord] = useState<ProjectAcceptance | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createdRef = useRef(false);
  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;

  useEffect(() => {
    if (!open) {
      createdRef.current = false;
      setRecord(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRecord(null);
    void (async () => {
      try {
        if (acceptanceId) {
          const found = await fetchProjectAcceptance(acceptanceId);
          if (cancelled) return;
          if (found.projectId !== projectId) throw new Error('此驗收單不屬於目前專案');
          setRecord(found);
          return;
        }
        if (createdRef.current) return;
        createdRef.current = true;
        const existingNos = await fetchProjectAcceptanceNos(projectId);
        const acceptanceNo = suggestAcceptanceNo(existingNos);
        const source = await fetchAcceptanceSyncSource(projectId, acceptanceNo);
        const created = await state.createAcceptance(source.form, projectId, source.sourceQuoteId);
        if (cancelled) return;
        setRecord(created);
        savedRef.current?.();
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '開啟驗收單失敗');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // createAcceptance 是 useCallback 穩定值；只在抽屜開關或目標切換時重跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId, acceptanceId]);

  const save = async (
    current: ProjectAcceptance,
    form: ProjectAcceptanceForm,
    sourceQuoteId?: string | null,
  ): Promise<ProjectAcceptance> => {
    const saved = await state.updateAcceptance(
      current,
      form,
      sourceQuoteId === undefined ? undefined : { sourceQuoteId },
    );
    setRecord(saved);
    savedRef.current?.();
    return saved;
  };

  const replace = async (id: string): Promise<void> => {
    const next = await fetchProjectAcceptance(id);
    setRecord(next);
    savedRef.current?.();
  };

  if (!open) return null;

  if (record && !loading && !error) {
    return (
      <AcceptanceBuilder
        acceptance={record}
        onSave={save}
        onReplaced={replace}
        onClose={onClose}
        onChanged={() => savedRef.current?.()}
        onUploaded={() => {
          if (record) void replace(record.id);
        }}
      />
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex justify-end bg-[#0d1a2d]/35"
      role="presentation"
      onMouseDown={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="驗收單"
        className="relative inset-y-0 flex h-full w-full max-w-[min(880px,92vw)] flex-col bg-[#f7f7f5] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] bg-white px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-[#0d1a2d]">驗收單</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">
              {loading ? '正在同步主要報價單的客戶資訊與開發功能明細…' : '無法開啟驗收單'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉驗收單抽屜"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d]"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {loading && (
            <div className="flex items-center gap-2 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-4 py-10 text-[13px] text-muted-foreground">
              <Loader2 size={15} className="animate-spin" /> 正在載入驗收單…
            </div>
          )}
          {!loading && error && (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-4 text-[13px] text-rose-800">
              <p>無法開啟驗收單：{error}</p>
              <button
                type="button"
                onClick={() => {
                  createdRef.current = false;
                  setError(null);
                  setLoading(true);
                  void fetchProjectAcceptanceNos(projectId)
                    .then(async (existingNos) => {
                      const source = await fetchAcceptanceSyncSource(projectId, suggestAcceptanceNo(existingNos));
                      return state.createAcceptance(source.form, projectId, source.sourceQuoteId);
                    })
                    .then((created) => {
                      setRecord(created);
                      savedRef.current?.();
                    })
                    .catch((err) => setError(err instanceof Error ? err.message : '開啟驗收單失敗'))
                    .finally(() => setLoading(false));
                }}
                className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-[12px] font-medium text-rose-700 hover:bg-rose-100"
              >
                <RefreshCw size={13} /> 重試
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
