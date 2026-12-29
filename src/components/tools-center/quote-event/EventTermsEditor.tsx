import { useState, type ReactNode } from 'react';
import { Check, Pencil } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PAYEES } from '@/lib/eventQuote';
import type { EventQuote } from '@/types/eventQuote';
import { EventField } from './EventField';

function Block({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-[rgba(13,26,45,0.08)] rounded-lg p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm">{title}</span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="text-xs flex items-center gap-1 text-muted-foreground hover:text-[#0d1a2d]"
        >
          {open ? (
            <><Check className="w-3.5 h-3.5" />完成</>
          ) : (
            <><Pencil className="w-3.5 h-3.5" />修改</>
          )}
        </button>
      </div>
      {open && <div className="mt-3 space-y-3">{children}</div>}
    </div>
  );
}

interface Props {
  q: EventQuote;
  set: (patch: Partial<EventQuote>) => void;
}

export function EventTermsEditor({ q, set }: Props) {
  const payeeCompany = q.payee_company.trim();
  const customPayeeCompany = payeeCompany && !PAYEES[payeeCompany] ? payeeCompany : '';

  return (
    <div className="space-y-3">
      <Block title="細則及條款">
        <Textarea
          rows={5}
          value={q.terms_text}
          onChange={(e) => set({ terms_text: e.target.value })}
        />
      </Block>
      <div className="border border-[rgba(13,26,45,0.08)] rounded-lg p-3 flex items-center gap-3">
        <span className="text-sm shrink-0">收款主體</span>
        <Select
          value={payeeCompany || undefined}
          onValueChange={(value) =>
            set(
              PAYEES[value] === undefined
                ? { payee_company: value }
                : { payee_company: value, payee_bank: PAYEES[value] },
            )
          }
        >
          <SelectTrigger className="h-8">
            <SelectValue placeholder="選擇公司" />
          </SelectTrigger>
          <SelectContent>
            {customPayeeCompany ? (
              <SelectItem value={customPayeeCompany}>{customPayeeCompany} · 自訂</SelectItem>
            ) : null}
            {Object.keys(PAYEES).map((name) => (
              <SelectItem key={name} value={name}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Block title="收費 / 收款資料">
        <EventField label="收款公司">
          <Input
            value={q.payee_company}
            onChange={(e) => set({ payee_company: e.target.value })}
          />
        </EventField>
        <EventField label="銀行及帳戶資料">
          <Textarea
            rows={2}
            value={q.payee_bank}
            onChange={(e) => set({ payee_bank: e.target.value })}
          />
        </EventField>
        <EventField label="收款方式（留空不顯示）">
          <Textarea
            rows={2}
            placeholder="例如：銀行轉帳 / 轉數快 / 支票"
            value={q.payment_method}
            onChange={(e) => set({ payment_method: e.target.value })}
          />
        </EventField>
      </Block>
      <Block title="惡劣天氣改期說明">
        <Textarea
          rows={5}
          value={q.weather_text}
          onChange={(e) => set({ weather_text: e.target.value })}
        />
      </Block>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground mr-2">簽名處：</span>
        {([[true, '蓋章'], [false, '不蓋章']] as const).map(([value, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => set({ show_stamp: value })}
            className={`rounded-full px-4 py-1.5 border text-xs ${
              !!q.show_stamp === value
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
