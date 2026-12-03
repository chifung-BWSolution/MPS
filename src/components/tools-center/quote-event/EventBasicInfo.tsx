import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EventField } from './EventField';
import type { EventQuote } from '@/types/eventQuote';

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
}

export function EventBasicInfo({ q, set }: Props) {
  return (
    <div className="space-y-3">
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
