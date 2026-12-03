import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EventField } from './EventField';
import type { EventDocType, EventQuote } from '@/types/eventQuote';

const fields: Array<[keyof EventQuote, string]> = [
  ['customer_name', 'customer name'],
  ['phone', 'phone'],
  ['quote_date', 'date'],
  ['pm', 'PM'],
  ['event_date', '活動日期'],
  ['event_time', '活動時間'],
  ['event_venue', '活動地點'],
  ['attendees', '預計參與人數'],
];

interface Props {
  q: EventQuote;
  set: (patch: Partial<EventQuote>) => void;
  docType: EventDocType;
  onDocTypeChange: (docType: EventDocType) => void;
}

export function EventBasicInfo({ q, set, docType, onDocTypeChange }: Props) {
  return (
    <div className="space-y-3">
      <EventField label="文件類型">
        <Select
          value={docType}
          onValueChange={(value) => onDocTypeChange(value as EventDocType)}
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
      <EventField label="報價標題">
        <Input
          value={q.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder="如 中環時裝店 Grand Opening"
        />
      </EventField>
      <div className="grid grid-cols-2 gap-3">
        {fields.map(([key, label]) => (
          <EventField key={String(key)} label={label}>
            <Input
              value={String(q[key] ?? '')}
              onChange={(e) => set({ [key]: e.target.value } as Partial<EventQuote>)}
            />
          </EventField>
        ))}
      </div>
      <EventField label="【活動核心確認事項】（留空不顯示）">
        <Textarea
          rows={4}
          value={q.overview || ''}
          onChange={(e) => set({ overview: e.target.value })}
        />
      </EventField>
    </div>
  );
}
