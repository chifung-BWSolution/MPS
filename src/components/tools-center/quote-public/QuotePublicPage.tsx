import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ModalFooterProvider, splitModalChrome } from '@/components/ui/modal-layout';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EventQuotePreview } from '@/components/tools-center/quote-event/EventQuotePreview';
import { WebQuotePreview } from '@/components/tools-center/quote-web/WebQuotePreview';
import { AcceptancePreview } from '@/components/tools-center/quote-acceptance/AcceptancePreview';
import { QuoteSignaturePad, fileToStampBlob } from '@/components/tools-center/quote-shared/QuoteSignaturePad';
import { eventQuotePdfBlob } from '@/lib/eventQuotePdf';
import { getSiteOrigin } from '@/lib/siteUrl';
import {
  DECLINE_REASONS,
  LINK_REVOKED_TEXT,
  SIGNATURE_PDPO_NOTICE,
  normalizeQuoteStatus,
  type PublicQuoteDto,
} from '@/lib/quoteEsign';
import { quotePublic, saveBlob, uploadQuoteFile } from '@/lib/quoteEsignApi';
import {
  acceptanceFromPublic,
  eventQuoteFromPublic,
  galleryFromPublic,
  overlayFromDto,
  webQuoteFromPublic,
  type QuotePreviewOverlay,
} from '@/lib/quotePublicView';
import { webQuotePdfBlob } from '@/lib/webQuotePdf';
import { ContentApiError } from '@/lib/contentApi';
import { waitForPaint, waitForPreviewImages } from '@/components/tools-center/quote-shared/waitForPreview';

const INVALID: Record<string, string> = {
  link_invalid: LINK_REVOKED_TEXT,
  link_revoked: LINK_REVOKED_TEXT,
  link_expired: '文件已過期，請聯繫專員更新',
  link_void: '此文件已作廢，請聯繫專員',
};

