import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Building2, Check, ChevronDown, Copy, Info, Loader2, Lock, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import { QuotationSectionProvider } from '@/context/QuotationSectionContext';
import { useActiveStaffOptions } from '@/hooks/useActiveStaffOptions';
import { useQuotationClientList } from '@/hooks/useQuotationClientList';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { toQuotationClientSelectOption } from '@/data/quotationClientList';
import { formatProjectTypes } from '@/data/pitchingData';
import { fmtC } from '@/lib/eventQuote';
import { eventQuotePdfBlob } from '@/lib/eventQuotePdf';
import { getSiteOrigin } from '@/lib/siteUrl';
import {
  QUOTE_STATUS_LABEL,
  SIGNATURE_PDPO_NOTICE,
  canCreateQuoteVersion,
  invoiceUnlocked,
  isPayloadLocked,
  normalizeQuoteStatus,
  type QuoteKind,
} from '@/lib/quoteEsign';
import { isQuoteProjectLinked } from '@/lib/quoteProjectGuard';
import { parseServicePeriods } from '@/lib/servicePeriods';
import { quotePublic, saveBlob, uploadQuoteFile, type PublicQuoteDto } from '@/lib/quoteEsignApi';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import { webQuotePdfBlob } from '@/lib/webQuotePdf';
import { QuoteConfirmDialog } from './QuoteConfirmDialog';
import { QuoteStatusBadge } from './QuoteStatusBadge';
import { waitForPaint, waitForPreviewImages } from './waitForPreview';
import type { PitchingFormValues } from '@/components/quotation/PitchingModule';

const PitchingFormModal = lazy(async () => {
  const mod = await import('@/components/quotation/PitchingModule');
  return { default: mod.PitchingFormModal };
});

export type StaffContext = {
  quote: {
    status: string;
    version: number;
    quote_no: string;
    project_id: string | null;
    invoice_no: string | null;
    receipt_no: string | null;
    invoice_trigger: string;
    declined_reason: string;
    signed_method?: 'online' | 'offline_upload';
    signed_upload_doc_id?: string | null;
  };
  share: { token: string; expires_at: string; customer_email: string | null; view_count: number } | null;
  dto: PublicQuoteDto;
  /** 線下簽回件綁定的已歸檔檔案（僅 offline_upload 時有值）。 */
  signed_upload_doc?: {
    id: string;
    file_name: string;
    file_url: string;
    document_date: string | null;
  } | null;
};

