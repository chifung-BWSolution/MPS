import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * React.lazy only accepts a default export. This loads one named component
 * from a module so the rest of that module stays out of the current page.
 */
export function lazyNamed<M, K extends keyof M>(
  loader: () => Promise<M>,
  exportName: K & (M[K] extends ComponentType<any> ? K : never),
): LazyExoticComponent<Extract<M[K], ComponentType<any>>> {
  return lazy(() =>
    loader().then((module) => ({
      default: module[exportName] as Extract<M[K], ComponentType<any>>,
    })),
  );
}
