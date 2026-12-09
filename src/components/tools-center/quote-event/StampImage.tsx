import { useEffect, useState } from 'react';
import { resolveEventStampKind } from '@/lib/quoteEsign';

const BW_SRC = '/images/quotes/bw-event-stamp.png';
const BRANDING_SRC = '/images/quotes/branding-stamp.png';

interface Props {
  company: string;
  className?: string;
}

/**
 * 按收款主體顯示對應公章。
 * BW 的來源圖是一整塊簽署區，原版用 canvas 裁出公章；這裡保留相同比例與裁切。
 */
export function StampImage({ company, className }: Props) {
  const branding = resolveEventStampKind(company) === 'branding';
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (branding) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const k = img.naturalWidth / 1024;
      const canvas = document.createElement('canvas');
      canvas.width = 300;
      canvas.height = 300;
      canvas
        .getContext('2d')
        ?.drawImage(img, 38 * k, 92 * k, 300 * k, 300 * k, 0, 0, 300, 300);
      try {
        setUrl(canvas.toDataURL('image/png'));
      } catch {
        setUrl('');
      }
    };
    img.onerror = () => {
      if (!cancelled) setUrl('');
    };
    img.src = BW_SRC;
    return () => {
      cancelled = true;
    };
  }, [branding]);

  if (branding) {
    return (
      <img
        src={BRANDING_SRC}
        alt="公章"
        className={`${className || ''} object-contain mix-blend-multiply`}
      />
    );
  }
  return url ? <img src={url} alt="公章" className={className} /> : null;
}
