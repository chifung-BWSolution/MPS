import { useEffect, useState } from 'react';

/**
 * 把快速變動的值延後一小段時間再更新，用來做搜尋輸入的去抖（debounce）。
 * 只在值穩定後才觸發過濾，避免每個按鍵都重算整份清單。
 */
export function useDebouncedValue<T>(value: T, delayMs = 200): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (delayMs <= 0) {
      setDebounced(value);
      return;
    }
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
