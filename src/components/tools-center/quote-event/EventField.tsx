import type { ReactNode } from 'react';

interface Props {
  label: string;
  children: ReactNode;
  className?: string;
}

export function EventField({ label, children, className = '' }: Props) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] tracking-wider text-muted-foreground mb-1">{label}</span>
      {children}
    </label>
  );
}
