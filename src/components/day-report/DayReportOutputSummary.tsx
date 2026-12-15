import { FileText } from 'lucide-react';
import {
  dayReportOutputHasContent,
  dayReportOutputLabel,
  isImageOutputFile,
  parseDayReportOutput,
} from '@/lib/dayReportOutput';

export function DayReportOutputSummary({
  value,
  variant = 'detail',
}: {
  value: unknown;
  variant?: 'detail' | 'inline';
}) {
  const output = parseDayReportOutput(value);
  if (!dayReportOutputHasContent(output)) return null;
  const label = dayReportOutputLabel(output);
  const fileNote = output.files.length > 0 ? `${output.files.length} 個檔案` : '';

  if (variant === 'inline') {
    const text = [label, fileNote].filter(Boolean).join(' · ');
    if (!text) return null;
    return (
      <span className="block text-[11px] text-teal-700 truncate" title={text}>
        {text}
      </span>
    );
  }

  return (
    <div className="mt-1.5 space-y-1.5">
      {label && <p className="text-[12px] text-teal-700">{label}</p>}
      {output.files.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {output.files.map((file, index) => (
            <a
              key={`${file.url}-${index}`}
              href={file.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded border border-teal-100 bg-teal-50/70 text-[11px] text-teal-800 hover:underline"
              title={file.name}
            >
              {isImageOutputFile(file) ? (
                <img src={file.url} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
              ) : (
                <FileText size={11} className="shrink-0" />
              )}
              <span className="truncate">{file.name}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
