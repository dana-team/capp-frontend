import { useAuthStore } from '@/store/auth';
import { getBackendUrl } from '@/lib/config';
import { askToKeepDrift } from '@/store/driftPrompt';
import type { Drift } from '@/types/drift';

interface BackendErrorDetails {
  drift?: Drift;
}

/** `message` followed by the ID that finds the request in the backend's logs. */
export function withRequestId(message: string, requestId?: string): string {
  return requestId ? `${message} (Request ID: ${requestId})` : message;
}

/** The ID the backend sets on every response, also when the body is not its error envelope. */
export function requestIdOf(response: Response): string | undefined {
  return response.headers.get('X-Request-ID') ?? undefined;
}

export class BackendApiError extends Error {
  status: number;
  code?: string;
  details?: BackendErrorDetails;
  requestId?: string;

  /** The request ID is part of `message`, so every place that shows the message shows it. */
  constructor(message: string, status: number, code?: string, details?: BackendErrorDetails, requestId?: string) {
    super(withRequestId(message, requestId));
    this.name = 'BackendApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export function isAccessDenied(error: unknown): boolean {
  return error instanceof BackendApiError && error.status === 403;
}

interface BackendErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: BackendErrorDetails;
    requestId?: string;
  } | string;
  message?: string;
}

/** Reads a capp-backend error envelope, or a Prometheus `{ "error": "..." }` body. */
function readError(body: unknown, fallback: string): { message: string; code?: string; details?: BackendErrorDetails; requestId?: string } {
  if (!body || typeof body !== 'object') return { message: fallback };
  const record = body as BackendErrorBody;
  if (typeof record.error === 'string' && record.error.trim()) {
    return { message: record.error };
  }
  if (record.error && typeof record.error === 'object') {
    const message = record.error.message?.trim() ? record.error.message : fallback;
    const { code, details, requestId } = record.error;
    return { message, code, details, requestId };
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return { message: record.message };
  }
  return { message: fallback };
}

const HTTP_STATUS_UNAUTHORIZED = 401
const API_ERROR_UNAUTHORIZED = 'UNAUTHORIZED'

let isRefreshing = false
let refreshQueue: Array<{ resolve: (token: string) => void; reject: (err: Error) => void }> = []

async function doRefresh(): Promise<string> {
  const { refreshToken, updateTokens, logout } = useAuthStore.getState()
  if (!refreshToken) {
    logout()
    throw new BackendApiError('Session expired. Please sign in again.', HTTP_STATUS_UNAUTHORIZED, API_ERROR_UNAUTHORIZED)
  }
  const backendUrl = getBackendUrl()
  const base = import.meta.env.DEV ? '' : backendUrl.replace(/\/$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(import.meta.env.DEV
      ? { 'X-Backend-Url': backendUrl.replace(/\/$/, '') }
      : {}),
  }
  const res = await fetch(`${base}/api/v1/auth/refresh`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ refreshToken }),
  })
  if (!res.ok) {
    logout()
    throw new BackendApiError('Session expired. Please sign in again.', res.status, API_ERROR_UNAUTHORIZED)
  }
  const pair = await res.json() as { accessToken: string; refreshToken: string }
  updateTokens(pair.accessToken, pair.refreshToken)
  return pair.accessToken
}

/**
 * Waits for the token refresh in flight, or starts one. When the session
 * cannot be refreshed, logs out and throws. Also used by the Studio section,
 * whose API takes the same token.
 */
export function refreshedToken(): Promise<string> {
  if (isRefreshing) {
    return new Promise<string>((resolve, reject) => {
      refreshQueue.push({ resolve, reject })
    })
  }
  isRefreshing = true
  return doRefresh()
    .then((t) => {
      refreshQueue.forEach((p) => p.resolve(t))
      refreshQueue = []
      return t
    })
    .catch((e: Error) => {
      refreshQueue.forEach((p) => p.reject(e))
      refreshQueue = []
      throw e
    })
    .finally(() => {
      isRefreshing = false
    })
}

