import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { WebQuoteForm } from '@/types/webQuote';

const FIELDS: Array<[keyof WebQuoteForm, string, number]> = [
  ['delivery', '三、技術交付與維護條款（每行一條）', 6],
  ['planIntro', '四、服務方案說明', 2],
  ['devDesc', '四、一次性開發費說明', 2],
  ['payDeposit', '五、首期付款說明', 1],
  ['payFinal', '五、尾期付款說明', 1],
  ['payMonthly', '五、定期月費說明', 1],
  ['terms', '六、條款及細則（每行一條）', 6],
];

interface Props {
  form: WebQuoteForm;
  set: (patch: Partial<WebQuoteForm>) => void;
}

export function WebTermsEditor({ form, set }: Props) {
  return (
    <div className="space-y-4">
      {FIELDS.map(([key, label, rows]) => (
        <label key={String(key)} className="block">
          <span className="text-[11px] tracking-[0.1em] text-muted-foreground">{label}</span>
          <Textarea
            className="mt-1.5 text-xs"
            rows={rows}
            value={String(form[key] ?? '')}
            onChange={(e) => set({ [key]: e.target.value } as Partial<WebQuoteForm>)}
          />
        </label>
      ))}

      <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground mr-2">付款計劃次輪月費：</span>
        {([[true, '顯示'], [false, '不顯示']] as const).map(([value, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => set({ showMonthlyTotal: value })}
            className={`rounded-full px-4 py-1.5 border text-xs ${
              !!form.showMonthlyTotal === value
                ? 'bg-[#0d1a2d] text-white border-[#0d1a2d]'
                : 'border-[rgba(13,26,45,0.16)] hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
        {form.showMonthlyTotal && (
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            一次性收取
            <Input
              type="number"
              min="1"
              value={form.prepayMonths ?? ''}
              onChange={(e) =>
                set({ prepayMonths: e.target.value === '' ? '' : Number(e.target.value) })
              }
              className="w-16 h-8 rounded-md border border-input px-2 py-1"
            />
            個月
          </label>
        )}
      </div>

      <div className="mt-5 flex items-center gap-2 text-sm">
        <span className="text-muted-foreground mr-2">BW Solution 簽名處：</span>
        {([[true, '蓋章'], [false, '不蓋章']] as const).map(([value, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => set({ stamp: value })}
            className={`rounded-full px-4 py-1.5 border text-xs ${
              !!form.stamp === value
                ? 'bg-[#0d1a2d] text-white border-[#0d1a2d]'
                : 'border-[rgba(13,26,45,0.16)] hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
