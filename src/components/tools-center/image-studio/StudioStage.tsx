import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { ImageIcon, Loader2, PanelLeft, Paintbrush, Trash2, UploadCloud } from 'lucide-react';

const CHECKERBOARD: CSSProperties = {
  backgroundColor: '#fbfdff',
  backgroundImage:
    'linear-gradient(45deg, #eef3f7 25%, transparent 25%),' +
    'linear-gradient(-45deg, #eef3f7 25%, transparent 25%),' +
    'linear-gradient(45deg, transparent 75%, #eef3f7 75%),' +
    'linear-gradient(-45deg, transparent 75%, #eef3f7 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
};

/** 遮罩 canvas 的內部解析度上限；再大只是拖慢筆刷。 */
const MASK_MAX_EDGE = 1600;

export interface StudioStageProps {
  sourceUrl: string | null;
  sourceWidth: number;
  sourceHeight: number;
  resultUrl: string | null;
  resultWidth: number;
  resultHeight: number;
  busy: boolean;
  compare: boolean;
  split: number;
  onSplitChange: (value: number) => void;
  maskEnabled: boolean;
  /** 只有局部精修才需要筆刷；其他模式不顯示按鈕。 */
  maskAvailable: boolean;
  maskCanvasRef: React.RefObject<HTMLCanvasElement>;
  brushTool: 'draw' | 'erase';
  brushSize: number;
  onMaskStroke: () => void;
  onPickFiles: () => void;
  onDropFiles: (files: FileList) => void;
  onClearMask: () => void;
  onToggleMask: () => void;
  maskDirty: boolean;
}

