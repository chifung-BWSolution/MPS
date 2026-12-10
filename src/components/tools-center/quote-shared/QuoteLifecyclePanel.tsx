import { useEffect, useState } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { eventQuotePdfBlob } from '@/lib/eventQuotePdf';
import { getSiteOrigin } from '@/lib/siteUrl';
import {
  QUOTE_STATUS_LABEL,
  SIGNATURE_PDPO_NOTICE,
  canCreateQuoteVersion,
  invoiceUnlocked,
  isPayloadLocked,
  normalizeQuoteStatus,
  projectTypeSlugForQuote,
  type QuoteKind,
} from '@/lib/quoteEsign';
import { quotePublic, saveBlob, uploadQuoteFile, type PublicQuoteDto } from '@/lib/quoteEsignApi';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import { webQuotePdfBlob } from '@/lib/webQuotePdf';
import { QuoteStatusBadge } from './QuoteStatusBadge';
import { waitForPaint, waitForPreviewImages } from './waitForPreview';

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
  };
  share: { token: string; expires_at: string; customer_email: string | null; view_count: number } | null;
  dto: PublicQuoteDto;
};

export function QuoteLifecyclePanel({
  kind,
  quoteId,
  webType,
  customerName,
  title,
  previewRef,
  onStatus,
  onReplaced,
  onOverlay,
  onContext,
  prepare,
}: {
  kind: QuoteKind;
  quoteId?: string;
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
  prepare?: () => Promise<void>;
}) {
  const { systemUser } = useAuth();
  const projects = useQuotationClientProjects();
  const [context, setContext] = useState<StaffContext | null>(null);
  const [email, setEmail] = useState('');
  const [comment, setComment] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [busy, setBusy] = useState('');
  const canVoid = systemUser?.role === 'management' || systemUser?.role === 'system_dev';
  const canStamp = systemUser?.role !== 'accountant';

  const load = async () => {
    if (!quoteId) return;
    const next = await quotePublic<StaffContext>({ action: 'staff_context', kind, quote_id: quoteId });
    setContext(next);
    onContext?.(next);
    setEmail(next.share?.customer_email || '');
    const customer = next.dto.signatures.find((item) => item.side === 'customer');
    onOverlay({
      customerImageUrl: customer?.image_url,
      customerName: customer?.signer_name,
      customerTitle: customer?.signer_title,
      signedAt: customer?.signed_at,
      companyStamped: next.dto.status === 'completed' || next.dto.signatures.some((item) => item.side === 'company'),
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
    }
  };

  useEffect(() => {
    if (!quoteId) return;
    void load().catch((error) => {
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
        請先儲存報價單，才可以產生客戶連結。
      </section>
    );
  }

  const status = normalizeQuoteStatus(context?.quote.status);
  const locked = isPayloadLocked(status);
  const shareUrl = context?.share ? `${getSiteOrigin()}/quote/view/${context.share.token}` : '';
  const matches = projects.records.filter((record) => {
    const keyword = projectQuery.trim().toLowerCase();
    if (!keyword) return true;
    return `${record.displayName} ${record.clientName} ${record.pitchingId}`.toLowerCase().includes(keyword);
  }).slice(0, 8);

  const capturePdf = async () => {
    const root = previewRef.current;
    if (!root) throw new Error('預覽尚未準備好');
    await waitForPreviewImages(root);
    return kind === 'event' ? eventQuotePdfBlob(root) : webQuotePdfBlob(root);
  };

  return (
    <section className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <QuoteStatusBadge status={status} />
        <span className="text-slate-500">v{context?.quote.version || 1}</span>
        <span className="font-mono text-xs text-slate-500">{context?.quote.quote_no || '尚未編號'}</span>
        {locked && (
          <span className="text-xs text-amber-700">
            {status === 'superseded' ? '此版本已被新版本取代，內容只讀。' : '已發送，內容只讀。要改價請建立新版本。'}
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
            <Button
              type="button"
              disabled={!!busy}
              onClick={() => void run('send', async () => {
                if (prepare) await prepare();
                const sent = await quotePublic<{ token: string }>({
                  action: 'staff_send',
                  kind,
                  quote_id: quoteId,
                  customer_email: email,
                });
                await navigator.clipboard.writeText(`${getSiteOrigin()}/quote/view/${sent.token}`);
                toast.success('已發送，連結已複製');
                await load();
              })}
            >
              {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : '發送連結'}
            </Button>
          </>
        )}
        {shareUrl && (
          <Button
            type="button"
            variant="outline"
            onClick={() => void navigator.clipboard.writeText(shareUrl).then(() => toast.success('已複製連結'))}
          >
            <Copy className="w-4 h-4 mr-1" />複製連結
          </Button>
        )}
        {context?.share && (
          <>
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => void run('extend', async () => {
              await quotePublic({ action: 'staff_extend', kind, quote_id: quoteId, days: 14 });
              toast.success('已延期 14 天');
              await load();
            })}
            >
              延期 14 天
            </Button>
            <Button type="button" variant="outline" disabled={!!busy} onClick={() => void run('revoke', async () => {
              await quotePublic({ action: 'staff_revoke', kind, quote_id: quoteId });
              toast.success('連結已撤銷');
              await load();
            })}
            >
              撤銷連結
            </Button>
          </>
        )}
        {canCreateQuoteVersion(status) && (
          <Button type="button" variant="outline" disabled={!!busy} onClick={() => void run('version', async () => {
            const created = await quotePublic<{ id: string }>({ action: 'staff_new_version', kind, quote_id: quoteId });
            toast.success('已建立新版本');
            await onReplaced(created.id);
          })}
          >
            建立新版本
          </Button>
        )}
        {status === 'customer_signed' && canStamp && (
          <Button type="button" disabled={!!busy} onClick={() => void run('stamp', async () => {
            const fresh = await quotePublic<StaffContext>({ action: 'staff_context', kind, quote_id: quoteId });
            const customer = fresh.dto.signatures.find((item) => item.side === 'customer');
            setContext(fresh);
            onOverlay({
              customerImageUrl: customer?.image_url,
              customerName: customer?.signer_name,
              customerTitle: customer?.signer_title,
              signedAt: customer?.signed_at,
              companyStamped: true,
            });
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
            if (fresh.quote.invoice_trigger === 'on_completed' && !fresh.quote.invoice_no) {
              try {
                await issue('invoice', { companyStamped: true, auto: true });
              } catch (error) {
                toast.error(
                  `已補章，但自動發票失敗：${error instanceof Error ? error.message : '未知錯誤'}；可在詳情按「轉發票」重試`,
                );
                await load();
              }
            } else {
              await load();
            }
          })}
          >
            {busy === 'stamp' ? <Loader2 className="w-4 h-4 animate-spin" /> : '補蓋公司章並回傳'}
          </Button>
        )}
        {context && invoiceUnlocked(status, context.quote.invoice_trigger) && (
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
        <Button
          type="button"
          variant="outline"
          onClick={() => void run('pdf', async () => {
            const ticket = await quotePublic<{ url: string; file_name: string }>({
              action: 'staff_signed_pdf',
              kind,
              quote_id: quoteId,
            });
            const response = await fetch(ticket.url);
            if (!response.ok) throw new Error('留檔 PDF 下載失敗');
            saveBlob(await response.blob(), ticket.file_name);
          })}
        >
          下載留檔 PDF
        </Button>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500">關聯專案</p>
          <Input
            className="h-9"
            placeholder="搜尋專案名稱或客戶"
            value={projectQuery}
            onChange={(event) => setProjectQuery(event.target.value)}
          />
          <div className="max-h-36 overflow-auto rounded-lg border border-slate-100">
            {matches.map((record) => (
              <button
                key={record.id}
                type="button"
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${context?.quote.project_id === record.id ? 'bg-teal-50' : ''}`}
                onClick={() => void run('link', async () => {
                  await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: record.id });
                  toast.success('已關聯專案');
                  await load();
                })}
              >
                {record.displayName} · {record.clientName}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-8" disabled={!!busy} onClick={() => void run('create-project', async () => {
              const created = await projects.addRecord({
                clientName: customerName || '未命名客戶',
                displayName: title || customerName || '報價專案',
                inquiryDate: new Date().toISOString().slice(0, 10),
                status: 'initial',
                projectTypeId: projectTypeSlugForQuote(kind, webType),
                assignedPm: systemUser?.staff_id || '',
                assignedPmName: systemUser?.display_name || '',
                mainPmId: systemUser?.staff_id,
              });
              if (created.error || !created.data) throw new Error(created.error?.message || '未能建立專案');
              await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: created.data.id });
              toast.success('已建立並關聯專案');
              await load();
            })}
            >
              一鍵建立新專案
            </Button>
            {context?.quote.project_id && (
              <Button type="button" variant="ghost" className="h-8" onClick={() => void run('unlink', async () => {
                await quotePublic({ action: 'staff_link_project', kind, quote_id: quoteId, project_id: '' });
                toast.success('已解除關聯');
                await load();
              })}
              >
                解除關聯
              </Button>
            )}
          </div>
        </div>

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
          <Button type="button" variant="outline" className="h-8" disabled={!!busy || !comment.trim()} onClick={() => void run('comment', async () => {
            await quotePublic({ action: 'staff_comment', kind, quote_id: quoteId, body: comment });
            setComment('');
            await load();
          })}
          >
            送出回覆
          </Button>
        </div>
      </div>

      {canVoid && status !== 'draft' && status !== 'voided' && status !== 'superseded' && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <Input className="h-9 max-w-sm" placeholder="作廢原因" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} />
          <Button type="button" variant="outline" disabled={!!busy || !voidReason.trim()} onClick={() => void run('void', async () => {
            await quotePublic({
              action: 'staff_void',
              kind,
              quote_id: quoteId,
              reason: voidReason,
              origin: getSiteOrigin(),
            });
            toast.success('已作廢');
            await load();
          })}
          >
            作廢
          </Button>
        </div>
      )}
      <p className="text-[11px] text-slate-400">{SIGNATURE_PDPO_NOTICE} 狀態：{QUOTE_STATUS_LABEL[status]}</p>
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
    await load();
  }
}