/** The error a failed response stands for. `fallback` is used when its body has no message. */
export async function errorFrom(
  response: Response,
  fallback = `HTTP ${response.status}: ${response.statusText}`
): Promise<BackendApiError> {
  let parsed: ReturnType<typeof readError> = { message: fallback }
  try {
    parsed = readError(await response.json(), fallback)
  } catch {
    // ignore JSON parse errors
  }
  // The body's copy covers a backend on another origin that does not expose the header.
  const requestId = requestIdOf(response) ?? parsed.requestId
  return new BackendApiError(parsed.message, response.status, parsed.code, parsed.details, requestId)
}

/**
 * Sends a request to the capp-backend and returns the response once it is
 * known to be successful; a 401 refreshes the token and retries once, and
 * any other failure throws a BackendApiError. The body is left unread, so
 * a streamed response (the Capp log stream) can be read as it arrives.
 *
 * In dev mode Vite proxies /api paths to the backend (see vite.config.ts),
 * so the explicit backendUrl from config is only needed in production.
 * The Authorization header always carries the stored Bearer token so that
 * Kubernetes RBAC is enforced per-user in passthrough auth mode.
 */
export async function backendFetch(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const { token } = useAuthStore.getState();
  const backendUrl = getBackendUrl();

  const base = import.meta.env.DEV ? '' : backendUrl.replace(/\/$/, '');
  const url = `${base}${path}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    // In dev mode, tell the Vite proxy where to forward the request.
    ...(import.meta.env.DEV
      ? { 'X-Backend-Url': backendUrl.replace(/\/$/, '') }
      : {}),
    ...((options.headers as Record<string, string>) ?? {}),
  };

  let response = await fetch(url, { ...options, headers });

  if (response.status === HTTP_STATUS_UNAUTHORIZED) {
    const newToken = await refreshedToken()
    // Retry the original request with the new token
    response = await fetch(url, { ...options, headers: { ...headers, Authorization: `Bearer ${newToken}` } })
  }

  if (!response.ok) {
    throw await errorFrom(response)
  }
  return response
}

/** The drift an update was refused for, if that is why it failed. */
function refusedDrift(error: unknown): Drift | undefined {
  return error instanceof BackendApiError && error.code === 'DRIFT_DETECTED' ? error.details?.drift : undefined
}

/** How often an update asks again when the object keeps changing while the question is open. */
const MAX_DRIFT_QUESTIONS = 3

/** `path` with the query parameters that are set added to it. */
function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) query.set(key, value)
  }
  return `${path}${path.includes('?') ? '&' : '?'}${query}`
}

/**
 * Sends an update. When the object was changed outside the console, asks whether to keep
 * those changes and repeats the update. There is no choice to discard them: a form sends every
 * field it shows, filled from the live object.
 *
 * The repeat names the drift that was shown, so the backend keeps only those changes: when the
 * object changed again while the question was open, it answers 409 again and the question is
 * asked again with the new differences.
 */
async function updateFetch(path: string, options: RequestInit): Promise<Response> {
  let target = path
  for (let asked = 0; ; asked++) {
    try {
      return await backendFetch(target, options)
    } catch (error) {
      const drift = refusedDrift(error)
      if (!drift || asked === MAX_DRIFT_QUESTIONS) throw error
      if (!(await askToKeepDrift(drift))) {
        throw new BackendApiError('Not saved: this was changed outside the console.', 409, 'DRIFT_DETECTED', { drift })
      }
      target = withQuery(path, {
        onDrift: 'accept',
        liveVersion: drift.liveVersion,
        generation: drift.generation?.toString(),
      })
    }
  }
}

const UPDATE_METHODS = ['PUT', 'PATCH', 'DELETE']

/** Sends a request to the capp-backend and decodes the JSON answer (see backendFetch and updateFetch). */
export async function backendClient<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const send = UPDATE_METHODS.includes(options.method ?? 'GET') ? updateFetch : backendFetch
  const response = await send(path, options)
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

// Alias kept for any code that still imports k8sClient / K8sApiError.
export const k8sClient = backendClient;
export { BackendApiError as K8sApiError };

/** Defaults to the selected cluster. Queries pass theirs, as it can change before they run. */
export function clusterBase(cluster = useAuthStore.getState().cluster): string {
  return `/api/v1/clusters/${encodeURIComponent(cluster)}`;
}
