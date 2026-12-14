import type { ElementType } from 'react';
import { cn } from '@/lib/utils';

/**
 * Red asterisk for a required field title.
 * The colour is set by `.req-asterisk` so it stays red in classic and modern,
 * including when the surrounding label uses muted text.
 */
export function RequiredMark({ className }: { className?: string }) {
  return (
    <span className={cn('req-asterisk', className)} aria-hidden="true">
      *
    </span>
  );
}

/** Strip a trailing " *" from a label string and report whether it was required. */
export function splitRequiredLabel(label: string): { text: string; required: boolean } {
  const match = /^(.*\S)\s*\*$/.exec(label.trim());
  if (!match) return { text: label, required: false };
  return { text: match[1], required: true };
}

export function FieldTitle({
  children,
  required = false,
  className,
  as,
}: {
  children: string;
  required?: boolean;
  className?: string;
  as?: ElementType;
}) {
  const Tag = as ?? 'span';
  const split = splitRequiredLabel(children);
  const showMark = required || split.required;
  return (
    <Tag className={className}>
      {split.text}
      {showMark ? <RequiredMark /> : null}
    </Tag>
  );
}
