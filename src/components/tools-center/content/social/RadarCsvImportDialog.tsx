/**
 * 批次匯入熱點（設計書 §四 模組 3-3；執行清單 UX-13）
 *
 * 兩個直覺頁籤，讓不懂 CSV 的運營也能一次貼十條：
 *   1. 一行貼一個標題（預設）：直接從 LINE / WhatsApp / Excel 複製 10 行貼上即可，不必管逗號。
 *   2. 上傳表格檔（CSV）：大塊虛線拖放區 ＋「下載範例表格」。
 */

import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, ListOrdered, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { SocialEventImportRow, SocialImportResult } from '@/hooks/useSocialWorkspace.ts';

interface RadarCsvImportDialogProps {
  open: boolean;
  onClose: () => void;
  onImport: (rows: readonly SocialEventImportRow[]) => Promise<SocialImportResult>;
}

const MAX_ROWS = 200;

const SAMPLE_URL = 'https://example.com/autumn-dry-skin';
const SAMPLE_TITLES = [
  '秋冬乾肌保養攻略',
  '敏感肌怎樣選潔面',
  '香港女生最常忽略的防曬步驟',
];

interface ParsedRow {
  line: number;
  title: string;
  url: string | null;
  summary: string | null;
  error: string | null;
}

/** 解析 CSV（支援引號、逗號、CRLF、BOM；第一列可為表頭） */
export function parseCsvRows(raw: string): ParsedRow[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: { title: string; url: string; summary: string }[] = [];
  let field = '';
  let fields: string[] = [];
  let inQuotes = false;
  const pushRow = () => {
    fields.push(field);
    const cells = fields.map((cell) => cell.trim());
    fields = [];
    field = '';
    if (cells.every((cell) => cell === '')) return;
    rows.push({ title: cells[0] ?? '', url: cells[1] ?? '', summary: cells[2] ?? '' });
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (inQuotes && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === ',' && !inQuotes) {
      fields.push(field);
      field = '';
      continue;
    }
    if (char === '\n' && !inQuotes) {
      pushRow();
      continue;
    }
    field += char;
  }
  pushRow();

  // 表頭
  if (rows.length > 0 && /title|標題/i.test(rows[0].title) && rows[0].title.length < 20) {
    rows.shift();
  }

  return rows.map((row, index) => validateRow(row, index + 1));
}

/** 一行一個標題：空行自動忽略，行號以實際內容行計算 */
export function parseTitleLines(raw: string): ParsedRow[] {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((title, index) => validateRow({ title, url: '', summary: '' }, index + 1));
}

