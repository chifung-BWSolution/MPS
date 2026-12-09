import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

function trimCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = source.getContext('2d');
  if (!ctx) return source;
  const { width, height } = source;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let top = height;
  let left = width;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 8) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right <= left || bottom <= top) return source;
  const pad = 8;
  const crop = document.createElement('canvas');
  crop.width = Math.min(width, right - left + 1 + pad * 2);
  crop.height = Math.min(height, bottom - top + 1 + pad * 2);
  crop.getContext('2d')?.drawImage(
    source,
    Math.max(0, left - pad),
    Math.max(0, top - pad),
    crop.width,
    crop.height,
    0,
    0,
    crop.width,
    crop.height,
  );
  return crop;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('未能輸出簽名'))), 'image/png');
  });
}

export async function fileToStampBlob(file: File, removeWhite: boolean, scale: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器不支援圖片處理');
    ctx.drawImage(image, 0, 0, width, height);
    if (removeWhite) {
      const frame = ctx.getImageData(0, 0, width, height);
      const pixels = frame.data;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] > 245 && pixels[index + 1] > 245 && pixels[index + 2] > 245) pixels[index + 3] = 0;
      }
      ctx.putImageData(frame, 0, 0);
    }
    return canvasToBlob(trimCanvas(canvas));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('圖片無法讀取'));
    image.src = url;
  });
}

export function QuoteSignaturePad({
  onBlob,
}: {
  onBlob: (blob: Blob | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [width, setWidth] = useState(320);
  const [pen, setPen] = useState(2.4);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(() => {
      setWidth(Math.max(240, Math.floor(parent.clientWidth)));
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = 140 * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = '140px';
    ctx.scale(ratio, ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = pen;
  }, [pen, width]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const finish = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const trimmed = trimCanvas(canvas);
    onBlob(await canvasToBlob(trimmed));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span>筆觸</span>
        {[1.6, 2.4, 3.6].map((size) => (
          <button
            key={size}
            type="button"
            onClick={() => setPen(size)}
            className={`h-7 w-7 rounded-full border ${pen === size ? 'border-teal-600 bg-teal-50' : 'border-slate-200'}`}
            aria-label={`筆觸 ${size}`}
          >
            <span className="mx-auto block rounded-full bg-slate-800" style={{ width: size * 3, height: size * 3 }} />
          </button>
        ))}
        <Button
          type="button"
          variant="outline"
          className="ml-auto h-8"
          onClick={() => {
            const canvas = canvasRef.current;
            const ctx = canvas?.getContext('2d');
            if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
            onBlob(null);
          }}
        >
          清除重簽
        </Button>
      </div>
      <canvas
        ref={canvasRef}
        className="w-full touch-none rounded-lg border border-slate-300 bg-white"
        onPointerDown={(event) => {
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext('2d');
          if (!canvas || !ctx) return;
          drawing.current = true;
          canvas.setPointerCapture(event.pointerId);
          const start = point(event);
          ctx.beginPath();
          ctx.moveTo(start.x, start.y);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const ctx = canvasRef.current?.getContext('2d');
          if (!ctx) return;
          const next = point(event);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
        }}
        onPointerUp={(event) => {
          drawing.current = false;
          canvasRef.current?.releasePointerCapture(event.pointerId);
          void finish();
        }}
      />
    </div>
  );
}
