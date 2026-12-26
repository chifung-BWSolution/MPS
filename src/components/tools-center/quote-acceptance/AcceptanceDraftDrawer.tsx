import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Upload } from 'lucide-react';
import { QuoteSlideOver } from '@/components/quotation/QuoteSlideOver';
import { useQuotationDocs } from '@/hooks/useQuotationDocs';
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
 * 開驗收單・右側抽屜（55vw 以上寬度，內嵌 AcceptanceBuilder）。
 *
 * 新建：自動讀取主要報價單（或 Pitching fallback）→ 建立 draft → 立即進入編輯器；
 * 既有：載入該筆驗收單（草稿可編輯，已發出為只讀＋簽署面板）。
 */
export function AcceptanceDraftDrawer({ open, projectId, acceptanceId, onClose, onSaved }: Props) {
  const state = useProjectAcceptances(open ? projectId : null);
  const docs = useQuotationDocs(open ? projectId : undefined);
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
  const uploadedSignedDoc = record?.signedUploadDocId
    ? docs.rows.find((row) => row.id === record.signedUploadDocId)
    : undefined;
  const offlineUploaded = record?.signedUploadDocId != null || record?.signedMethod === 'offline_upload';

  return (
    <QuoteSlideOver
      open={open}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{record ? (acceptanceId ? `驗收單 · ${record.acceptanceNo}` : '開驗收單 · 編輯驗收單') : '開驗收單'}</span>
          {offlineUploaded && (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-700">
              <Upload size={10} /> 已上傳簽回件
            </span>
          )}
        </span>
      }
      subtitle={
        record
          ? (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {record.title || record.client || '未命名驗收單'} · v{record.version}
                  {record.payload.sourceQuoteNo ? ` · 來源報價 ${record.payload.sourceQuoteNo}` : ''}
                </span>
                {offlineUploaded && uploadedSignedDoc?.fileUrl && (
                  <a
                    href={uploadedSignedDoc.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-sky-700 underline"
                  >
                    檢視／下載簽回檔案 <ExternalLink size={10} />
                  </a>
                )}
              </span>
            )
          : '正在同步主要報價單的客戶資訊與開發功能明細…'
      }
      onClose={onClose}
    >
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
      {!loading && !error && record && (
        <AcceptanceBuilder
          key={record.id}
          acceptance={record}
          onSave={save}
          onReplaced={replace}
          onClose={onClose}
          onChanged={() => savedRef.current?.()}
          onUploaded={() => {
            if (record) void replace(record.id);
          }}
        />
      )}
    </QuoteSlideOver>
  );
}