export function QuotePublicPage({ signMode = false }: { signMode?: boolean }) {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const autoSignOpened = useRef(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const [dto, setDto] = useState<PublicQuoteDto | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'' | 'accept' | 'decline' | 'comment'>('');
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0]);
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const [author, setAuthor] = useState('');
  const [itemRef, setItemRef] = useState('');
  const [requestRevision, setRequestRevision] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<'draw' | 'upload'>('draw');
  const [signature, setSignature] = useState<Blob | null>(null);
  const [removeWhite, setRemoveWhite] = useState(true);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const [docType, setDocType] = useState<'quotation' | 'invoice' | 'receipt'>('quotation');
  const [acceptedIndices, setAcceptedIndices] = useState<number[]>([]);

  const load = async (countView: boolean) => {
    const next = await quotePublic<PublicQuoteDto>({
      action: 'get',
      token,
      count_view: countView,
      origin: getSiteOrigin(),
    });
    setDto(next);
    setOverlay(overlayFromDto(next));
    setDocType(next.doc_type);
    setError('');
  };

  useEffect(() => {
    let timer = 0;
    void load(true).catch((err) => setError(messageOf(err))).finally(() => setLoading(false));
    timer = window.setInterval(() => {
      void load(false).catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
    // token is the only refresh key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const status = normalizeQuoteStatus(dto?.status);
  const isAcceptance = dto?.kind === 'acceptance';
  const docLabel = isAcceptance ? '驗收單' : '報價單';
  const gallery = dto ? galleryFromPublic(dto) : { images: [], categories: [] };
  const acceptanceDto = dto?.kind === 'acceptance' ? dto.acceptance : null;
  const acceptanceCheckboxMode =
    status === 'sent' ? 'interactive' : status === 'customer_signed' || status === 'completed' ? 'checked' : 'blank';
  const toggleAcceptanceItem = (index: number) => {
    if (status !== 'sent') return;
    setError('');
    setAcceptedIndices((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index].sort((a, b) => a - b),
    );
  };

  // 專屬簽名頁：接受按鈕會導航到 /quote/sign/:token，載入後自動打開簽名對話框。
  // 已簽署／已完結／非 sent 狀態直接回首頁，不重開簽名。
  useEffect(() => {
    if (!signMode || loading || busy || !dto) return;
    if (status !== 'sent') {
      // 直接開啟簽名頁但這張已簽／已完結：回首頁；剛完成簽署則交由 sign() 在 PDF 留檔後導航。
      if (!autoSignOpened.current) navigate(`/quote/view/${token}`, { replace: true });
      return;
    }
    if (!autoSignOpened.current) {
      autoSignOpened.current = true;
      setMode('accept');
    }
  }, [signMode, loading, busy, dto, status, navigate, token]);

  const downloadFile = async (url: string, filename: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('文件下載失敗');
    saveBlob(await response.blob(), filename);
  };

  const download = async () => {
    if (dto && (status === 'customer_signed' || status === 'completed' || status === 'superseded') && docType === 'quotation') {
      const fresh = await quotePublic<PublicQuoteDto>({
        action: 'get',
        token,
        count_view: false,
        origin: getSiteOrigin(),
      });
      setDto(fresh);
      if (fresh.pdf_url) {
        const response = await fetch(fresh.pdf_url);
        if (!response.ok) throw new Error('留檔 PDF 下載失敗');
        saveBlob(await response.blob(), `${fresh.quote_no || 'quote'}.pdf`);
        return;
      }
      if (status !== 'superseded') throw new Error('留檔 PDF 尚未準備好');
    }
    const root = previewRef.current;
    if (!root || !dto) throw new Error('預覽尚未準備好');
    const blob = dto.kind === 'event' ? await eventQuotePdfBlob(root) : await webQuotePdfBlob(root);
    saveBlob(blob, `${dto.quote_no || 'quote'}.pdf`);
  };

  const sign = async () => {
    if (isAcceptance) {
      const total = acceptanceDto?.items.length || 0;
      if (total === 0 || acceptedIndices.length !== total) {
        throw new Error('請先逐項確認全部交付項目，如有未完成項請按「留言」回饋');
      }
    }
    if (!signature) throw new Error('請先簽名或上傳印章');
    if (!signerName.trim() || !signerTitle.trim() || !agreed) throw new Error('請填寫姓名、職位並同意條款');
    const ticket = await quotePublic<{ path: string; token: string }>({
      action: 'request_upload_url',
      token,
      kind: method === 'draw' ? 'signature' : 'stamp',
      mime: 'image/png',
      size: signature.size,
    });
    await uploadQuoteFile(ticket.path, ticket.token, signature, 'image/png');
    const signed = await quotePublic<PublicQuoteDto>({
      action: 'sign',
      token,
      signer_name: signerName,
      signer_title: signerTitle,
      method,
      image_path: ticket.path,
      agreed: true,
      origin: getSiteOrigin(),
      ...(isAcceptance ? { accepted_indices: acceptedIndices } : {}),
    });
    setDto(signed);
    setOverlay(overlayFromDto(signed));
    setMode('');
    await waitForPaint();
    const root = previewRef.current;
    if (root) {
      await waitForPreviewImages(root);
      const blob = signed.kind === 'event' ? await eventQuotePdfBlob(root) : await webQuotePdfBlob(root);
      const pdfTicket = await quotePublic<{ path: string; token: string }>({
        action: 'request_upload_url',
        token,
        kind: 'pdf',
        mime: 'application/pdf',
        size: blob.size,
      });
      await uploadQuoteFile(pdfTicket.path, pdfTicket.token, blob, 'application/pdf');
      await quotePublic({ action: 'commit_customer_pdf', token, path: pdfTicket.path });
      await load(false);
      if (signMode) navigate(`/quote/view/${token}`, { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f8fc] text-[#0d1a2d]">
      <div className="sticky top-0 z-30 border-b border-[rgba(13,26,45,0.08)] bg-[#f5f8fc]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
          <Button type="button" disabled={busy || status !== 'sent'} onClick={() => {
            if (signMode) setMode('accept');
            else navigate(`/quote/sign/${token}`);
          }}>
            {isAcceptance ? '確認驗收' : 'Accept'}
          </Button>
          <Button type="button" variant="outline" disabled={busy || (status !== 'sent' && status !== 'revision')} onClick={() => setMode('decline')}>
            {isAcceptance ? '退回驗收' : 'Decline'}
          </Button>
          <Button type="button" variant="outline" disabled={busy || !dto} onClick={() => setMode('comment')}>
            {isAcceptance ? '留言' : 'Comment'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !dto}
            onClick={() => void download().catch((err) => setError(messageOf(err)))}
          >
            {isAcceptance ? '下載驗收單 PDF' : 'Download as PDF'}
          </Button>
          {dto?.invoice_pdf_url && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void downloadFile(
                  dto.invoice_pdf_url as string,
                  `${dto.invoice_no || 'invoice'}.pdf`,
                ).catch((err) => setError(messageOf(err)))
              }
            >
              下載發票
            </Button>
          )}
          {dto?.receipt_pdf_url && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void downloadFile(
                  dto.receipt_pdf_url as string,
                  `${dto.receipt_no || 'receipt'}.pdf`,
                ).catch((err) => setError(messageOf(err)))
              }
            >
              下載收據
            </Button>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-6">
        {loading && <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}
        {!loading && error && !dto && (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center text-sm">{error}</div>
        )}
        {dto && (
          <>
            <p className="mb-3 text-xs text-slate-500 md:hidden">可左右滑動查看完整{docLabel}。</p>
            <div className="overflow-x-auto">
              <div className="quote-preview-clean mx-auto w-fit">
                {dto.kind === 'acceptance' ? (
                  <AcceptancePreview
                    ref={previewRef}
                    form={acceptanceFromPublic(dto)}
                    overlay={{ ...overlay, docType }}
                    checkboxMode={acceptanceCheckboxMode}
                    checkedIndices={acceptedIndices}
                    onToggleItem={status === 'sent' ? toggleAcceptanceItem : undefined}
                  />
                ) : dto.kind === 'event' ? (
                  <EventQuotePreview
                    ref={previewRef}
                    q={eventQuoteFromPublic({ ...dto, doc_type: docType })}
                    images={gallery.images}
                    categories={gallery.categories}
                    docType={docType}
                    overlay={{ ...overlay, docType }}
                  />
                ) : (
                  <WebQuotePreview
                    ref={previewRef}
                    form={{ ...webQuoteFromPublic({ ...dto, doc_type: docType }).form, doc_type: docType, stamp: overlay.companyStamped || false }}
                    items={webQuoteFromPublic(dto).items}
                    appendixImages={gallery.images}
                    categories={gallery.categories}
                    overlay={{ ...overlay, docType }}
                  />
                )}
              </div>
            </div>
            {isAcceptance && status === 'customer_signed' && (
              <div className="mx-auto mt-4 max-w-3xl rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-center text-[12.5px] text-teal-900">
                已收到您逐項確認全部交付項目並完成簽署；我們將補蓋公司章後回傳正式驗收單。
              </div>
            )}
            {isAcceptance && status === 'completed' && (
              <div className="mx-auto mt-4 max-w-3xl rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-[12.5px] text-emerald-900">
                驗收單已完成簽署並存檔，感謝您的確認。
              </div>
            )}
            <footer className="mt-6 space-y-1 text-center text-[12px] text-slate-500">
              <p>版本 v{dto.version} · 編號 {dto.quote_no || '—'}</p>
              {dto.invoice_no && <p>發票號：{dto.invoice_no}</p>}
              {dto.receipt_no && <p>收據號：{dto.receipt_no}</p>}
              {dto.invoice_no && !dto.invoice_pdf_url && <p>發票 PDF 準備中，請稍後重新整理。</p>}
              {dto.receipt_no && !dto.receipt_pdf_url && <p>收據 PDF 準備中，請稍後重新整理。</p>}
              {status === 'superseded' && <p>此版本已被新版本取代，下載的是當時留檔。</p>}
              <p>連結有效期至 {dto.expires_at ? new Date(dto.expires_at).toLocaleString('zh-HK') : '—'}</p>
              <p>{SIGNATURE_PDPO_NOTICE}</p>
            </footer>
          </>
        )}
        {error && dto && <p className="mt-3 text-sm text-rose-700">{error}</p>}
      </div>

      {mode === 'decline' && (
        <Dialog title={isAcceptance ? '退回驗收單' : '拒絕報價'} onClose={() => setMode('')}>
          <div className="space-y-2">
            {DECLINE_REASONS.map((item) => (
              <label key={item} className="flex items-center gap-2 text-sm">
                <input type="radio" checked={reason === item} onChange={() => setReason(item)} />
                {item}
              </label>
            ))}
            <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="補充說明" />
          </div>
          <Button type="button" disabled={busy} onClick={() => void submit(async () => {
            const next = await quotePublic<PublicQuoteDto>({
              action: 'decline',
              token,
              reason,
              note,
              origin: getSiteOrigin(),
            });
            setDto(next);
            setMode('');
          })}
          >
            送出
          </Button>
        </Dialog>
      )}

      {mode === 'comment' && (
        <Dialog title="留言" onClose={() => setMode('')}>
          <div className="max-h-52 space-y-2 overflow-auto">
            {dto?.comments.map((item) => (
              <div key={item.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <p className="text-[11px] text-slate-500">{item.author_name}</p>
                <p>{item.body}</p>
              </div>
            ))}
          </div>
          <Input className="h-9" placeholder="你的姓名" value={author} onChange={(event) => setAuthor(event.target.value)} />
          <Input className="h-9" placeholder="針對項目編號（可留空）" value={itemRef} onChange={(event) => setItemRef(event.target.value)} />
          <Textarea rows={3} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="留言內容" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={requestRevision} onChange={(event) => setRequestRevision(event.target.checked)} />
            這是修改請求
          </label>
          <Button type="button" disabled={busy} onClick={() => void submit(async () => {
            const next = await quotePublic<PublicQuoteDto>({
              action: 'comment',
              token,
              body: comment,
              author_name: author,
              item_ref: itemRef,
              request_revision: requestRevision,
              origin: getSiteOrigin(),
            });
            setDto(next);
            setComment('');
          })}
          >
            送出留言
          </Button>
        </Dialog>
      )}

      {mode === 'accept' && (
        <Dialog title={isAcceptance ? '簽署驗收單' : '簽署報價'} onClose={() => setMode('')}>
          {isAcceptance && acceptanceDto && (
            <p
              className={`rounded-lg border px-3 py-2 text-[12px] ${
                acceptedIndices.length === acceptanceDto.items.length
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              已逐項勾選確認 {acceptedIndices.length} / {acceptanceDto.items.length} 項交付項目。
              {acceptedIndices.length === acceptanceDto.items.length
                ? '全部確認完成，可以簽署。'
                : '請先在頁面上方逐項勾選全部交付項目；如有未完成項，請按「留言」回饋。'}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" variant={method === 'draw' ? 'default' : 'outline'} onClick={() => setMethod('draw')}>手寫簽名</Button>
            <Button type="button" variant={method === 'upload' ? 'default' : 'outline'} onClick={() => setMethod('upload')}>上傳印章</Button>
          </div>
          {method === 'draw' ? (
            <QuoteSignaturePad onBlob={setSignature} />
          ) : (
            <div className="space-y-2 text-sm">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024) {
                    setError('簽名圖片超過 5MB');
                    return;
                  }
                  void fileToStampBlob(file, removeWhite, scale).then(setSignature);
                }}
              />
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={removeWhite} onChange={(event) => setRemoveWhite(event.target.checked)} />
                白底轉透明
              </label>
              <label className="block">
                縮放 {Math.round(scale * 100)}%
                <input type="range" min="0.4" max="1" step="0.05" value={scale} onChange={(event) => setScale(Number(event.target.value))} />
              </label>
            </div>
          )}
          <Input className="h-9" placeholder="簽署人姓名" value={signerName} onChange={(event) => setSignerName(event.target.value)} />
          <Input className="h-9" placeholder="職位" value={signerTitle} onChange={(event) => setSignerTitle(event.target.value)} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            {isAcceptance ? '本人確認本驗收單所列項目已交付驗收，並獲授權代表客戶簽署' : '本人同意本報價單條款並獲授權代表客戶簽署'}
          </label>
          <p className="text-[11px] text-slate-500">{SIGNATURE_PDPO_NOTICE}</p>
          {error && <p className="text-[12px] text-rose-600">{error}</p>}
          <Button type="button" disabled={busy || !agreed} onClick={() => void submit(sign)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : '確認簽署'}
          </Button>
        </Dialog>
      )}
    </div>
  );

  async function submit(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
      setError('');
    } catch (err) {
      setError(messageOf(err));
    }
    setBusy(false);
  }
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const split = splitModalChrome(children);
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center">
      <ModalFooterProvider host={footerHost}>
        <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white sm:rounded-2xl">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <button type="button" className="text-sm text-slate-500" onClick={onClose}>關閉</button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">{split.body}</div>
          <div ref={setFooterHost} className="shrink-0 border-t border-slate-100 px-4 py-3 empty:hidden">
            {split.footer}
          </div>
        </div>
      </ModalFooterProvider>
    </div>
  );
}

function messageOf(error: unknown): string {
  if (error instanceof ContentApiError) return INVALID[error.code] || error.message;
  return error instanceof Error ? error.message : '操作失敗';
}
