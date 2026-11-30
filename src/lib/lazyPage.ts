import { lazy, type ComponentType } from 'react';

type Loader = () => Promise<Record<string, unknown>>;

const loaders: Loader[] = [];

/** A route page as its own chunk: `page(() => import('@/pages/X'), 'X')` for a named export. */
export function page<P extends object>(load: Loader, exportName: string) {
  loaders.push(load);
  return lazy(() =>
    load().then((m) => ({ default: m[exportName] as ComponentType<P> })),
  );
}

/**
 * Fetches every page chunk in the background, one per idle slot, so the main thread is
 * never blocked by parsing and navigation finds its chunk already loaded.
 */
export function prefetchPages(): void {
  const idle = (fn: () => void) =>
    typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(fn, { timeout: 4000 })
      : window.setTimeout(fn, 300);
  const queue = [...loaders];
  const next = () => {
    const load = queue.shift();
    if (!load) return;
    load().catch(() => undefined).finally(() => idle(next));
  };
  window.setTimeout(() => idle(next), 2000);
}
