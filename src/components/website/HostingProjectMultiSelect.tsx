import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronsUpDown, X } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { fetchHostingProjects } from '@/lib/hostingUsageApi';
import type { HostingProjectRecord } from '@/lib/hostingUsageWarehouse';

export function HostingProjectMultiSelect({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<HostingProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchHostingProjects()
      .then((nextProjects) => {
        if (cancelled) return;
        setProjects(nextProjects);
        setError('');
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '無法讀取託管專案');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = useMemo(
    () => value.map((id) => projects.find((project) => project.id === id)).filter(Boolean) as HostingProjectRecord[],
    [projects, value],
  );

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className="w-full justify-between text-[13px] font-normal">
            {loading ? '載入託管專案…' : value.length > 0 ? `已選 ${value.length} 個託管專案` : '選擇 Vercel / Supabase 專案或 Resend 網域'}
            <ChevronsUpDown size={14} className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command>
            <CommandInput placeholder="搜尋託管專案…" />
            <CommandList>
              <CommandEmpty>沒有符合的託管專案。請先在用量管理同步。</CommandEmpty>
              <CommandGroup>
                {projects.map((project) => (
                  <CommandItem
                    key={project.id}
                    value={`${project.name} ${project.provider} ${project.externalId}`}
                    onSelect={() => toggle(project.id)}
                  >
                    <Check size={14} className={cn('mr-2', value.includes(project.id) ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    <span className="ml-2 text-[11px] text-muted-foreground">
                      {project.provider === 'supabase' ? 'Supabase' : project.provider === 'resend' ? 'Resend' : 'Vercel'}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((project) => (
            <span key={project.id} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[12px]">
              {project.name}
              <button type="button" onClick={() => toggle(project.id)} className="text-muted-foreground hover:text-foreground">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {error ? <p className="text-[12px] text-red-600">{error}</p> : null}
    </div>
  );
}
