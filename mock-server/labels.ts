// Client labels, as capp-backend has them: requests may set labels under the
// client prefixes only, an update without labels keeps the object's, and the
// namespaced lists take ?filter=labels.<key>=<value>.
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

const LABELS_FIELD = 'labels.';

/**
 * The ?filter= of a list as a predicate, or undefined without one, as
 * capp-backend reads it: each value is `<field>=<value>`, an exact match, the
 * parameter repeats, and an object must meet them all. These lists filter on
 * labels only (`labels.<key>=<value>`); any other field is refused with 400.
 */
export function filterOf(query: URLSearchParams): ((labels?: Labels) => boolean) | undefined {
  const raws = query.getAll('filter');
  if (raws.length === 0) return undefined;
  const want: Labels = {};
  for (const raw of raws) {
    const eq = raw.indexOf('=');
    const field = eq < 0 ? '' : raw.slice(0, eq);
    const value = raw.slice(eq + 1);
    const bad = (why: string) => new ApiError(400, 'BAD_REQUEST', `invalid filter "${raw}": ${why}`);
    if (!field) throw bad('want "<field>=<value>"');
    if (!field.startsWith(LABELS_FIELD) || field === LABELS_FIELD) throw bad(`this list cannot filter on "${field}"; it filters on labels.<key>`);
    const key = field.slice(LABELS_FIELD.length);
    if (key in want && want[key] !== value) throw bad(`"${key}" is filtered on twice`);
    want[key] = value;
  }
  return (labels) => Object.entries(want).every(([k, v]) => labels?.[k] === v);
}
