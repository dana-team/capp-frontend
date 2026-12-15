// Client labels, as capp-backend has them: requests may set labels under the
// client prefixes only, an update without labels keeps the object's, and the
// namespaced lists take ?labelSelector=.
import { ApiError } from './desired';

export const CLIENT_LABEL_PREFIXES = ['studio.rcs.dana.io/'];

export type Labels = Record<string, string>;

const owned = (k: string) => CLIENT_LABEL_PREFIXES.some((p) => k.startsWith(p));

/** Throws 400 when a label is outside the client prefixes. */
export function checkLabels(want: unknown): void {
  if (want === undefined || want === null) return;
  if (typeof want !== 'object' || Array.isArray(want)) throw new ApiError(400, 'BAD_REQUEST', 'labels must be an object');
  for (const [k, v] of Object.entries(want)) {
    if (!owned(k)) throw new ApiError(400, 'BAD_REQUEST', `label ${k}: clients may only set labels under ${CLIENT_LABEL_PREFIXES.join(', ')}`);
    if (typeof v !== 'string') throw new ApiError(400, 'BAD_REQUEST', `label ${k}: the value must be a string`);
  }
}

/** The object's labels after a write: undefined `want` keeps them; otherwise the prefixed ones are replaced. */
export function applyLabels(current: Labels | undefined, want: Labels | undefined): Labels | undefined {
  if (!want) return current;
  const out: Labels = {};
  for (const [k, v] of Object.entries(current ?? {})) if (!owned(k)) out[k] = v;
  Object.assign(out, want);
  return Object.keys(out).length ? out : undefined;
}

/**
 * The ?labelSelector= of a list as a predicate, or undefined without one.
 * Supports what the console sends: `k=v`, `k==v`, `k!=v`, `k` and `!k`, joined by commas.
 */
export function selectorOf(query: URLSearchParams): ((labels?: Labels) => boolean) | undefined {
  const raw = query.get('labelSelector');
  if (raw === null || raw.trim() === '') return undefined;
  const tests = raw.split(',').map((part) => {
    const p = part.trim();
    const m = /^([^!=\s]+)\s*(==|=|!=)\s*([^=\s]*)$/.exec(p);
    if (m) {
      const [, k, op, v] = m;
      return op === '!=' ? (l: Labels) => l[k!] !== v : (l: Labels) => l[k!] === v;
    }
    if (/^![^!=\s]+$/.test(p)) return (l: Labels) => !(p.slice(1) in l);
    if (/^[^!=\s]+$/.test(p)) return (l: Labels) => p in l;
    throw new ApiError(400, 'BAD_REQUEST', `invalid labelSelector "${raw}"`);
  });
  return (labels) => tests.every((t) => t(labels ?? {}));
}
