import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * One line of menu/select text inside a fixed-height field.
 * Short text sits in the center of the field. Long text keeps the beginning,
 * ends with an ellipsis, and the full string is on the hover tooltip.
 */
export function SingleLineValue({
  children,
  title,
  className,
  textClassName,
}: {
  children: ReactNode;
  title?: string;
  className?: string;
  textClassName?: string;
}) {
  const fromChild = typeof children === 'string' || typeof children === 'number'
    ? String(children).replace(/\s+/g, ' ').trim()
    : '';
  const label = (title ?? fromChild).trim();

  return (
    <span
      title={label || undefined}
      className={cn('flex min-w-0 flex-1 items-center justify-center overflow-hidden', className)}
    >
      <span className={cn('pointer-events-none block w-max max-w-full truncate', textClassName)}>
        {children}
      </span>
    </span>
  );
}

export function rememberFullLabel(
  node: HTMLElement,
  existingTitle?: string,
) {
  if (existingTitle) return;
  const label = node.innerText.replace(/\s+/g, ' ').trim();
  if (label) node.title = label;
}

export function withFullLabelOnHover<T extends HTMLElement>(
  title: string | undefined,
  onPointerEnter?: (event: ReactPointerEvent<T>) => void,
) {
  return (event: ReactPointerEvent<T>) => {
    onPointerEnter?.(event);
    rememberFullLabel(event.currentTarget, title);
  };
}
