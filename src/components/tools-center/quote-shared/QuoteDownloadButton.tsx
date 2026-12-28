import { useState } from 'react';
import { Check, ChevronDown, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type QuoteDownloadFormat = 'pdf' | 'docx' | 'xlsx' | 'png' | 'jpg' | 'bmp';

const FORMATS: Array<{ value: QuoteDownloadFormat; label: string; short: string }> = [
  { value: 'pdf', label: 'PDF', short: 'PDF' },
  { value: 'docx', label: 'DOCX', short: 'DOCX' },
  { value: 'xlsx', label: 'XLSX', short: 'XLSX' },
  { value: 'png', label: 'PNG', short: 'PNG' },
  { value: 'jpg', label: 'JPG', short: 'JPG' },
  { value: 'bmp', label: 'BMP', short: 'BMP' },
];

interface Props {
  disabled?: boolean;
  loading?: boolean;
  onDownload: (format: QuoteDownloadFormat) => void;
}

/**
 * 分拆式下載按鈕：
 * - 點右方 V 型箭頭打開選單；點選格式只切換並收起選單，不會立即下載。
 * - 點主按鈕才用目前選中格式下載。
 */
export function QuoteDownloadButton({ disabled = false, loading = false, onDownload }: Props) {
  const [format, setFormat] = useState<QuoteDownloadFormat>('pdf');
  const current = FORMATS.find((option) => option.value === format) || FORMATS[0];

  const choose = (next: QuoteDownloadFormat) => {
    setFormat(next);
  };

  return (
    <div className="inline-flex">
      <Button
        type="button"
        onClick={() => onDownload(format)}
        disabled={disabled}
        className="rounded-r-none"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 mr-1 animate-spin" />
        ) : (
          <Download className="w-4 h-4 mr-1" />
        )}
        {current.short}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            disabled={disabled}
            className="rounded-l-none border-l border-white/30 px-2"
            aria-label="切換下載格式"
          >
            <ChevronDown className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        {/* 抽屜（z-100）內也要看見格式選單 */}
        <DropdownMenuContent align="end" className="z-[120]">
          {FORMATS.map((option) => (
            <DropdownMenuItem
              key={option.value}
              onSelect={() => choose(option.value)}
              className={option.value === format ? 'font-semibold' : undefined}
            >
              {option.value === format ? (
                <Check className="w-4 h-4" />
              ) : (
                <span className="w-4" aria-hidden="true" />
              )}
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
