/**
 * 所見即所得文章編輯器（社媒審核室與官網專文審核室共用）
 *
 * 設計書 §四 模組 2：
 *   - 打開就看不到 `##`、`**`、`![alt](mps-asset:…)`，像 Google Docs 一樣直接改字；
 *   - 工具列只留日常動作（H2 / H3 / 粗體 / 清單 / 連結 / 復原重做）；
 *   - 右側即時字數（沿用 `countWords`，與 SEO 硬檢查同一套算法）＋ 低調「純文字（進階）」；
 *   - 內文圖直接顯示真圖，滑鼠移上可「AI 重畫 / 從素材庫換圖」。
 *
 * 資料契約：
 *   - 對外只認 Markdown（`value` / `onChange`），與後端、`evaluateSeoQa`、
 *     Beauty100 發布器完全相容；轉換細節收在 `@/lib/contentRichText.ts`。
 *   - `mps-asset:` 圖片標記在「解析 → 編輯 → 序列化」全程無損（有單元測試把關）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
} from '@tiptap/react';
import { Node, type ChainedCommands } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Braces,
  Heading2,
  Heading3,
  ImageOff,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Redo2,
  Undo2,
  Wand2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { countWords } from '@/lib/contentFormat.ts';
import {
  MPS_IMAGE_NODE,
  markdownToRichDoc,
  parseAssetSrc,
  resolveImageSrc,
  richDocToMarkdown,
  type RichTextDoc,
} from '@/lib/contentRichText.ts';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

// ============================================================
// 圖片節點（保留 mps-asset 標記，顯示時才換成簽名網址）
// ============================================================

export interface VisualEditorImageHandlers {
  editable: boolean;
  onRegenerate?: (slotId: string) => void;
  onReplace?: (slotId: string) => void;
  assetUrls?: Record<string, string | null | undefined>;
  busySlots?: ReadonlySet<string>;
}

function imageNodeView(getHandlers: () => VisualEditorImageHandlers) {
  function MpsImageView({ node, selected }: NodeViewProps) {
    const handlers = getHandlers();
    const rawSrc = String(node.attrs.src ?? '');
    const marker = parseAssetSrc(rawSrc);
    const alt = String(node.attrs.alt ?? '');
    const stored = typeof node.attrs.resolved === 'string' ? node.attrs.resolved : null;
    const src = resolveImageSrc(rawSrc, handlers.assetUrls) ?? stored;
    const slotId = marker?.slotId ?? '';
    const busy = Boolean(slotId && handlers.busySlots?.has(slotId));
    const canRegenerate = Boolean(handlers.editable && handlers.onRegenerate && slotId);
    const canReplace = Boolean(handlers.editable && handlers.onReplace && slotId);

    return (
      <NodeViewWrapper className="my-4" data-mps-image-node={slotId || undefined}>
        <div
          className={cn(
            'group relative overflow-hidden rounded-md border bg-slate-50',
            selected ? 'border-teal-400 ring-2 ring-teal-100' : 'border-[rgba(13,26,45,0.08)]',
          )}
        >
          {src ? (
            <img src={src} alt={alt} className="block h-auto w-full object-cover" draggable={false} />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[repeating-linear-gradient(135deg,#f8fafc,#f8fafc_8px,#eef2f7_8px,#eef2f7_16px)] text-slate-500">
              {busy ? <Loader2 size={18} className="animate-spin text-teal-600" /> : <ImageOff size={18} />}
              <span className="px-4 text-center text-[12px] font-semibold">
                {busy ? '正在生成這張圖…' : '圖片尚未生成'}
              </span>
              {alt && <span className="px-4 text-center text-[11px] text-slate-400">{alt}</span>}
            </div>
          )}

          {(canRegenerate || canReplace) && (
            <div className="pointer-events-none absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
              {canRegenerate && (
                <button
                  type="button"
                  contentEditable={false}
                  disabled={busy}
                  onClick={() => handlers.onRegenerate?.(slotId)}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-white/40 bg-[#0d1a2d]/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur transition-colors hover:bg-[#0d1a2d] disabled:opacity-60"
                >
                  <Wand2 size={11} /> AI 重畫
                </button>
              )}
              {canReplace && (
                <button
                  type="button"
                  contentEditable={false}
                  onClick={() => handlers.onReplace?.(slotId)}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-white/40 bg-[#0d1a2d]/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur transition-colors hover:bg-[#0d1a2d]"
                >
                  🖼️ 換圖
                </button>
              )}
            </div>
          )}

          {busy && src && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow">
                <Loader2 size={12} className="animate-spin text-teal-600" /> 重新生成中
              </span>
            </div>
          )}
        </div>
      </NodeViewWrapper>
    );
  }

  return Node.create({
    name: MPS_IMAGE_NODE,
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes() {
      return {
        // src 一律保留原始字串（可能是 mps-asset:…），不可被簽名網址覆寫
        src: { default: '' },
        alt: { default: '' },
        title: { default: null },
        // resolved 只在畫面顯示時使用，序列化時完全忽略
        resolved: { default: null },
        marker: { default: null },
      };
    },
    parseHTML() {
      return [{ tag: 'img[src]' }];
    },
    renderHTML({ HTMLAttributes }) {
      const raw = String(HTMLAttributes.src ?? '');
      const resolved = typeof HTMLAttributes.resolved === 'string' ? HTMLAttributes.resolved : '';
      return [
        'img',
        {
          src: resolved || raw,
          alt: HTMLAttributes.alt ?? '',
          'data-mps-src': raw.startsWith('mps-asset:') ? raw : undefined,
        },
      ];
    },
    addNodeView() {
      return ReactNodeViewRenderer(MpsImageView);
    },
  });
}

// ============================================================
// 主元件
// ============================================================

export interface VisualArticleEditorProps {
  /** Markdown 內容（唯一資料來源） */
  value: string;
  /** 使用者編輯後回傳的 Markdown */
  onChange?: (markdown: string) => void;
  readOnly?: boolean;
  className?: string;
  /** 內文圖片簽名網址（assetId / slotId 皆可為 key） */
  assetUrls?: Record<string, string | null | undefined>;
  /** 內文圖「AI 重畫」 */
  onImageRegenerate?: (slotId: string) => void;
  /** 內文圖「從素材庫換圖」；不支援換圖的頁面可不傳 */
  onImageReplace?: (slotId: string) => void;
  /** 正在生成的圖片槽位（顯示 loading） */
  busySlots?: ReadonlySet<string>;
  /** 字數目標（站點 seo_defaults） */
  wordCountMin?: number;
  wordCountMax?: number;
  /** 正文區最小高度 */
  minHeightClass?: string;
  placeholder?: string;
}