function validateRow(
  row: { title: string; url: string; summary: string },
  line: number,
): ParsedRow {
  const title = String(row.title ?? '').trim();
  const url = String(row.url ?? '').trim();
  const summary = String(row.summary ?? '').trim();
  let error: string | null = null;
  if (title.length < 2) error = '標題至少 2 個字';
  else if (title.length > 120) error = '標題不可超過 120 字';
  else if (url && !/^https?:\/\//i.test(url)) error = '連結必須是 http(s)';
  return {
    line,
    title,
    url: url || null,
    summary: summary || null,
    error,
  };
}

/** 產生含 BOM 的 UTF-8 CSV，Excel 直接開不會亂碼 */
function buildSampleCsv(): Blob {
  const lines = [
    'title,url,summary',
    `${SAMPLE_TITLES[0]},${SAMPLE_URL},轉季時潔面與精華要跟著濕度調整`,
    `${SAMPLE_TITLES[1]},,洗完繃緊代表屏障被洗走`,
    `${SAMPLE_TITLES[2]},,就算陰天也要補防曬`,
  ];
  return new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
}

function downloadSample() {
  const blob = buildSampleCsv();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = '熱點匯入範例.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function RadarCsvImportDialog({ open, onClose, onImport }: RadarCsvImportDialogProps) {
  const [mode, setMode] = useState<'titles' | 'csv'>('titles');
  const [raw, setRaw] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SocialImportResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const rows = useMemo(
    () => (mode === 'titles' ? parseTitleLines(raw) : parseCsvRows(raw)),
    [mode, raw],
  );
  const validRows = rows.filter((row) => !row.error);
  const invalidRows = rows.filter((row) => row.error);

  const reset = () => {
    setRaw('');
    setResult(null);
  };

  const handleImport = async () => {
    if (validRows.length === 0) {
      toast.error('沒有可匯入的內容，先把標題貼進來');
      return;
    }
    setSubmitting(true);
    try {
      const outcome = await onImport(
        validRows.slice(0, MAX_ROWS).map((row) => ({
          title: row.title,
          url: row.url,
          summary: row.summary,
        })),
      );
      setResult(outcome);
      toast.success(`已匯入 ${outcome.inserted} 則，跳過 ${outcome.skipped} 則`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '匯入失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const readFile = async (file: File | undefined | null) => {
    if (!file) return;
    try {
      setRaw(await file.text());
      setResult(null);
    } catch {
      toast.error('讀不到這個檔案，請確認是 CSV 或純文字');
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>批次匯入熱點</DialogTitle>
          <DialogDescription className="text-[12.5px] leading-relaxed">
            一次加入多條題目。重複的標題或連結會自動跳過；最多 {MAX_ROWS} 列。
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={mode}
          onValueChange={(next) => {
            setMode(next === 'csv' ? 'csv' : 'titles');
            reset();
          }}
        >
          <TabsList className="h-8 bg-slate-100">
            <TabsTrigger value="titles" className="h-6 gap-1 px-3 text-[12px]">
              <ListOrdered size={11} /> 一行貼一個標題
            </TabsTrigger>
            <TabsTrigger value="csv" className="h-6 gap-1 px-3 text-[12px]">
              <FileSpreadsheet size={11} /> 上傳表格檔（CSV）
            </TabsTrigger>
          </TabsList>

          <TabsContent value="titles" className="mt-2 space-y-2.5">
            <Textarea
              value={raw}
              onChange={(event) => {
                setRaw(event.target.value);
                setResult(null);
              }}
              placeholder={`一行一個標題，例如：\n${SAMPLE_TITLES.join('\n')}`}
              className="min-h-[180px] bg-white text-[13px] leading-relaxed"
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              直接從 LINE、WhatsApp 或 Excel 複製一行一行的標題貼上來就好，不用管逗號與格式。
            </p>
          </TabsContent>

          <TabsContent value="csv" className="mt-2 space-y-2.5">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void readFile(event.dataTransfer.files?.[0]);
              }}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') fileRef.current?.click();
              }}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors',
                dragging
                  ? 'border-teal-400 bg-teal-50/70'
                  : 'border-slate-200 bg-slate-50/60 hover:border-teal-300 hover:bg-teal-50/40',
              )}
            >
              <Upload size={20} className={dragging ? 'text-teal-600' : 'text-slate-400'} />
              <p className="text-[12.5px] font-semibold text-slate-700">
                把 CSV 檔拖進來，或點一下選擇檔案
              </p>
              <p className="text-[11px] text-muted-foreground">
                欄位依序是：標題、連結（可空）、摘要（可空）；第一列可以是表頭。
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={(event) => {
                void readFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-[11.5px]"
                onClick={downloadSample}
              >
                <Download size={11} /> 下載範例表格（.csv）
              </Button>
              {raw && (
                <button
                  type="button"
                  onClick={reset}
                  className="text-[11px] text-slate-500 hover:text-slate-700 hover:underline"
                >
                  清空已選內容
                </button>
              )}
            </div>

            <div>
              <label htmlFor="csv-raw" className="text-[11px] font-semibold text-slate-500">
                或直接貼上 CSV 內容
              </label>
              <Textarea
                id="csv-raw"
                value={raw}
                onChange={(event) => {
                  setRaw(event.target.value);
                  setResult(null);
                }}
                placeholder={'title,url,summary\n' + SAMPLE_TITLES[0] + ',' + SAMPLE_URL + ',轉季保養'}
                className="mt-1 min-h-[90px] bg-white font-mono text-[11.5px] leading-relaxed"
              />
            </div>
          </TabsContent>
        </Tabs>

        {rows.length > 0 && (
          <div className="max-h-[200px] overflow-auto rounded-md border border-[rgba(13,26,45,0.08)]">
            <table className="w-full text-[11.5px]">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">標題</th>
                  <th className="px-2 py-1">連結</th>
                  <th className="px-2 py-1">摘要</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 50).map((row, index) => (
                  <tr
                    key={`${row.line}-${row.title}-${index}`}
                    className={row.error ? 'border-t border-rose-100 bg-rose-50/40' : 'border-t border-slate-100'}
                  >
                    <td className="px-2 py-1 text-slate-400">{row.line}</td>
                    <td className="px-2 py-1">{row.title || '（空白）'}</td>
                    <td className="max-w-[180px] truncate px-2 py-1 text-slate-500">{row.url || '—'}</td>
                    <td className="px-2 py-1 text-slate-500">
                      {row.error ? <span className="text-rose-600">{row.error}</span> : row.summary || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 0 && (
          <p className="text-[11.5px] text-muted-foreground">
            可匯入 {validRows.length} 列
            {invalidRows.length > 0 ? `；${invalidRows.length} 列有錯誤（不影響其他列）` : ''}
          </p>
        )}

        {result && (
          <div className="rounded-md border border-teal-200 bg-teal-50/60 px-3 py-2 text-[11.5px] text-teal-800">
            完成：新增 {result.inserted}、跳過 {result.skipped}
            {result.errors.length > 0 ? `、${result.errors.length} 列失敗` : ''}
            {result.errors.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-rose-700">
                {result.errors.slice(0, 5).map((item) => (
                  <li key={`${item.line}-${item.title}`}>
                    第 {item.line} 列：{item.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={submitting}>
            關閉
          </Button>
          <Button onClick={() => void handleImport()} disabled={submitting || validRows.length === 0} className="gap-1">
            {submitting ? <Loader2 size={13} className="animate-spin" /> : null}
            {submitting ? '匯入中…' : `匯入 ${validRows.length} 列`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
