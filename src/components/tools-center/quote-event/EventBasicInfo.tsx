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

const fields: Array<[keyof EventQuote, string, string]> = [
  ['customer_name', 'customer name', '例：陳嘉明先生'],
  ['phone', 'phone', '例：9123 ****'],
  ['quote_date', 'date', '例：3/12/2026'],
  ['pm', 'PM', '例：Ada Chan'],
  ['event_date', '活動日期', '例：12月20日'],
  ['event_time', '活動時間', '例：下午2時至6時'],
  ['event_venue', '活動地點', '例：中環星耀廣場 1 樓中庭'],
  ['attendees', '預計參與人數', '例：50 人'],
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
          placeholder="例：星耀時裝 中環店 Grand Opening 開幕儀式"
        />
      </EventField>
      <div className="grid grid-cols-2 gap-3">
        {fields.map(([key, label, placeholder]) => (
          <EventField key={String(key)} label={label}>
            <Input
              value={String(q[key] ?? '')}
              onChange={(e) => set({ [key]: e.target.value } as Partial<EventQuote>)}
              placeholder={placeholder}
            />
          </EventField>
        ))}
      </div>
      <EventField label="【活動核心確認事項】（可選）">
        <Textarea
          rows={4}
          value={q.overview || ''}
          onChange={(e) => set({ overview: e.target.value })}
          placeholder="留空則不顯示此行"
        />
      </EventField>
    </div>
  );
}
