import { CONTENT_DOMAINS, type ContentDomainId } from '@/lib/contentDomains.ts';
import { cn } from '@/lib/utils';

export function DomainPicker({
  value,
  disabled,
  onChange,
}: {
  value: readonly ContentDomainId[];
  disabled?: boolean;
  onChange: (next: ContentDomainId[]) => void;
}) {
  const selected = new Set(value);
  const toggle = (id: ContentDomainId) => {
    if (disabled) return;
    const next = selected.has(id)
      ? value.filter((item) => item !== id)
      : [...value, id];
    onChange(CONTENT_DOMAINS.map((item) => item.id).filter((id) => next.includes(id)));
  };

  return (
    <div className="flex flex-wrap gap-2">
      {CONTENT_DOMAINS.map((domain) => {
        const active = selected.has(domain.id);
        return (
          <button
            key={domain.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => toggle(domain.id)}
            className={cn(
              'rounded-md border px-3 py-1.5 text-[12.5px] font-semibold transition-colors',
              active
                ? 'border-teal-600 bg-teal-50 text-teal-800'
                : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-200',
              'disabled:cursor-not-allowed disabled:opacity-50',
            )}
          >
            {domain.label}
          </button>
        );
      })}
    </div>
  );
}
