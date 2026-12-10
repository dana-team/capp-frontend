// Where to go after logging in. A page that needs a login sends the user to
// /login?return=<path>; the path is kept in sessionStorage, so it survives
// an OAuth round trip (the OpenShift login leaves the console and comes back
// to /login?code=…), and is used once.
const KEY = 'rcs_login_return';

/**
 * A same-origin path, or undefined. Anything a browser would resolve to
 * another origin (absolute URLs, "//host", "/\host", control characters) is
 * refused, and so is /login itself.
 */
export function safeReturn(value: string | null | undefined): string | undefined {
  if (!value || !value.startsWith('/') || /[\x00-\x1f\x7f\\]/.test(value)) return undefined;
  const base = 'http://console.invalid';
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return undefined;
  }
  if (url.origin !== base || url.pathname === '/login') return undefined;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The login page for a path to come back to. */
export function loginPathFor(path: string): string {
  const back = safeReturn(path);
  return back && back !== '/' ? `/login?return=${encodeURIComponent(back)}` : '/login';
}

/** Keeps ?return= of the login page; a plain /login visit forgets an old one. */
export function rememberReturn(params: URLSearchParams): void {
  try {
    const back = safeReturn(params.get('return'));
    if (back) sessionStorage.setItem(KEY, back);
    else if (!params.get('code')) sessionStorage.removeItem(KEY);
  } catch {
    /* sessionStorage unavailable: the user lands on the default page */
  }
}

/** The remembered path, once. */
export function takeReturn(): string | undefined {
  try {
    const back = safeReturn(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return back;
  } catch {
    return undefined;
  }
}
