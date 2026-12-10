import { useEffect, useState } from 'react';

/**
 * 跟著網址 hash 重新渲染。
 *
 * 工具的結果頁只差在 hash 的 `?result=`，模塊本身不會重新掛載，
 * 所以頁首要自己監聽 hashchange 才會切換「輸入表單 ↔ 結果頁」版面。
 */
export function useWindowHash(): string {
  const [hash, setHash] = useState(() => (typeof window === 'undefined' ? '' : window.location.hash));
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return hash;
}
