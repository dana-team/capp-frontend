// Calls studio's API (RCS Studio, the app builder) with the console's token:
// studio checks it with capp-backend, so the user logs in only once. The
// browser calls studio's URL directly (getStudioUrl); studio allows the
// console's origin (its config console.url). Errors arrive as
// {"error": {"code", "message", ...details}} and become StudioApiError.
import { refreshedToken } from '@/api/client';
import { getStudioUrl } from '@/lib/config';
import { useAuthStore } from '@/store/auth';

export class StudioApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'StudioApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type ApiInit = RequestInit & { json?: unknown };

/** The absolute URL of a studio API path. */
export function studioUrl(path: string): string {
  return `${getStudioUrl()}${path}`;
}

/** Turns a failed response into a StudioApiError. */
export async function toApiError(res: Response): Promise<StudioApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const err = (body as { error?: Record<string, unknown> } | undefined)?.error;
  if (err && typeof err === 'object') {
    const { code, message, ...details } = err;
    return new StudioApiError(
      res.status,
      typeof code === 'string' ? code : `HTTP_${res.status}`,
      typeof message === 'string' ? message : res.statusText || `HTTP ${res.status}`,
      details,
    );
  }
  return new StudioApiError(res.status, `HTTP_${res.status}`, res.statusText || `HTTP ${res.status}`);
}

/**
 * Sends a request with the console's token. A 401 refreshes the token once
 * (as the console's own client does) and retries; when the session cannot be
 * refreshed the console logs out, which sends the user to log in.
 */
export async function studioFetch(path: string, init: ApiInit = {}, accept = 'application/json'): Promise<Response> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) {
    headers.set('content-type', 'application/json');
    rest.body = JSON.stringify(json);
  }
  if (!headers.has('accept')) headers.set('accept', accept);
  const once = (token: string) => {
    if (token) headers.set('authorization', `Bearer ${token}`);
    return fetch(studioUrl(path), { ...rest, headers });
  };
  let res = await once(useAuthStore.getState().token);
  if (res.status === 401) {
    res = await once(await refreshedToken());
    if (res.status === 401) useAuthStore.getState().logout();
  }
  if (!res.ok) throw await toApiError(res);
  return res;
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Calls studio's API as the logged-in user. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  return parse<T>(await studioFetch(path, init));
}

/** Like api, for an answer that is text (a file). */
export async function apiText(path: string, init: ApiInit = {}): Promise<string> {
  return (await studioFetch(path, init, '*/*')).text();
}
