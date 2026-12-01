import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { supabase } from '@/lib/supabase';

export const panelClass = 'min-w-0 rounded-md border bg-card';
export const hkDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', dateStyle: 'short' });
export const hkTime = new Intl.DateTimeFormat('zh-HK', {
  timeZone: 'Asia/Hong_Kong', dateStyle: 'medium', timeStyle: 'short', hour12: false,
});
export const number = new Intl.NumberFormat('zh-HK', { maximumFractionDigits: 2 });
export const hkd = new Intl.NumberFormat('en-HK', { style: 'currency', currency: 'HKD', currencyDisplay: 'code' });
export const usd = new Intl.NumberFormat('en-HK', { style: 'currency', currency: 'USD', currencyDisplay: 'code', maximumFractionDigits: 6 });

export function duration(seconds: number | null) {
  if (seconds === null) return '—';
  if (seconds < 60) return number.format(seconds) + ' 秒';
  if (seconds < 3600) return number.format(seconds / 60) + ' 分鐘';
  return number.format(seconds / 3600) + ' 小時';
}

export async function loadCapabilities() {
  const { data, error } = await supabase.rpc('mps_development_capabilities');
  if (error) throw new Error('load_failed');
  return data as { canManageRates: boolean; canDeleteLogs: boolean };
}

export function useDevelopmentData<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ load: typeof load; data?: T; error?: string }>();
  useEffect(() => {
    let current = true;
    void load().then(
      data => { if (current) setState({ load, data }); },
      (error: unknown) => {
        if (current) setState({ load, error: error instanceof Error ? error.message : 'load_failed' });
      },
    );
    return () => { current = false; };
  }, [load]);
  return state?.load === load ? state : undefined;
}

export function DataStatus({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <div className={panelClass + ' p-4 text-sm text-muted-foreground'} role={error ? 'alert' : 'status'}>
      {error ?? '載入中…'}
      {error && <Button className="ml-3" size="sm" variant="outline" onClick={retry}>重新載入</Button>}
    </div>
  );
}

export function Summary({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className={panelClass + ' grid grid-cols-1 gap-x-5 gap-y-4 p-4 sm:grid-cols-2 xl:grid-cols-4'}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DataTable({ columns, rows, empty }: {
  columns: string[];
  rows: Array<{ key: string; cells: ReactNode[] }>;
  empty: string;
}) {
  return (
    <div className={panelClass}>
      <Table>
        <TableHeader>
          <TableRow>{columns.map(label => <TableHead key={label} scope="col" className="whitespace-nowrap">{label}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? rows.map(({ key, cells }) => (
            <TableRow key={key}>{cells.map((cell, index) => <TableCell key={columns[index]} className="tabular-nums">{cell}</TableCell>)}</TableRow>
          )) : <TableRow><TableCell colSpan={columns.length} className="text-muted-foreground">{empty}</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  );
}

export function Pagination({ page, total, size, onChange }: {
  page: number; total: number; size: number; onChange: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / size));
  if (last === 1 && page === 1) return null;
  return (
    <nav aria-label="分頁" className="flex flex-wrap items-center justify-end gap-2 text-sm">
      <span>第 {page} / {last} 頁</span>
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一頁</Button>
      <Button variant="outline" size="sm" disabled={page >= last} onClick={() => onChange(page + 1)}>下一頁</Button>
    </nav>
  );
}
