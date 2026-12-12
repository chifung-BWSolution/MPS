import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, CornerDownLeft, Search } from 'lucide-react';

export type PitchingCommand = {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
};

/**
 * Pitching 詳情頁的 ⌘K / Ctrl-K 快捷命令。
 *
 * 只列與目前這筆 Pitching 有關的動作，不做全站搜尋。
 */
export function PitchingCommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: PitchingCommand[];
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((command) =>
      `${command.label} ${command.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [index, open]);

  if (!open) return null;

  const runAt = (position: number) => {
    const command = filtered[position];
    if (!command) return;
    onClose();
    command.run();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/30 px-4 pt-[14vh]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="快捷命令"
        className="w-full max-w-[520px] overflow-hidden rounded-xl border border-[rgba(13,26,45,0.12)] bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[rgba(13,26,45,0.08)] px-4 py-3">
          <Search size={15} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setIndex((prev) =>
                  filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                runAt(index);
              }
            }}
            placeholder="輸入動作，例如：報價、AI、狀態"
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/60"
          />
          <span className="shrink-0 rounded border border-[rgba(13,26,45,0.12)] px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
            Esc
          </span>
        </div>

        <div ref={listRef} className="max-h-[46vh] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
              沒有符合的命令
            </p>
          ) : (
            filtered.map((command, position) => (
              <button
                key={command.id}
                type="button"
                data-index={position}
                onMouseEnter={() => setIndex(position)}
                onClick={() => runAt(position)}
                className={`flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] transition-colors ${
                  position === index ? 'bg-teal-50 text-teal-800' : 'text-foreground'
                }`}
              >
                <Command size={13} className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{command.label}</span>
                {command.hint ? (
                  <span className="shrink-0 text-[11px] text-muted-foreground">{command.hint}</span>
                ) : null}
                {position === index ? <CornerDownLeft size={12} className="shrink-0" /> : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
