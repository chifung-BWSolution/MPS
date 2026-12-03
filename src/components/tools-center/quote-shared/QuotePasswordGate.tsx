import { useState, type FormEvent, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type GateVariant = 'event' | 'web';

const GATE_CONFIG: Record<
  GateVariant,
  {
    storageKey: string;
    expected: string;
    normalize: (value: string) => string;
  }
> = {
  event: {
    storageKey: 'mps.quote-event.gate',
    expected: 'GP50%',
    normalize: (value) => value.trim().toUpperCase(),
  },
  web: {
    storageKey: 'mps.quote-web.gate',
    expected: 'solution',
    normalize: (value) => value.trim().toLowerCase(),
  },
};

interface Props {
  variant: GateVariant;
  children: ReactNode;
}

/**
 * Base44 同款密碼認證窗口。
 * 只在瀏覽器端比對密碼並記錄於 localStorage；不是伺服器端權限控制。
 */
export function QuotePasswordGate({ variant, children }: Props) {
  const config = GATE_CONFIG[variant];
  const [unlocked, setUnlocked] = useState(() => {
    try {
      return window.localStorage.getItem(config.storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);

  if (unlocked) return <>{children}</>;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (config.normalize(value) === config.expected) {
      try {
        window.localStorage.setItem(config.storageKey, '1');
      } catch {
        // 私密模式無法寫入 localStorage，仍允許本次進入
      }
      setUnlocked(true);
      return;
    }
    setError(true);
  };

  if (variant === 'web') {
    return (
      <div className="flex min-h-[calc(100vh-160px)] items-center justify-center rounded-xl bg-[#f6f5f2] p-6">
        <form
          onSubmit={submit}
          className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-sm"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-900 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-5 text-3xl" style={{ fontFamily: 'Georgia, serif' }}>BW</h1>
          <p className="mt-1 text-xs text-stone-500">提示：BW ______</p>
          <Input
            autoFocus
            type="password"
            className="mt-6 text-center"
            placeholder="請輸入密碼"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(false);
            }}
          />
          {error && <p className="mt-2 text-xs text-red-500">密碼錯誤</p>}
          <Button
            type="submit"
            className="mt-4 w-full rounded-full bg-stone-900 text-white hover:bg-stone-700"
          >
            進入
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-160px)] items-center justify-center rounded-xl bg-[#f6f5f2] p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-sm"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-900 text-white">
          <Lock className="h-5 w-5" />
        </div>
        <h1 className="mt-5 text-3xl" style={{ fontFamily: 'Georgia, serif' }}>BW</h1>
        <p className="mt-1 text-xs text-stone-500">提示：我們的目標是</p>
        <input
          autoFocus
          type="password"
          placeholder="請輸入密碼"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError(false);
          }}
          className="mt-8 w-full border-0 border-b border-stone-300 bg-transparent pb-2 text-center text-sm text-stone-800 outline-none placeholder:text-stone-400 focus:border-stone-900"
        />
        {error && <p className="mt-2 text-xs text-red-500">密碼錯誤</p>}
        <Button
          type="submit"
          className="mt-6 w-full rounded-full bg-stone-900 text-white hover:bg-stone-700"
        >
          進入
        </Button>
      </form>
    </div>
  );
}
