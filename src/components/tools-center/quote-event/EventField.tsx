import type { ReactNode } from 'react';
import { RequiredMark } from '@/components/ui/required-mark';

interface Props {
  label: string;
  children: ReactNode;
  className?: string;
  required?: boolean;
}

export function EventField({ label, children, className = '', required = false }: Props) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] tracking-wider text-muted-foreground mb-1">
        {label}
        {required ? <RequiredMark /> : null}
      </span>
      {children}
    </label>
  );
}