/** 抽屜版卡片：白底、細邊框、圓角，取代貫穿全寬的水平分隔線。 */
function DrawerCard({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[10px] border border-[#e2e8f0] bg-white p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold tracking-tight text-[#0d1a2d]">{title}</h3>
          {hint ? <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">{hint}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** 報價摘要 2×2 網格中的一格。 */
function MetaCell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-[#f8fafc] px-2.5 py-2">
      <p className="text-[10.5px] text-slate-400">{label}</p>
      <p className="mt-0.5 truncate text-[12.5px] font-medium text-[#0d1a2d]">{value}</p>
    </div>
  );
}

/** 專案類型短標籤：BWL / BWT / BWG；查不到對照就留白。 */
function projectTypeTag(value: string | null | undefined): string {
  const label = formatProjectTypes(value);
  const matched = label.match(/BWL|BWT|BWG/i);
  if (matched) return matched[0].toUpperCase();
  const raw = (value || '').toLowerCase();
  if (raw.startsWith('bwl')) return 'BWL';
  if (raw.startsWith('bwt')) return 'BWT';
  if (raw.startsWith('bwg')) return 'BWG';
  return '';
}

function normalizeKey(value: string | null | undefined): string {
  return (value || '').toLowerCase().replace(/[\s\-_()（）.,/&·]+/g, '');
}

function displayProjectSeedName(customerName: string, title: string): string {
  return (title || customerName || '').trim();
}

function shortDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = String(value).slice(0, 10).split('-');
  return year && month && day ? `${Number(day)}/${Number(month)}/${year}` : String(value).slice(0, 10);
}

/** 報價總額（活動：項目加總扣折扣；網頁：一次性開發費扣折扣）。 */
function summaryTotal(dto: PublicQuoteDto): number {
  const acceptance = dto.acceptance;
  if (acceptance) {
    if (!acceptance.show_amount) return 0;
    const subtotal = (acceptance.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
    const value = Number(acceptance.discount_value) || 0;
    const discount =
      value > 0
        ? acceptance.discount_type === 'amount'
          ? Math.min(subtotal, value)
          : Math.min(subtotal, Math.round((subtotal * value) / 100))
        : 0;
    return Math.max(0, subtotal - discount);
  }
  const event = dto.event;
  if (event) {
    const subtotal = (event.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
    const value = Number(event.discount_value) || 0;
    const discount =
      event.discount_enabled && value > 0
        ? event.discount_type === 'amount'
          ? value
          : (subtotal * value) / 100
        : 0;
    return Math.max(0, subtotal - discount);
  }
  const web = dto.web;
  if (web) {
    const subtotal = (web.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
    const value = Number(web.discount_value) || 0;
    const discount = value > 0 ? (web.discount_type === 'amount' ? value : Math.round((subtotal * value) / 100)) : 0;
    return Math.max(0, subtotal - discount);
  }
  return 0;
}

export function QuoteLifecyclePanel({
  kind,
  quoteId,
  projectId,
  customerName,
  title,
  previewRef,
  onStatus,
  onReplaced,
  onOverlay,
  onContext,
  onChanged,
  onDirtyChange,
  onCommentsRead,
  prepare,
  variant = 'panel',
  onOpenPreview,
  legacyImmediateLink = false,
}: {
  kind: QuoteKind;
  quoteId?: string;
  /** 已儲存的關聯專案；面板版以此初始化草稿，儲存後由 staff_context 再同步。 */
  projectId?: string | null;
  webType?: string | null;
  customerName: string;
  title: string;
  previewRef: React.RefObject<HTMLDivElement | null>;
  onStatus: (patch: {
    status?: string;
    version?: number;
    quoteNo?: string | null;
    projectId?: string | null;
    invoiceNo?: string | null;
    receiptNo?: string | null;
  }) => void;
  onReplaced: (id: string) => Promise<void>;
  onOverlay: (overlay: QuotePreviewOverlay) => void;
  /** 簽署台詳情抽屜用：把 staff_context 的完整快照交給外殼畫預覽。 */
  onContext?: (context: StaffContext) => void;
  /** 抽屜內完成發送、延期、撤銷、補章、作廢、留言、關聯項目等實際變更後通知外層。 */
  onChanged?: () => void;
  /** 面板版關聯專案草稿是否有未儲存變更；供報價頁的離開守衛使用。 */
  onDirtyChange?: (dirty: boolean) => void;
  /** 把客戶留言標為已讀後通知外層，只更新該列未讀數。 */
  onCommentsRead?: () => void;
  prepare?: () => Promise<void>;
  /** `drawer`：簽署台詳情抽屜的單欄卡片流；`panel`：原報價編輯頁的密集面板。 */
  variant?: 'panel' | 'drawer';
  /** 抽屜版「查看完整報價單」：開啟獨立預覽彈窗。 */
  onOpenPreview?: () => void;
  /** 相容舊抽屜：保留原本常駐展開、點選即寫入的關聯專案清單。 */
  legacyImmediateLink?: boolean;
}) {
  const { systemUser } = useAuth();
  const projects = useQuotationClientProjects();
  const { records: clientListRecords, addClient } = useQuotationClientList();
  const { options: staffOptions } = useActiveStaffOptions([systemUser?.staff_id]);
  const [context, setContext] = useState<StaffContext | null>(null);
  const [email, setEmail] = useState('');
  const [comment, setComment] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [draftProjectId, setDraftProjectId] = useState<string | null>(() => projectId?.trim() || null);
  const [busy, setBusy] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const isAcceptance = kind === 'acceptance';
  const docLabel = isAcceptance ? '驗收單' : '報價單';
  const savedProjectId = context?.quote.project_id ?? null;
  const projectSelectionDirty = variant === 'panel'
    && !legacyImmediateLink
    && !isAcceptance
    && draftProjectId !== savedProjectId;

  useEffect(() => {
    onDirtyChange?.(projectSelectionDirty);
  }, [onDirtyChange, projectSelectionDirty]);

  const load = async (options: { syncProject?: boolean } = {}) => {
    if (!quoteId) return;
    const next = await quotePublic<StaffContext>({ action: 'staff_context', kind, quote_id: quoteId });
    setContext(next);
    if (options.syncProject) {
      setDraftProjectId(next.quote.project_id ?? null);
      setProjectPickerOpen(false);
      setProjectQuery('');
    }
    onContext?.(next);
    setEmail(next.share?.customer_email || '');
    const customer = next.dto.signatures.find((item) => item.side === 'customer');
    const offlineUploaded = kind === 'acceptance' && next.quote.signed_method === 'offline_upload';
    onOverlay({
      customerImageUrl: customer?.image_url,
      customerName: customer?.signer_name,
      customerTitle: customer?.signer_title,
      signedAt: customer?.signed_at,
      companyStamped: offlineUploaded
        ? false
        : next.dto.status === 'completed' || next.dto.signatures.some((item) => item.side === 'company'),
    });
    onStatus({
      status: next.quote.status,
      version: next.quote.version,
      quoteNo: next.quote.quote_no,
      projectId: next.quote.project_id,
      invoiceNo: next.quote.invoice_no,
      receiptNo: next.quote.receipt_no,
    });
    if (next.dto.comments.some((item) => item.author_side === 'customer')) {
      await quotePublic({ action: 'staff_mark_read', kind, quote_id: quoteId });
      onCommentsRead?.();
    }
  };

  /** 只有實際動作成功後才呼叫；抽屜第一次載入與單純關閉都不會走到這裡。 */
  const refreshAfterMutation = async (options: { syncProject?: boolean } = {}) => {
    await load(options);
    onChanged?.();
  };

  useEffect(() => {
    if (!quoteId) return;
    void load({ syncProject: true }).catch((error) => {
      toast.error(error instanceof Error ? error.message : '未能讀取簽署狀態');
    });
    // load is recreated each render; quote id is the refresh key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, quoteId]);

  const run = async (name: string, task: () => Promise<void>) => {
    setBusy(name);
    try {
      await task();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失敗');
    }
    setBusy('');
  };

  if (!quoteId) {
    return (
      <section className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 text-sm text-slate-600">
        請先儲存{kind === 'acceptance' ? '驗收單' : '報價單'}，才可以產生客戶連結。
      </section>
    );
  }

  const status = normalizeQuoteStatus(context?.quote.status);
  const locked = isPayloadLocked(status);
  const shareUrl = context?.share ? `${getSiteOrigin()}/quote/view/${context.share.token}` : '';
  const matchingProjects = projects.records.filter((record) => {
    const keyword = projectQuery.trim().toLowerCase();
    if (!keyword) return true;
    return `${record.displayName} ${record.clientName} ${record.pitchingId}`.toLowerCase().includes(keyword);
  });
  const draftProject = projects.records.find((record) => record.id === draftProjectId) ?? null;
  const panelProjectOptions = [...matchingProjects]
    .sort((left, right) => {
      const rank = (id: string) => (id === draftProjectId ? 0 : id === savedProjectId ? 1 : 2);
      return rank(left.id) - rank(right.id);
    })
    .slice(0, 50);

  const capturePdf = async () => {
    const root = previewRef.current;
    if (!root) throw new Error('預覽尚未準備好');
    await waitForPreviewImages(root);
    return kind === 'event' ? eventQuotePdfBlob(root) : webQuotePdfBlob(root);
  };

  // ---- 動作（兩種版型共用同一份行為） ----

  const sendQuote = async () => {
    if (projectSelectionDirty) {
      throw new Error('關聯專案已變更，請先儲存關聯');
    }
    if (context && !isQuoteProjectLinked(context.quote.project_id)) {
      throw new Error('請先關聯客戶項目再發送');
    }
    if (prepare) await prepare();
    const sent = await quotePublic<{ token: string }>({
      action: 'staff_send',
      kind,
      quote_id: quoteId,
      customer_email: email,
    });
    await navigator.clipboard.writeText(`${getSiteOrigin()}/quote/view/${sent.token}`);
    toast.success('已發送，連結已複製');
    await refreshAfterMutation();
  };

  const requestSend = () => {
    const event = context?.dto.event;
    const missingEventInfo =
      kind === 'event' && context ? !event?.event_date?.trim() || !event?.event_venue?.trim() : false;
    if (missingEventInfo) {
      setConfirmSend(true);
      return;
    }
    void run('send', sendQuote);
  };

  const copyShare = () => {
    void navigator.clipboard
      .writeText(shareUrl)
      .then(() => toast.success('已複製連結'))
      .catch(() => toast.error('複製失敗，請手動選取連結'));
  };

  const extendShare = () =>
    void run('extend', async () => {
      await quotePublic({ action: 'staff_extend', kind, quote_id: quoteId, days: 14 });
      toast.success('已延期 14 天');
      await refreshAfterMutation();
    });

  const revokeShare = () =>
    void run('revoke', async () => {
      await quotePublic({ action: 'staff_revoke', kind, quote_id: quoteId });
      toast.success('連結已撤銷');
      await refreshAfterMutation();
    });

  const createVersion = () =>
    void run('version', async () => {
      if (projectSelectionDirty) {
        throw new Error('關聯專案已變更，請先儲存關聯');
      }
      if (context && !isQuoteProjectLinked(context.quote.project_id)) {
        throw new Error('請先關聯客戶項目再建立新版本');
      }
      const created = await quotePublic<{ id: string }>({ action: 'staff_new_version', kind, quote_id: quoteId });
      toast.success('已建立新版本');
      await onReplaced(created.id);
    });

  const counterSign = () =>
    void run('stamp', async () => {
      const fresh = await quotePublic<StaffContext>({ action: 'staff_context', kind, quote_id: quoteId });
      const customer = fresh.dto.signatures.find((item) => item.side === 'customer');
      setContext(fresh);
      onContext?.(fresh);
      onOverlay({
        customerImageUrl: customer?.image_url,
        customerName: customer?.signer_name,
        customerTitle: customer?.signer_title,
        signedAt: customer?.signed_at,
        companyStamped: true,
      });
      try {
        await waitForPaint();
        const blob = await capturePdf();
        const ticket = await quotePublic<{ path: string; token: string }>({
          action: 'staff_upload_url',
          kind,
          quote_id: quoteId,
        });
        await uploadQuoteFile(ticket.path, ticket.token, blob, 'application/pdf');
        await quotePublic({
          action: 'staff_counter_sign',
          kind,
          quote_id: quoteId,
          path: ticket.path,
          origin: getSiteOrigin(),
        });
      } catch (error) {
        // 補章或歸檔失敗：還原成客戶已簽、未蓋公司章的預覽，保留「補蓋公司章並回傳」按鈕供重試。
        onOverlay({
          customerImageUrl: customer?.image_url,
          customerName: customer?.signer_name,
          customerTitle: customer?.signer_title,
          signedAt: customer?.signed_at,
          companyStamped: false,
        });
        throw error;
      }
      toast.success('已補章並回傳');
      if (fresh.share && !fresh.share.customer_email) {
        const completedUrl = `${getSiteOrigin()}/quote/view/${fresh.share.token}`;
        try {
          await navigator.clipboard.writeText(completedUrl);
          toast.success('客戶未設電郵，已複製客戶連結');
        } catch {
          toast.info('客戶未設電郵，請按「複製連結」回傳給客戶');
        }
      }
      // 預設 on_completed：補章完成後自動開立發票並產生 PDF；失敗仍保留已完成的補章狀態。
      // 驗收單不開立發票／收據，補章後只由後端歸檔到項目文件。
      if (kind !== 'acceptance' && fresh.quote.invoice_trigger === 'on_completed' && !fresh.quote.invoice_no) {
        try {
          await issue('invoice', { companyStamped: true, auto: true });
        } catch (error) {
          toast.error(
            `已補章，但自動發票失敗：${error instanceof Error ? error.message : '未知錯誤'}；可在詳情按「轉發票」重試`,
          );
          await refreshAfterMutation();
        }
      } else {
        await refreshAfterMutation();
      }
    });

  const downloadArchivedPdf = () =>
    void run('pdf', async () => {
      const ticket = await quotePublic<{ url: string; file_name: string }>({
        action: 'staff_signed_pdf',
        kind,
        quote_id: quoteId,
      });
      const response = await fetch(ticket.url);
      if (!response.ok) throw new Error('留檔 PDF 下載失敗');
      saveBlob(await response.blob(), ticket.file_name);
    });

  const voidQuote = () =>
    void run('void', async () => {
      await quotePublic({
        action: 'staff_void',
        kind,
        quote_id: quoteId,
        reason: voidReason,
        origin: getSiteOrigin(),
      });
      toast.success('已作廢');
      await refreshAfterMutation();
    });

  const submitComment = () =>
    void run('comment', async () => {
      await quotePublic({ action: 'staff_comment', kind, quote_id: quoteId, body: comment });
      setComment('');
      await refreshAfterMutation();
    });

  const linkProject = (projectId: string) =>
    void run('link', async () => {
      await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: projectId });
      toast.success('已關聯專案');
      await refreshAfterMutation({ syncProject: true });
    });

  const saveLinkedProject = () => {
    const nextProjectId = draftProjectId?.trim() || '';
    if (!nextProjectId || !projectSelectionDirty) return;
    void run('link', async () => {
      await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: nextProjectId });
      toast.success('已關聯專案');
      await refreshAfterMutation({ syncProject: true });
    });
  };

  const createProject = () => setShowCreateProject(true);

  const handleCreateProject = async (form: PitchingFormValues) => {
    const selectedStaff = staffOptions.find((staff) => staff.value === form.mainPmId);
    try {
      const created = await projects.addRecord({
        clientId: form.clientId.trim(),
        clientName: form.clientName.trim(),
        displayName: form.displayName.trim(),
        inquiryDate: form.inquiryDate,
        signedDate: form.signedDate || undefined,
        handoverDate: form.handoverDate || undefined,
        contractStartDate: form.contractStartDate || undefined,
        contractEndDate: form.contractEndDate || undefined,
        servicePeriods: parseServicePeriods(form.servicePeriods),
        description: form.description.trim() || undefined,
        projectTypeId: form.projectTypeId,
        assignedPm: '',
        assignedPmName: selectedStaff?.label || '',
        mainPmId: form.mainPmId.trim() || undefined,
        mainPmName: selectedStaff?.label || undefined,
        status: 'initial',
        webandsystemListId: form.webandsystemListId.trim() || undefined,
        asanaLink: form.asanaLink.trim() || undefined,
      });
      if (created.error || !created.data) {
        toast.error(created.error?.message || '未能建立專案');
        return;
      }
      await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: created.data.id });
      toast.success('已建立並關聯客戶項目');
      setShowCreateProject(false);
      await refreshAfterMutation({ syncProject: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '未能建立專案');
    }
  };

  const createProjectModal = showCreateProject ? (
    <Suspense fallback={null}>
      <QuotationSectionProvider moduleId={kind === 'web' ? 'system-dev' : 'quotation'}>
        <PitchingFormModal
          isOpen
          onClose={() => setShowCreateProject(false)}
          onSubmit={handleCreateProject}
          clientOptions={clientListRecords.map(toQuotationClientSelectOption)}
          staffOptions={staffOptions}
          defaultMainPmId={systemUser?.staff_id}
          defaultValues={
            displayProjectSeedName(customerName, title)
              ? { displayName: displayProjectSeedName(customerName, title) }
              : undefined
          }
          createTitle="新增客戶項目"
          onCreateClient={addClient}
        />
      </QuotationSectionProvider>
    </Suspense>
  ) : null;

  if (variant === 'drawer') {
    const shareExpired = context?.share ? new Date(context.share.expires_at).getTime() < Date.now() : false;
    const customerSignature = context?.dto.signatures.find((item) => item.side === 'customer');
    const signed = status === 'customer_signed' || status === 'completed';
    const customerKey = normalizeKey(customerName || context?.dto.customer_name);
    const suggestedIds = new Set(
      customerKey.length >= 2
        ? projects.records
            .filter((record) =>
              [record.clientName, record.companyNameEn, record.companyNameZh].some((value) => {
                const key = normalizeKey(value);
                return key.length >= 2 && (key.includes(customerKey) || customerKey.includes(key));
              }),
            )
            .map((record) => record.id)
        : [],
    );
    const linkedProject = projects.records.find((record) => record.id === context?.quote.project_id);
    const rankProject = (id: string) =>
      context?.quote.project_id === id ? 0 : suggestedIds.has(id) ? 1 : 2;
    const drawerProjects = [...matchingProjects].sort((a, b) => rankProject(a.id) - rankProject(b.id)).slice(0, 8);
    const comments = context?.dto.comments || [];
    const total = context ? summaryTotal(context.dto) : 0;
    const currency = context?.dto.currency ?? 'HKD';
    const acceptanceDto = context?.dto.acceptance ?? null;
    const hideAcceptanceAmounts = Boolean(acceptanceDto && !acceptanceDto.show_amount);
    const offlineUploaded = isAcceptance && context?.quote.signed_method === 'offline_upload';
    const signedUploadDoc = context?.signed_upload_doc ?? null;
    const summaryItems = context?.dto.event
      ? context.dto.event.items.map((item) => ({
          label: [item.category, item.name].filter(Boolean).join(' · '),
          price: item.price,
        }))
      : context?.dto.acceptance
        ? context.dto.acceptance.items.map((item) => ({ label: item.title, price: item.price ?? 0 }))
        : context?.dto.web
        ? context.dto.web.items.map((item) => ({ label: item.title, price: item.price }))
        : [];
    const docActionsAvailable =
      (context && kind !== 'acceptance' ? invoiceUnlocked(status, context.quote.invoice_trigger) : false) ||
      Boolean(context?.dto.pdf_url) ||
      (status !== 'draft' && status !== 'voided' && status !== 'superseded');
    const sendCardHint =
      status === 'draft'
        ? '發出後內容會自動鎖定；客戶可線上確認並補章。'
        : status === 'revision'
          ? '客戶要求修改；調整內容後請建立新版本再發送。'
          : status === 'declined'
            ? `客戶已拒絕此${docLabel}。`
            : status === 'voided'
              ? `此${docLabel}已作廢。`
              : status === 'superseded'
                ? '此版本已被新版本取代，內容只讀。'
                : `客戶可透過連結確認${docLabel}內容並簽署。`;

    return (
      <div className="space-y-3">
        {/* A. 簽署任務卡 */}
        {offlineUploaded ? (
          <DrawerCard title="線下簽回件已上傳" hint="已透過線下上傳簽回件完成驗收">
            <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11.5px] leading-relaxed text-sky-900">
              此驗收單已由客戶線下逐項確認、簽名及蓋章；簽回檔案已歸檔至項目文件，狀態標記為「雙方已簽署」。原線上簽署連結已撤銷，無需再補蓋公司章。
            </p>
            {signedUploadDoc?.file_url && (
              <a
                href={signedUploadDoc.file_url}
                target="_blank"
                rel="noreferrer"
                className="mt-3 flex items-center justify-between gap-2 rounded-md border border-sky-200 bg-white px-3 py-2 text-[12px] font-medium text-sky-700 no-underline transition-colors hover:bg-sky-50"
              >
                <span className="min-w-0 truncate">{signedUploadDoc.file_name || '檢視已上傳簽回檔案'}</span>
                <span className="shrink-0 text-[11.5px]">檢視簽回檔 →</span>
              </a>
            )}
            {signedUploadDoc?.document_date && (
              <p className="mt-2 text-[11px] text-slate-500">驗收／簽署日期：{shortDate(signedUploadDoc.document_date)}</p>
            )}
          </DrawerCard>
        ) : status === 'draft' ? (
          <DrawerCard title="發送客戶簽署連結" hint={sendCardHint}>
            <div className="space-y-1.5">
              <label htmlFor={`quote-email-${quoteId}`} className="text-[11.5px] font-medium text-slate-600">
                客戶電郵（補章完成時自動通知）
              </label>
              <Input
                id={`quote-email-${quoteId}`}
                className="h-9"
                placeholder="name@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <Button type="button" className="mt-3 h-10 w-full rounded-lg" disabled={!!busy} onClick={requestSend}>
              {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              發送簽署連結
            </Button>
          </DrawerCard>
        ) : signed ? (
          <DrawerCard
            title="簽署進度"
            hint={status === 'completed' ? '雙方已完成簽署，文件已存證。' : '客戶已簽署，補蓋公司章後即完成。'}
          >
            <div className="space-y-1.5 rounded-lg bg-[#f8fafc] px-3 py-2.5">
              <div className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-slate-500">客戶簽署</span>
                <span className="truncate font-medium text-[#0d1a2d]">
                  {customerSignature?.signer_name || context?.dto.customer_name || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-slate-500">簽署時間</span>
                <span className="text-slate-600">
                  {customerSignature?.signed_at
                    ? new Date(customerSignature.signed_at).toLocaleString('zh-HK', { hour12: false })
                    : '—'}
                </span>
              </div>
            </div>
            {status === 'customer_signed' && (
              <Button type="button" className="mt-3 h-10 w-full rounded-lg" disabled={!!busy} onClick={counterSign}>
                {busy === 'stamp' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                補蓋公司章並回傳
              </Button>
            )}
            {context?.share && (
              <div className="mt-3 flex items-center gap-2">
                <Input
                  readOnly
                  value={shareUrl}
                  className="h-8 min-w-0 flex-1 font-mono text-[11px] text-slate-500"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={copyShare}>
                  <Copy className="h-3.5 w-3.5" />
                  複製
                </Button>
              </div>
            )}
            {canCreateQuoteVersion(status) && (
              <Button type="button" variant="outline" size="sm" className="mt-2" disabled={!!busy} onClick={createVersion}>
                建立新版本
              </Button>
            )}
          </DrawerCard>
        ) : status === 'voided' || status === 'superseded' ? (
          <DrawerCard title="簽署狀態" hint={sendCardHint}>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
              {status === 'voided' ? `此${docLabel}已作廢，客戶連結不再有效。` : '此版本已被新版本取代，內容只讀。'}
            </p>
            {canCreateQuoteVersion(status) && (
              <Button type="button" variant="outline" size="sm" className="mt-3" disabled={!!busy} onClick={createVersion}>
                建立新版本
              </Button>
            )}
          </DrawerCard>
        ) : (
          <DrawerCard title="客戶簽署連結" hint={sendCardHint}>
            {context?.quote.declined_reason && (
              <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed whitespace-pre-wrap text-rose-700">
                拒絕原因：{context.quote.declined_reason}
              </p>
            )}
            {context?.share ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span>到期 {shortDate(context.share.expires_at)}</span>
                  <span>已瀏覽 {context.share.view_count} 次</span>
                  {context.share.customer_email && (
                    <span className="truncate">通知至 {context.share.customer_email}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={shareUrl}
                    className="h-9 min-w-0 flex-1 font-mono text-[11px] text-slate-600"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button type="button" variant="outline" className="h-9 shrink-0 px-3" onClick={copyShare}>
                    <Copy className="h-3.5 w-3.5" />
                    複製
                  </Button>
                </div>
                {shareExpired && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed text-amber-800">
                    客戶連結已過期；先「延期 14 天」再複製連結，或建立新版本。
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={extendShare}>
                    延期 14 天
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={revokeShare}>
                    撤銷連結
                  </Button>
                  {canCreateQuoteVersion(status) && (
                    <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={createVersion}>
                      建立新版本
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed text-amber-800">
                  這張{docLabel}目前沒有有效連結（可能已撤銷）。請建立新版本，在新版本重新產生連結再發送。
                </p>
                {canCreateQuoteVersion(status) && (
                  <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={createVersion}>
                    建立新版本
                  </Button>
                )}
              </div>
            )}
          </DrawerCard>
        )}

        {/* B. 報價／驗收摘要卡 */}
        {context && (
          <DrawerCard title={isAcceptance ? '驗收單摘要' : '報價摘要'}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">
                  {context.dto.event ? '活動報價' : context.dto.web ? '開發報價' : '項目驗收單'} · {QUOTE_STATUS_LABEL[status]}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {isAcceptance
                    ? hideAcceptanceAmounts ? '金額未顯示' : '合約總額'
                    : context.quote.invoice_no
                      ? `發票 ${context.quote.invoice_no}`
                      : context.quote.receipt_no
                        ? `收據 ${context.quote.receipt_no}`
                        : '總額'}
                </p>
              </div>
              <p className="shrink-0 text-[21px] font-bold tracking-tight text-[#0d1a2d]">
                {isAcceptance && hideAcceptanceAmounts ? '—' : fmtC(currency, total)}
              </p>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {context.dto.event ? (
                <>
                  <MetaCell label="活動時間" value={context.dto.event.event_time || '—'} />
                  <MetaCell label="預計人數" value={context.dto.event.attendees || '—'} />
                </>
              ) : context.dto.acceptance ? (
                <>
                  <MetaCell label="交付日期" value={shortDate(context.dto.acceptance.delivery_date)} />
                  <MetaCell label="保養起算日" value={shortDate(context.dto.acceptance.warranty_start_date)} />
                </>
              ) : (
                <>
                  <MetaCell
                    label="月費"
                    value={context.dto.web?.monthly ? `${fmtC(currency, context.dto.web.monthly)} / 月` : '—'}
                  />
                  <MetaCell label="交付期" value={context.dto.web?.delivery || '—'} />
                </>
              )}
              <MetaCell label="負責 PM" value={context.dto.pm || '—'} />
              <MetaCell
                label={isAcceptance ? '來源報價單' : '報價日期'}
                value={isAcceptance ? context.dto.acceptance?.source_quote_no || '—' : shortDate(context.dto.quote_date)}
              />
            </div>

            {summaryItems.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                {summaryItems.slice(0, 3).map((item, index) => (
                  <div key={`${item.label}-${index}`} className="flex items-start justify-between gap-3 text-[12px]">
                    <span className="min-w-0 flex-1 truncate text-slate-600">{item.label || '未命名項目'}</span>
                    {!hideAcceptanceAmounts && (
                      <span className="shrink-0 font-medium text-[#0d1a2d]">{fmtC(currency, item.price)}</span>
                    )}
                  </div>
                ))}
                {summaryItems.length > 3 && (
                  <p className="text-[11px] text-slate-400">另有 {summaryItems.length - 3} 個項目，請開啟完整{docLabel}查看。</p>
                )}
              </div>
            )}

            {onOpenPreview && (
              <button
                type="button"
                onClick={onOpenPreview}
                className="mt-3 w-full border-t border-slate-100 pt-3 text-left text-[11.5px] font-medium text-teal-700 transition-colors hover:text-teal-800"
              >
                {isAcceptance ? '查看完整驗收條款、簽章與公司章預覽 →' : '查看完整條款、匯款資料與公章預覽 →'}
              </button>
            )}
          </DrawerCard>
        )}

        {/* C. 關聯專案（驗收單固定屬於原 Project，不可改綁） */}
        {!isAcceptance && (
        <DrawerCard
          title="關聯專案"
          action={
            <button
              type="button"
              disabled={!!busy}
              onClick={createProject}
              className="text-[11.5px] font-medium text-teal-700 transition-colors hover:text-teal-800 disabled:opacity-40"
            >
              + 一鍵建立新專案
            </button>
          }
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              className="h-9 pl-8 text-[12px]"
              placeholder="搜尋專案名稱、編號或客戶聯絡人…"
              value={projectQuery}
              onChange={(event) => setProjectQuery(event.target.value)}
            />
          </div>

          <div className="mt-2 max-h-[220px] divide-y divide-slate-50 overflow-y-auto rounded-lg border border-slate-100">
            {drawerProjects.length === 0 && (
              <p className="px-3 py-3 text-[11.5px] text-slate-400">找不到符合的專案；可改用「一鍵建立新專案」。</p>
            )}
            {drawerProjects.map((record) => {
              const linked = context?.quote.project_id === record.id;
              const suggested = suggestedIds.has(record.id);
              const tag = projectTypeTag(record.projectTypeId);
              return (
                <button
                  key={record.id}
                  type="button"
                  className={`block w-full px-3 py-2 text-left transition-colors hover:bg-slate-50 ${linked ? 'bg-teal-50/70' : ''}`}
                  onClick={() => linkProject(record.id)}
                >
                  <div className="flex items-center gap-1.5">
                    {tag && (
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {tag}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#0d1a2d]">
                      {record.displayName}
                    </span>
                    {linked ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    ) : suggested ? (
                      <span className="shrink-0 rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                        建議關聯
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
                    {record.clientName}
                    {record.mainPmName && record.mainPmName !== '—' ? ` · ${record.mainPmName}` : ''}
                    {record.pitchingId && record.pitchingId !== record.id ? ` · ${record.pitchingId}` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="truncate text-[11px] text-slate-400">
              {linkedProject ? `已關聯：${linkedProject.displayName}` : '尚未關聯專案'}
            </p>
          </div>
        </DrawerCard>
        )}

        {/* D. 客戶留言 */}
        <DrawerCard
          title="客戶留言與備註"
          action={
            <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
              {comments.length}
            </span>
          }
        >
          {comments.length === 0 ? (
            <p className="py-1 text-[11.5px] text-slate-400">尚無客戶留言，發送後客戶可在簽署頁直接提問。</p>
          ) : (
            <div className="max-h-[240px] space-y-2 overflow-y-auto">
              {comments.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-lg px-3 py-2 ${item.author_side === 'customer' ? 'bg-slate-50' : 'bg-teal-50/60'}`}
                >
                  <p className="flex items-center justify-between gap-3 text-[10.5px] text-slate-500">
                    <span className="truncate">
                      {item.author_side === 'customer' ? '客戶' : '同事'} · {item.author_name}
                    </span>
                    <span className="shrink-0">
                      {new Date(item.created_at).toLocaleString('zh-HK', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </span>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-700">{item.body}</p>
                </div>
              ))}
            </div>
          )}

          <Textarea
            rows={2}
            className="mt-3 min-h-[64px] text-[12.5px]"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="輸入回覆內容給客戶…"
          />
          <div className="mt-2 flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!busy || !comment.trim()}
              onClick={submitComment}
            >
              {busy === 'comment' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              送出回覆
            </Button>
          </div>
        </DrawerCard>

        {/* E. 單據與作廢（次要操作） */}
        {docActionsAvailable && (
          <DrawerCard
            title={isAcceptance ? '存檔與作廢' : '單據與存檔'}
            hint={isAcceptance ? '留檔 PDF 由同一份 A4 預覽產生；驗收單不開立發票或收據。' : '發票、收據與留檔 PDF 皆由同一份 A4 預覽產生。'}
          >
            <div className="flex flex-wrap gap-2">
              {context && kind !== 'acceptance' && invoiceUnlocked(status, context.quote.invoice_trigger) && (
                <>
                  <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => void run('invoice', async () => {
                    await issue('invoice');
                  })}
                  >
                    {context.quote.invoice_no ? '重新產生發票 PDF' : '轉發票'}
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={() => void run('receipt', async () => {
                    await issue('receipt');
                  })}
                  >
                    {context.quote.receipt_no ? '重新產生收據 PDF' : '轉收據'}
                  </Button>
                </>
              )}
              {context?.dto.pdf_url && (
                <Button type="button" variant="outline" size="sm" disabled={!!busy} onClick={downloadArchivedPdf}>
                  下載留檔 PDF
                </Button>
              )}
            </div>

            {status !== 'draft' && status !== 'voided' && status !== 'superseded' && (
              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                <p className="text-[11.5px] font-medium text-slate-600">作廢此{docLabel}（需填原因）</p>
                <div className="flex items-center gap-2">
                  <Input
                    className="h-9 min-w-0 flex-1"
                    placeholder="作廢原因"
                    value={voidReason}
                    onChange={(event) => setVoidReason(event.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 shrink-0 text-rose-600 hover:text-rose-700"
                    disabled={!!busy || !voidReason.trim()}
                    onClick={voidQuote}
                  >
                    作廢
                  </Button>
                </div>
              </div>
            )}
          </DrawerCard>
        )}

        {/* 底部合規宣告：弱化，不佔主視覺權重 */}
        <footer className="space-y-1 px-1 pb-1 text-[11px] leading-relaxed text-slate-400">
          <p className="flex gap-1.5">
            <Lock className="mt-[2px] h-3 w-3 shrink-0" />
            <span>存證規範：{SIGNATURE_PDPO_NOTICE}</span>
          </p>
          <p className="flex gap-1.5">
            <Info className="mt-[2px] h-3 w-3 shrink-0" />
            <span>
              版本規則：內容發出後即鎖定；如需{isAcceptance ? '調整內容或項目' : '改價或調整項目'}，請建立新版本。
            </span>
          </p>
        </footer>

        <QuoteConfirmDialog
          open={confirmSend}
          title="報價資料尚未完整"
          description="此報價單尚未填寫活動日期與地點，確定直接發送？"
          confirmLabel="仍要發送"
          tone="default"
          onConfirm={() => {
            setConfirmSend(false);
            void run('send', sendQuote);
          }}
          onClose={() => setConfirmSend(false)}
        />
        {createProjectModal}
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 space-y-3">
      {isAcceptance && context?.quote.signed_method === 'offline_upload' && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-sky-900">
          <p className="font-medium">已透過線下上傳簽回件完成驗收</p>
          <p className="mt-0.5 text-[11.5px] text-sky-800">
            客戶線下簽回檔案已歸檔至項目文件；原線上連結已撤銷，無需補蓋公司章。
          </p>
          {context.signed_upload_doc?.file_url && (
            <a
              href={context.signed_upload_doc.file_url}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-sky-700 underline"
            >
              檢視已上傳簽回檔案（{context.signed_upload_doc.file_name}）
            </a>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <QuoteStatusBadge status={status} />
        <span className="text-slate-500">v{context?.quote.version || 1}</span>
        <span className="font-mono text-xs text-slate-500">{context?.quote.quote_no || '尚未編號'}</span>
        {locked && (
          <span className="text-xs text-amber-700">
            {status === 'superseded'
              ? '此版本已被新版本取代，內容只讀。'
              : `已發送，內容只讀。要${isAcceptance ? '調整內容' : '改價'}請建立新版本。`}
          </span>
        )}
      </div>

      {context?.quote.declined_reason && (
        <p className="text-xs text-rose-700 whitespace-pre-wrap">原因：{context.quote.declined_reason}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {status === 'draft' && (
          <>
            <Input
              className="h-9 max-w-xs"
              placeholder="客戶電郵（補章完成時通知）"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Button type="button" disabled={!!busy} onClick={requestSend}>
              {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : '發送連結'}
            </Button>
          </>
        )}
        {shareUrl && (
          <Button type="button" variant="outline" onClick={copyShare}>
            <Copy className="w-4 h-4 mr-1" />複製連結
          </Button>
        )}
        {context?.share && (
          <>
            <Button type="button" variant="outline" disabled={!!busy} onClick={extendShare}>
              延期 14 天
            </Button>
            <Button type="button" variant="outline" disabled={!!busy} onClick={revokeShare}>
              撤銷連結
            </Button>
          </>
        )}
        {canCreateQuoteVersion(status) && (
          <Button type="button" variant="outline" disabled={!!busy} onClick={createVersion}>
            建立新版本
          </Button>
        )}
        {status === 'customer_signed' && (
          <Button type="button" disabled={!!busy} onClick={counterSign}>
            {busy === 'stamp' ? <Loader2 className="w-4 h-4 animate-spin" /> : '補蓋公司章並回傳'}
          </Button>
        )}
        {context && kind !== 'acceptance' && invoiceUnlocked(status, context.quote.invoice_trigger) && (
          <>
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => void run('invoice', async () => {
              await issue('invoice');
            })}
            >
              {context.quote.invoice_no ? '重新產生發票 PDF' : '轉發票'}
            </Button>
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => void run('receipt', async () => {
              await issue('receipt');
            })}
            >
              {context.quote.receipt_no ? '重新產生收據 PDF' : '轉收據'}
            </Button>
          </>
        )}
      </div>

      {context?.dto.pdf_url && (
        <Button type="button" variant="outline" disabled={!!busy} onClick={downloadArchivedPdf}>
          下載留檔 PDF
        </Button>
      )}

      <div className={legacyImmediateLink ? 'grid gap-3 md:grid-cols-2' : 'grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(240px,0.65fr)]'}>
        {!isAcceptance && (
          legacyImmediateLink ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">關聯專案</p>
              <Input
                className="h-9"
                placeholder="搜尋專案名稱或客戶"
                value={projectQuery}
                onChange={(event) => setProjectQuery(event.target.value)}
              />
              <div className="max-h-36 overflow-auto rounded-lg border border-slate-100">
                {matchingProjects.slice(0, 8).map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${context?.quote.project_id === record.id ? 'bg-teal-50' : ''}`}
                    onClick={() => linkProject(record.id)}
                  >
                    {record.displayName} · {record.clientName}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="h-8" disabled={!!busy} onClick={createProject}>
                  一鍵建立新專案
                </Button>
              </div>
            </div>
          ) : (
          <div className="min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold text-slate-600">關聯專案</p>
                {projectSelectionDirty && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    未儲存
                  </span>
                )}
              </div>
              <button
                type="button"
                className="text-xs font-semibold text-teal-700 transition-colors hover:text-teal-800 disabled:opacity-50"
                disabled={!!busy}
                onClick={createProject}
              >
                + 建立新專案
              </button>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-[240px] flex-1">
                <Popover
                  open={projectPickerOpen}
                  onOpenChange={(open) => {
                    setProjectPickerOpen(open);
                    if (!open) setProjectQuery('');
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={projectPickerOpen}
                      className={`flex min-h-[66px] w-full items-center gap-3 rounded-xl border bg-white px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/30 ${
                        projectPickerOpen
                          ? 'border-teal-500 shadow-[0_0_0_3px_rgba(15,138,126,0.16)]'
                          : 'border-slate-300 hover:border-teal-500 hover:bg-[#f7fbfa]'
                      }`}
                    >
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${
                          draftProject ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <Building2 size={18} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        {draftProject ? (
                          <>
                            <span className="line-clamp-2 block text-[13.5px] font-semibold leading-snug text-[#0d1a2d]">
                              {draftProject.displayName}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-500">
                              {[
                                draftProject.clientName,
                                draftProject.mainPmName && draftProject.mainPmName !== '—'
                                  ? draftProject.mainPmName
                                  : '',
                                draftProject.pitchingId && draftProject.pitchingId !== draftProject.id
                                  ? draftProject.pitchingId
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </>
                        ) : (
                          <span className="block text-[13.5px] font-medium text-slate-400">選擇關聯專案</span>
                        )}
                      </span>
                      <ChevronDown
                        size={16}
                        aria-hidden="true"
                        className={`shrink-0 text-slate-400 transition-transform ${
                          projectPickerOpen ? 'rotate-180 text-teal-700' : ''
                        }`}
                      />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="z-[120] w-[var(--radix-popover-trigger-width)] min-w-[300px] rounded-2xl border-slate-200 p-2 shadow-xl"
                  >
                    <div className="relative">
                      <Search
                        size={14}
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <Input
                        autoFocus
                        className="h-9 rounded-lg bg-white pl-8 text-[12.5px]"
                        placeholder="搜尋專案名稱、編號或客戶"
                        aria-label="搜尋專案"
                        value={projectQuery}
                        onChange={(event) => setProjectQuery(event.target.value)}
                      />
                    </div>
                    <div className="mt-1.5 max-h-[292px] overflow-y-auto" role="listbox" aria-label="關聯專案選項">
                      {panelProjectOptions.length === 0 ? (
                        <p className="px-2.5 py-6 text-center text-xs text-slate-400">找不到符合的專案</p>
                      ) : (
                        panelProjectOptions.map((record) => {
                          const isDraft = record.id === draftProjectId;
                          const isSaved = record.id === savedProjectId;
                          const tag = projectTypeTag(record.projectTypeId);
                          const meta = [
                            record.clientName,
                            record.mainPmName && record.mainPmName !== '—' ? record.mainPmName : '',
                            record.pitchingId && record.pitchingId !== record.id ? record.pitchingId : '',
                          ]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <button
                              key={record.id}
                              type="button"
                              role="option"
                              aria-selected={isDraft}
                              className={`flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors ${
                                isDraft ? 'bg-teal-50' : 'hover:bg-slate-50'
                              }`}
                              onClick={() => {
                                setDraftProjectId(record.id);
                                setProjectPickerOpen(false);
                                setProjectQuery('');
                              }}
                            >
                              {tag ? (
                                <span className="mt-px min-w-[34px] rounded-md bg-slate-100 px-1.5 py-0.5 text-center text-[10px] font-bold leading-[1.55] text-slate-500">
                                  {tag}
                                </span>
                              ) : null}
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-semibold leading-snug text-[#0d1a2d]">
                                  {record.displayName}
                                </span>
                                <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-slate-500">
                                  {meta}
                                </span>
                              </span>
                              {isDraft ? (
                                isSaved ? (
                                  <span className="mt-px inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10.5px] font-bold leading-[1.6] text-teal-700">
                                    <Check size={11} aria-hidden="true" />
                                    已關聯
                                  </span>
                                ) : (
                                  <span className="mt-px shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold leading-[1.45] text-amber-700">
                                    待儲存
                                  </span>
                                )
                              ) : isSaved ? (
                                <span className="mt-px shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[10.5px] font-bold leading-[1.6] text-teal-700">
                                  目前關聯
                                </span>
                              ) : null}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2 pt-[15px]">
                {projectSelectionDirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-9 px-3 text-slate-600"
                    disabled={!!busy}
                    onClick={() => {
                      setDraftProjectId(savedProjectId);
                      setProjectPickerOpen(false);
                      setProjectQuery('');
                    }}
                  >
                    取消
                  </Button>
                )}
                <Button
                  type="button"
                  className="h-9 px-4"
                  disabled={!!busy || !projectSelectionDirty || !draftProjectId}
                  onClick={saveLinkedProject}
                >
                  {busy === 'link' ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}
                  儲存關聯
                </Button>
              </div>
            </div>
          </div>
          )
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500">留言</p>
          <div className="max-h-36 space-y-2 overflow-auto">
            {(context?.dto.comments || []).length === 0 && <p className="text-xs text-slate-400">還沒有留言。</p>}
            {context?.dto.comments.map((item) => (
              <div key={item.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <p className="text-[11px] text-slate-500">{item.author_side === 'customer' ? '客戶' : '同事'} · {item.author_name}</p>
                <p className="whitespace-pre-wrap">{item.body}</p>
              </div>
            ))}
          </div>
          <Textarea rows={2} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="回覆客戶" />
          <Button type="button" variant="outline" className="h-8" disabled={!!busy || !comment.trim()} onClick={submitComment}>
            送出回覆
          </Button>
        </div>
      </div>

      {status !== 'draft' && status !== 'voided' && status !== 'superseded' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <Input className="h-9 max-w-sm" placeholder="作廢原因" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} />
          <Button type="button" variant="outline" disabled={!!busy || !voidReason.trim()} onClick={voidQuote}>
            作廢
          </Button>
        </div>
      )}
      <p className="text-[11px] text-slate-400">{SIGNATURE_PDPO_NOTICE} 狀態：{QUOTE_STATUS_LABEL[status]}</p>

      <QuoteConfirmDialog
        open={confirmSend}
        title="報價資料尚未完整"
        description="此報價單尚未填寫活動日期與地點，確定直接發送？"
        confirmLabel="仍要發送"
        tone="default"
        onConfirm={() => {
          setConfirmSend(false);
          void run('send', sendQuote);
        }}
        onClose={() => setConfirmSend(false)}
      />
      {createProjectModal}
    </section>
  );

  async function issue(
    docKind: 'invoice' | 'receipt',
    options?: { companyStamped?: boolean; auto?: boolean },
  ) {
    const result = await quotePublic<{ invoice_no?: string; receipt_no?: string }>({
      action: docKind === 'invoice' ? 'staff_convert_invoice' : 'staff_convert_receipt',
      kind,
      quote_id: quoteId,
    });
    const number = docKind === 'invoice' ? result.invoice_no : result.receipt_no;
    if (!number) throw new Error('未能取得文件編號');
    const companyStamped =
      options?.companyStamped
      ?? (status === 'completed' || context?.dto.signatures.some((item) => item.side === 'company') === true);
    const customer = context?.dto.signatures.find((item) => item.side === 'customer');
    onOverlay({
      docType: docKind,
      documentNo: number,
      companyStamped,
      customerImageUrl: customer?.image_url,
      customerName: customer?.signer_name,
      customerTitle: customer?.signer_title,
      signedAt: customer?.signed_at,
    });
    onStatus(docKind === 'invoice' ? { invoiceNo: number } : { receiptNo: number });

    // 等文件類型（quotation → invoice/receipt）與文件編號真正渲染到 A4 預覽後才截圖。
    await waitForPaint();

    // 取號後立即用同一份 A4 預覽生成文件 PDF，上傳留檔，公開頁才能下載發票／收據。
    try {
      const blob = await capturePdf();
      const ticket = await quotePublic<{ path: string; token: string }>({
        action: 'staff_document_upload_url',
        kind,
        quote_id: quoteId,
        doc_type: docKind,
      });
      await uploadQuoteFile(ticket.path, ticket.token, blob, 'application/pdf');
      await quotePublic({
        action: 'staff_commit_document_pdf',
        kind,
        quote_id: quoteId,
        doc_type: docKind,
        path: ticket.path,
      });
      toast.success(
        options?.auto
          ? `已補章並自動開立${docKind === 'invoice' ? '發票' : '收據'} ${number}`
          : `已取號 ${number}，PDF 已產生`,
      );
    } catch (error) {
      toast.error(
        `已取號 ${number}，但 PDF 產生失敗：${error instanceof Error ? error.message : '未知錯誤'}；可按「重新產生」再試`,
      );
    }
    await refreshAfterMutation();
  }
}
