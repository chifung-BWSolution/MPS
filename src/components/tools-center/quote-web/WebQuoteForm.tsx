import type { ChangeEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EventField } from '../quote-event/EventField';
import {
  PROJECT_TYPES,
  PROJECT_TYPE_OPTIONS,
  defaultTerms,
} from '@/lib/webQuoteTemplates';
import type { QuoteDocType } from '@/types/quoteResources';
import type { WebProjectType, WebQuoteForm as WebQuoteFormState } from '@/types/webQuote';

interface Props {
  form: WebQuoteFormState;
  set: (patch: Partial<WebQuoteFormState>) => void;
}

export function WebQuoteForm({ form, set }: Props) {
  const on = (key: keyof WebQuoteFormState) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    set({ [key]: e.target.value } as Partial<WebQuoteFormState>);

  const changeType = (type: WebProjectType) => {
    set({
      type,
      monthlyDesc: PROJECT_TYPES[type].monthlyDesc,
      ...defaultTerms(type),
    });
  };

  return (
    <div className="space-y-5">
      <EventField label="文件類型">
        <Select
          value={form.doc_type}
          onValueChange={(value) => set({ doc_type: value as QuoteDocType })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="quotation">報價 (Quotation)</SelectItem>
            <SelectItem value="invoice">發票 (Invoice)</SelectItem>
            <SelectItem value="receipt">收據 (Receipt)</SelectItem>
          </SelectContent>
        </Select>
      </EventField>
      <EventField label="專案類型">
        <select
          value={form.type}
          onChange={(e) => changeType(e.target.value as WebProjectType)}
          className="w-full h-10 rounded-md border border-input bg-white px-3 text-sm"
        >
          {PROJECT_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </EventField>
      <EventField label="報價單標題">
        <Input
          value={form.title}
          onChange={on('title')}
          placeholder="例：九龍貿易有限公司官方網站製作服務"
        />
      </EventField>
      <div className="grid grid-cols-2 gap-3">
        <EventField label="客戶名稱">
          <Input value={form.client} onChange={on('client')} placeholder="例：九龍**有限公司" />
        </EventField>
        <EventField label="聯絡人 / 電話">
          <Input value={form.contact} onChange={on('contact')} placeholder="例：陳嘉明 / 9123 ****" />
        </EventField>
        <EventField label="報價編號" required>
          <Input value={form.no} onChange={on('no')} placeholder="例：QUO2612-001" />
        </EventField>
        <EventField label="報價日期">
          <Input type="date" value={form.date} onChange={on('date')} />
        </EventField>
        <EventField label="項目經理">
          <Input value={form.pm} onChange={on('pm')} placeholder="例：Ada Chan" />
        </EventField>
        <EventField label="開發總價 (HKD)">
          <Input
            type="number"
            value={form.total === 0 ? '' : form.total}
            onChange={(e) => set({ total: Number(e.target.value) })}
            placeholder="例：30000"
          />
        </EventField>
      </div>
      <EventField label="客戶需求 / 項目概述（AI 會參考）">
        <Textarea
          rows={4}
          value={form.brief}
          onChange={on('brief')}
          placeholder="例：15 頁簡體中文官網，需 CMS 新聞、英文版、詢盤表單…"
        />
      </EventField>
      <div className="rounded-xl bg-slate-50 border border-[rgba(13,26,45,0.08)] p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-700">月費方案</p>
        <div className="grid grid-cols-3 gap-3">
          <EventField label="月費 (HKD)">
            <Input
              type="number"
              value={form.monthly === 0 ? '' : form.monthly}
              onChange={(e) => set({ monthly: Number(e.target.value) })}
              placeholder="例：980"
            />
          </EventField>
          <EventField label="免月費月數">
            <Input
              type="number"
              value={form.freeMonths === 0 ? '' : form.freeMonths}
              onChange={(e) => set({ freeMonths: Number(e.target.value) })}
              placeholder="例：3"
            />
          </EventField>
          <EventField label="合約年期">
            <Input
              type="number"
              value={form.years}
              onChange={(e) => set({ years: Number(e.target.value) })}
            />
          </EventField>
        </div>
        <EventField label="月費包含內容">
          <Textarea
            rows={3}
            value={form.monthlyDesc}
            onChange={on('monthlyDesc')}
          />
        </EventField>
      </div>
    </div>
  );
}