export function StudioStage({
  sourceUrl,
  sourceWidth,
  sourceHeight,
  resultUrl,
  resultWidth,
  resultHeight,
  busy,
  compare,
  split,
  onSplitChange,
  maskEnabled,
  maskAvailable,
  maskCanvasRef,
  brushTool,
  brushSize,
  onMaskStroke,
  onPickFiles,
  onDropFiles,
  onClearMask,
  onToggleMask,
  maskDirty,
}: StudioStageProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameBox, setFrameBox] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const paintingRef = useRef(false);

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setFrameBox({ width: rect.width, height: rect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const boxWidth = resultUrl ? resultWidth : sourceWidth;
  const boxHeight = resultUrl ? resultHeight : sourceHeight;

  const fitted = useMemo(() => {
    if (!boxWidth || !boxHeight || !frameBox.width || !frameBox.height) return null;
    // 橫向留白太多時畫面會散掉，所以可視寬度再夾一個上限。
    const availableWidth = Math.min(frameBox.width, 820);
    const scale = Math.min(availableWidth / boxWidth, frameBox.height / boxHeight);
    return {
      width: Math.max(1, Math.floor(boxWidth * scale)),
      height: Math.max(1, Math.floor(boxHeight * scale)),
    };
  }, [boxHeight, boxWidth, frameBox.height, frameBox.width]);

  // 換圖時重設遮罩解析度並清空，否則筆刷會畫在上一張圖的座標上。
  useEffect(() => {
    const canvas = maskCanvasRef.current;
    if (!canvas || !sourceWidth || !sourceHeight) return;
    const scale = Math.min(1, MASK_MAX_EDGE / Math.max(sourceWidth, sourceHeight));
    const nextWidth = Math.max(1, Math.round(sourceWidth * scale));
    const nextHeight = Math.max(1, Math.round(sourceHeight * scale));
    if (canvas.width === nextWidth && canvas.height === nextHeight) return;
    canvas.width = nextWidth;
    canvas.height = nextHeight;
    const context = canvas.getContext('2d');
    context?.clearRect(0, 0, nextWidth, nextHeight);
  }, [maskCanvasRef, sourceHeight, sourceWidth]);

  const paintAt = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = maskCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = ((clientX - rect.left) / rect.width) * canvas.width;
      const y = ((clientY - rect.top) / rect.height) * canvas.height;
      const radius = Math.max(2, (brushSize / rect.width) * canvas.width);
      const context = canvas.getContext('2d');
      if (!context) return;
      context.save();
      context.globalCompositeOperation = brushTool === 'erase' ? 'destination-out' : 'source-over';
      context.fillStyle = 'rgba(20, 184, 166, 0.5)';
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
      context.restore();
      onMaskStroke();
    },
    [brushSize, brushTool, maskCanvasRef, onMaskStroke],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (maskEnabled) {
      event.currentTarget.setPointerCapture(event.pointerId);
      paintingRef.current = true;
      paintAt(event.clientX, event.clientY);
      return;
    }
    if (!compare || !resultUrl) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    updateSplit(event.clientX);
  };

  const updateSplit = (clientX: number) => {
    const element = frameRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return;
    onSplitChange(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };

  return (
    <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPickFiles}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white px-2.5 text-[12px] font-medium text-[#0d1a2d]/80 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
          >
            <UploadCloud size={13} />
            {sourceUrl ? '更換圖片' : '上傳圖片'}
          </button>
          {sourceUrl ? (
            <>
              {maskAvailable ? (
                <button
                  type="button"
                  onClick={onToggleMask}
                  aria-pressed={maskEnabled}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors ${
                    maskEnabled
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-border bg-white text-[#0d1a2d]/80 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700'
                  }`}
                >
                  <Paintbrush size={13} />
                  {maskEnabled ? '塗抹模式（開）' : '塗抹模式'}
                </button>
              ) : null}
              {maskEnabled && maskDirty ? (
                <button
                  type="button"
                  onClick={onClearMask}
                  className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-rose-600 hover:underline"
                >
                  <Trash2 size={12} />
                  清除遮罩
                </button>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <PanelLeft size={12} />
          {maskEnabled ? '在畫面上塗出要改的區域' : compare && resultUrl ? '左右拖動分割線對比' : '支援拖放或 Ctrl+V'}
        </div>
      </div>

      <div
        ref={frameRef}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          if (event.dataTransfer.files?.length) onDropFiles(event.dataTransfer.files);
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={(event) => {
          if (paintingRef.current) paintAt(event.clientX, event.clientY);
          else if (dragging) updateSplit(event.clientX);
        }}
        onPointerUp={() => {
          paintingRef.current = false;
          setDragging(false);
        }}
        onPointerCancel={() => {
          paintingRef.current = false;
          setDragging(false);
        }}
        className="relative flex flex-1 items-center justify-center overflow-hidden p-4"
        style={{
          ...CHECKERBOARD,
          touchAction: 'none',
          cursor: maskEnabled ? 'crosshair' : compare && resultUrl ? 'ew-resize' : 'default',
        }}
      >
        {!sourceUrl ? (
          <div
            role="button"
            tabIndex={0}
            onClick={onPickFiles}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              onPickFiles();
            }}
            className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border bg-white/60 px-8 py-10 text-center hover:border-teal-400"
          >
            <UploadCloud size={28} className="text-muted-foreground" />
            <p className="text-[13px] font-medium text-[#0d1a2d]">拖放圖片、點擊上傳或直接貼上</p>
            <p className="text-[11.5px] text-muted-foreground">PNG / JPG / WebP，最長邊會先縮到 2048px</p>
          </div>
        ) : fitted ? (
          <div
            className="relative overflow-hidden rounded border border-[rgba(13,26,45,0.08)] shadow-card"
            style={{ width: fitted.width, height: fitted.height, background: '#fff' }}
          >
            {resultUrl && compare ? (
              <img
                src={resultUrl}
                alt="精修後預覽"
                className="absolute inset-0 h-full w-full object-fill"
                draggable={false}
              />
            ) : (
              <img
                src={sourceUrl}
                alt="原圖預覽"
                className="absolute inset-0 h-full w-full object-fill"
                draggable={false}
              />
            )}

            {resultUrl && compare ? (
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
              >
                <img
                  src={sourceUrl}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-fill"
                  draggable={false}
                />
              </div>
            ) : null}

            <canvas
              ref={maskCanvasRef}
              className={`absolute inset-0 z-10 h-full w-full ${maskEnabled ? '' : 'hidden'}`}
            />

            {resultUrl && compare ? (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_10px_rgba(13,26,45,0.45)]"
                style={{ left: `${split}%` }}
              >
                <span className="absolute top-1/2 left-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-white text-[11px] font-bold text-[#0d1a2d] shadow-card">
                  ↔
                </span>
              </div>
            ) : null}

            <span className="pointer-events-none absolute top-2 left-2 z-20 rounded bg-[#0d1a2d]/75 px-2 py-0.5 text-[10.5px] font-medium text-white">
              原圖 {sourceWidth} × {sourceHeight}
            </span>
            {resultUrl && compare ? (
              <span className="pointer-events-none absolute top-2 right-2 z-20 rounded bg-teal-600/90 px-2 py-0.5 text-[10.5px] font-medium text-white">
                精修後 {resultWidth} × {resultHeight}
              </span>
            ) : null}
          </div>
        ) : (
          <ImageIcon size={28} className="text-muted-foreground/40" />
        )}

        {dragOver ? (
          <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-teal-500 bg-teal-50/90">
            <UploadCloud size={26} className="text-teal-600" />
            <p className="text-[13px] font-semibold text-teal-800">放開以上傳</p>
          </div>
        ) : null}

        {busy ? (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-[#0d1a2d]/55 text-white">
            <Loader2 size={26} className="animate-spin" />
            <p className="text-[12px] font-medium">Gemini 正在處理圖片…</p>
            <p className="text-[11px] text-white/70">通常 10–30 秒，請不要關閉頁面</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
