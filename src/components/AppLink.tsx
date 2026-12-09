import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { resolveRoute, useApp } from '@/context/AppContext';
import { buildSameOriginHref, isModifiedClick } from '@/lib/appNavigation';
import { cn } from '@/lib/utils';

export type AppLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  module: string;
  subModule?: string;
  /** 已編碼的 hash query，例如 `from=marketing` 或 `name=...&returnTo=%23finance%2Fdue-soon`。 */
  query?: string;
};

/** In-app hash link. Regular click stays in this tab; Ctrl/Cmd/middle click uses the browser. */
export const AppLink = forwardRef<HTMLAnchorElement, AppLinkProps>(function AppLink(
  { module, subModule, query, className, onClick, children, ...rest },
  ref,
) {
  const { navigateTo } = useApp();
  const resolved = resolveRoute(module, subModule);
  const params = query?.trim().replace(/^[?#]+/, '') ?? '';
  const hash = params ? `${resolved.module}/${resolved.subModule}?${params}` : `${resolved.module}/${resolved.subModule}`;
  const href = buildSameOriginHref(hash);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || isModifiedClick(event)) return;
    event.preventDefault();
    navigateTo(module, subModule, params || undefined);
  };

  return (
    <a
      ref={ref}
      href={href}
      onClick={handleClick}
      className={cn(className)}
      {...rest}
    >
      {children}
    </a>
  );
});