export function VisualArticleEditor({
  value,
  onChange,
  readOnly = false,
  className,
  assetUrls,
  onImageRegenerate,
  onImageReplace,
  busySlots,
  wordCountMin,
  wordCountMax,
  minHeightClass = 'min-h-[420px]',
  placeholder = '直接點這裡開始改字；上方工具列可以加小標題、粗體或清單。',
}: VisualArticleEditorProps) {
  const [plainMode, setPlainMode] = useState(false);
  const [plainDraft, setPlainDraft] = useState(value);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('https://');
  const [isEmpty, setIsEmpty] = useState(value.trim().length === 0);
  const [focused, setFocused] = useState(false);

  const handlersRef = useRef<VisualEditorImageHandlers>({ editable: false });
  handlersRef.current = {
    editable: !readOnly,
    onRegenerate: onImageRegenerate,
    onReplace: onImageReplace,
    assetUrls,
    busySlots,
  };

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  /** rich 編輯器目前畫面所代表的 Markdown（用來判斷「外部真的改了」） */
  const richMarkdownRef = useRef<string>(value);
  const initialDocRef = useRef<RichTextDoc | null>(null);
  if (initialDocRef.current === null) {
    initialDocRef.current = markdownToRichDoc(value, assetUrls);
  }

  const handlersGetter = useCallback(() => handlersRef.current, []);
  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        link: {
          openOnClick: false,
          autolink: false,
          linkOnPaste: false,
          HTMLAttributes: { rel: 'noreferrer noopener', target: '_blank' },
        },
      }),
      imageNodeView(handlersGetter),
    ],
    [handlersGetter],
  );

  const editor = useEditor({
    extensions,
    content: initialDocRef.current,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'mps-visual-editor-body rounded-sm',
      },
      handleDOMEvents: {
        focus: () => {
          setFocused(true);
          return false;
        },
        blur: () => {
          setFocused(false);
          return false;
        },
      },
    },
    onUpdate({ editor: instance }) {
      // 只在使用者真的在編輯時回拋，避免掛載時的內部交易（trailing node 等）
      // 就把「格式正規化」誤判成使用者修改、害審核室一打開就變 dirty。
      if (!instance.isFocused) return;
      const markdown = richDocToMarkdown(instance.getJSON() as RichTextDoc);
      setIsEmpty(instance.isEmpty);
      if (markdown === richMarkdownRef.current) return;
      richMarkdownRef.current = markdown;
      onChangeRef.current?.(markdown);
    },
  });

  // 外部變更（重新載入、AI 重寫、切換文章、純文字模式改完切回）→ 重設內容
  useEffect(() => {
    if (!editor || plainMode) return;
    const current = richMarkdownRef.current;
    if (value === current) return;
    richMarkdownRef.current = value;
    editor.commands.setContent(markdownToRichDoc(value, assetUrls), { emitUpdate: false });
    setIsEmpty(editor.isEmpty);
    // assetUrls 只在重設內容時當參考值，不列進 deps，避免換簽名網址時重設整份內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, value, plainMode]);

  // 圖片簽名網址補上／更新時，只換圖片的 resolved，不動游標與文字
  useEffect(() => {
    if (!editor || !assetUrls) return;
    const { tr } = editor.state;
    let changed = false;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== MPS_IMAGE_NODE) return;
      const resolved = resolveImageSrc(String(node.attrs.src ?? ''), assetUrls);
      if (resolved !== (node.attrs.resolved ?? null)) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, resolved });
        changed = true;
      }
    });
    if (changed) editor.view.dispatch(tr);
  }, [editor, assetUrls]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (plainMode) setPlainDraft(value);
  }, [plainMode, value]);

  const run = useCallback(
    (apply: (chain: ChainedCommands) => { run: () => boolean }) => {
      if (!editor || readOnly) return;
      apply(editor.chain().focus());
    },
    [editor, readOnly],
  );

  const applyLink = () => {
    if (!editor) return;
    const href = linkHref.trim();
    if (!href || href === 'https://') {
      setLinkPopoverOpen(false);
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setLinkPopoverOpen(false);
  };

  const wordCount = countWords(value);
  const hasRange = typeof wordCountMin === 'number' && typeof wordCountMax === 'number';
  const inRange =
    !hasRange || (wordCount >= (wordCountMin ?? 0) && wordCount <= (wordCountMax ?? Number.MAX_SAFE_INTEGER));
  const charCount = value.replace(/\s+/g, '').length;

  const toolbarButton = (
    label: string,
    icon: ReactNode,
    active: boolean,
    action: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled || readOnly}
      onClick={action}
      className={cn(
        'inline-flex h-7 w-7 items-center justify-center rounded transition-colors',
        active ? 'bg-[#0d1a2d] text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-[#0d1a2d]',
        (disabled || readOnly) && 'cursor-not-allowed opacity-40 hover:bg-transparent',
      )}
    >
      {icon}
    </button>
  );

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card',
        className,
      )}
    >
      {/* 輕量格式列 */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[rgba(13,26,45,0.06)] bg-slate-50/70 px-2 py-1.5">
        {!plainMode && (
          <div className="flex items-center gap-0.5">
            {toolbarButton(
              '小標題（H2）',
              <Heading2 size={14} strokeWidth={2} />,
              Boolean(editor?.isActive('heading', { level: 2 })),
              () => run((chain) => chain.toggleHeading({ level: 2 })),
            )}
            {toolbarButton(
              '次標題（H3）',
              <Heading3 size={14} strokeWidth={2} />,
              Boolean(editor?.isActive('heading', { level: 3 })),
              () => run((chain) => chain.toggleHeading({ level: 3 })),
            )}
            {toolbarButton(
              '粗體',
              <Bold size={14} strokeWidth={2.4} />,
              Boolean(editor?.isActive('bold')),
              () => run((chain) => chain.toggleBold()),
            )}
            {toolbarButton(
              '項目清單',
              <List size={14} strokeWidth={2} />,
              Boolean(editor?.isActive('bulletList')),
              () => run((chain) => chain.toggleBulletList()),
            )}
            {toolbarButton(
              '編號清單',
              <ListOrdered size={14} strokeWidth={2} />,
              Boolean(editor?.isActive('orderedList')),
              () => run((chain) => chain.toggleOrderedList()),
            )}
            <Popover open={linkPopoverOpen} onOpenChange={setLinkPopoverOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title="插入連結"
                  aria-label="插入連結"
                  disabled={readOnly}
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded transition-colors',
                    editor?.isActive('link')
                      ? 'bg-[#0d1a2d] text-white'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-[#0d1a2d]',
                    readOnly && 'cursor-not-allowed opacity-40',
                  )}
                >
                  <Link2 size={14} strokeWidth={2} />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-80 p-3">
                <div className="space-y-2">
                  <p className="text-[12px] font-semibold text-[#0d1a2d]">插入連結</p>
                  <Input
                    value={linkHref}
                    onChange={(event) => setLinkHref(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        applyLink();
                      }
                    }}
                    placeholder="https://…"
                    className="h-8 text-[12.5px]"
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11.5px]"
                      onClick={() => setLinkPopoverOpen(false)}
                    >
                      取消
                    </Button>
                    <Button type="button" size="sm" className="h-7 px-2 text-[11.5px]" onClick={applyLink}>
                      加入連結
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            <span className="mx-1 h-4 w-px bg-slate-200" />
            {toolbarButton(
              '復原',
              <Undo2 size={14} strokeWidth={2} />,
              false,
              () => run((chain) => chain.undo()),
              !editor?.can().undo(),
            )}
            {toolbarButton(
              '重做',
              <Redo2 size={14} strokeWidth={2} />,
              false,
              () => run((chain) => chain.redo()),
              !editor?.can().redo(),
            )}
          </div>
        )}

        {plainMode && (
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-amber-700">
            <Braces size={13} /> 純文字模式（進階）：可直接改 Markdown 原碼
          </div>
        )}

        <div className="ml-auto flex items-center gap-2 pl-2">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
              inRange ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
            )}
            title={hasRange ? `字數目標 ${wordCountMin}–${wordCountMax}` : '即時字數'}
          >
            {wordCount.toLocaleString('zh-HK')} 字
            {hasRange && (
              <span className="font-normal opacity-70">
                （目標 {wordCountMin}–{wordCountMax}）
              </span>
            )}
          </span>
          <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">{charCount} 字元</span>
          <button
            type="button"
            onClick={() => setPlainMode((current) => !current)}
            className={cn(
              'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium transition-colors',
              plainMode
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-transparent text-slate-400 hover:border-slate-200 hover:bg-white hover:text-slate-600',
            )}
            title="保留給進階使用者：直接看／改 Markdown 原碼"
          >
            純文字（進階）
          </button>
        </div>
      </div>

      {/* 所見即所得正文 */}
      <div className={cn('relative', plainMode && 'hidden')}>
        {isEmpty && !focused && !readOnly && (
          <p className="pointer-events-none absolute left-5 top-4 z-[1] text-[14px] leading-[1.85] text-slate-400">
            {placeholder}
          </p>
        )}
        <div
          className={cn(
            'mps-visual-editor px-5 py-4',
            minHeightClass,
            readOnly && 'bg-slate-50/40',
            '[&_.ProseMirror]:min-h-[inherit] [&_.ProseMirror]:outline-none',
            '[&_.ProseMirror_h1]:mb-3 [&_.ProseMirror_h1]:mt-6 [&_.ProseMirror_h1]:font-heading [&_.ProseMirror_h1]:text-[26px] [&_.ProseMirror_h1]:font-bold [&_.ProseMirror_h1]:leading-snug [&_.ProseMirror_h1]:text-[#0d1a2d]',
            '[&_.ProseMirror_h2]:mb-2.5 [&_.ProseMirror_h2]:mt-6 [&_.ProseMirror_h2]:border-l-[3px] [&_.ProseMirror_h2]:border-teal-500 [&_.ProseMirror_h2]:pl-3 [&_.ProseMirror_h2]:font-heading [&_.ProseMirror_h2]:text-[21px] [&_.ProseMirror_h2]:font-bold [&_.ProseMirror_h2]:leading-snug [&_.ProseMirror_h2]:text-[#0d1a2d]',
            '[&_.ProseMirror_h3]:mb-2 [&_.ProseMirror_h3]:mt-5 [&_.ProseMirror_h3]:text-[17px] [&_.ProseMirror_h3]:font-bold [&_.ProseMirror_h3]:text-[#0d1a2d]',
            '[&_.ProseMirror_h4]:mb-1.5 [&_.ProseMirror_h4]:mt-4 [&_.ProseMirror_h4]:text-[15px] [&_.ProseMirror_h4]:font-bold [&_.ProseMirror_h4]:text-[#0d1a2d]',
            '[&_.ProseMirror_p]:mb-3 [&_.ProseMirror_p]:text-[14px] [&_.ProseMirror_p]:leading-[1.85] [&_.ProseMirror_p]:text-slate-700',
            '[&_.ProseMirror_ul]:mb-3 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:space-y-1.5 [&_.ProseMirror_ul]:pl-5 [&_.ProseMirror_ul]:text-[14px] [&_.ProseMirror_ul]:leading-[1.8] [&_.ProseMirror_ul]:text-slate-700',
            '[&_.ProseMirror_ol]:mb-3 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:space-y-1.5 [&_.ProseMirror_ol]:pl-5 [&_.ProseMirror_ol]:text-[14px] [&_.ProseMirror_ol]:leading-[1.8] [&_.ProseMirror_ol]:text-slate-700',
            '[&_.ProseMirror_blockquote]:mb-3 [&_.ProseMirror_blockquote]:rounded-r-md [&_.ProseMirror_blockquote]:border-l-[3px] [&_.ProseMirror_blockquote]:border-teal-300 [&_.ProseMirror_blockquote]:bg-teal-50/50 [&_.ProseMirror_blockquote]:px-3 [&_.ProseMirror_blockquote]:py-2 [&_.ProseMirror_blockquote]:text-[13.5px] [&_.ProseMirror_blockquote]:leading-[1.8] [&_.ProseMirror_blockquote]:text-slate-600',
            '[&_.ProseMirror_strong]:font-bold [&_.ProseMirror_strong]:text-[#0d1a2d]',
            '[&_.ProseMirror_a]:font-medium [&_.ProseMirror_a]:text-teal-700 [&_.ProseMirror_a]:underline [&_.ProseMirror_a]:decoration-teal-300 [&_.ProseMirror_a]:underline-offset-2',
            '[&_.ProseMirror_code]:rounded [&_.ProseMirror_code]:bg-slate-100 [&_.ProseMirror_code]:px-1 [&_.ProseMirror_code]:py-0.5 [&_.ProseMirror_code]:font-mono [&_.ProseMirror_code]:text-[12.5px]',
            '[&_.ProseMirror_pre]:mb-3 [&_.ProseMirror_pre]:overflow-x-auto [&_.ProseMirror_pre]:rounded-md [&_.ProseMirror_pre]:bg-[#0d1a2d] [&_.ProseMirror_pre]:p-3 [&_.ProseMirror_pre]:font-mono [&_.ProseMirror_pre]:text-[12px] [&_.ProseMirror_pre]:text-slate-100',
            '[&_.ProseMirror_hr]:my-5 [&_.ProseMirror_hr]:border-[rgba(13,26,45,0.08)]',
          )}
        >
          <EditorContent editor={editor} />
        </div>
      </div>

      {/* 純文字（進階） */}
      {plainMode && (
        <textarea
          value={plainDraft}
          readOnly={readOnly}
          onChange={(event) => {
            const next = event.target.value;
            setPlainDraft(next);
            onChangeRef.current?.(next);
          }}
          spellCheck={false}
          className={cn(
            'block w-full resize-y border-0 bg-slate-50/40 px-4 py-3 font-mono text-[12.5px] leading-[1.75] text-slate-700 outline-none',
            minHeightClass,
          )}
        />
      )}

      {readOnly && (
        <div className="border-t border-[rgba(13,26,45,0.06)] bg-slate-50/70 px-3 py-1.5 text-[11px] text-slate-500">
          這篇文章目前不可修改（已發佈或你的角色沒有編輯權限），只能檢視。
        </div>
      )}
    </div>
  );
}
