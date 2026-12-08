declare global {
  interface Window {
    CAPP_BACKEND_URL?: string
    CAPP_GIT_SYSTEM_USER?: string
  }
}

/**
 * Returns the capp-backend base URL.
 * Resolution order:
 *   1. window.CAPP_BACKEND_URL  — injected at runtime by Caddy templates (production)
 *   2. import.meta.env.VITE_BACKEND_URL — set at build time via .env.local (optional)
 *   3. http://localhost:8080    — dev fallback
 */
export function getBackendUrl(): string {
  const runtimeUrl = window.CAPP_BACKEND_URL
  // Ignore the value if Caddy's template was never rendered (e.g. Vite dev
  // server serves public/config.js verbatim), which leaves the literal string
  // "{{env "BACKEND_URL"}}". Falling through prevents a truthy-but-invalid URL
  // from breaking the dev proxy.
  if (runtimeUrl && !runtimeUrl.startsWith('{{')) {
    return runtimeUrl
  }
  return (
    import.meta.env.VITE_BACKEND_URL ||
    'http://localhost:8080'
  )
}

/**
 * Returns the name of the system user that reads Function source repositories,
 * or undefined when none is configured. Resolved like the backend URL:
 * window.CAPP_GIT_SYSTEM_USER, then VITE_GIT_SYSTEM_USER.
 */
export function getGitSystemUser(): string | undefined {
  const runtimeUser = window.CAPP_GIT_SYSTEM_USER
  if (runtimeUser && !runtimeUser.startsWith('{{')) {
    return runtimeUser
  }
  return import.meta.env.VITE_GIT_SYSTEM_USER || undefined
}
