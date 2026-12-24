import { useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SingleLineValue } from '@/components/ui/single-line-value';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

export type SearchableSelectOption = {
  value: string;
  label: string;
  /** Extra text included in search matching (domain, ID, etc.) */
  keywords?: string;
  /** Inactive staff stay selectable but render with a strikethrough label. */
  inactive?: boolean;
};

type SearchableSelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
};

export function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder = '選擇…',
  searchPlaceholder = '搜尋…',
  emptyText = '找不到結果',
  className,
  disabled = false,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  const selectedLabel = selected ? selected.label.trim() || '—' : placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          title={selected ? selectedLabel : undefined}
          className={cn(
            'h-9 w-full justify-between overflow-hidden bg-white px-3 text-[13px] font-normal',
            !selected && 'text-muted-foreground',
            className,
          )}
        >
          <SingleLineValue
            title={selected ? selectedLabel : undefined}
            textClassName={selected?.inactive ? 'line-through' : undefined}
          >
            {selectedLabel}
          </SingleLineValue>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="z-[120] w-[var(--radix-popover-trigger-width)] p-0"
        align="start"
        // Stay above CrudModal / FixedOverlay (z-[100]/z-[110]) so the list is clickable.
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} className="h-9 text-[13px]" />
          <CommandList>
            <CommandEmpty className="text-[13px]">{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const itemLabel = option.label.trim() || '—';
                return (
                  <CommandItem
                    key={option.value}
                    value={[option.value, itemLabel, option.keywords].filter(Boolean).join(' ')}
                    title={itemLabel}
                    className="h-8 overflow-hidden text-[13px]"
                    onSelect={() => {
                      onValueChange(option.value);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        'h-4 w-4 shrink-0',
                        value === option.value ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    <SingleLineValue
                      title={itemLabel}
                      textClassName={option.inactive ? 'line-through' : undefined}
                    >
                      {itemLabel}
                    </SingleLineValue>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
