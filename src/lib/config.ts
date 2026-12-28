declare global {
  interface Window {
    CAPP_BACKEND_URL?: string
    CAPP_GIT_SYSTEM_USER?: string
    CAPP_STUDIO_URL?: string
    CAPP_DOCS_URLS?: {
      capps?: string
      functions?: string
      imageBuilds?: string
      studio?: string
    }
  }
}

/** A Caddy template value, or undefined when Caddy did not render it (Vite dev server). */
function rendered(value: string | undefined): string | undefined {
  return value && !value.startsWith('{{') ? value : undefined
}

/**
 * Studio's URL (RCS Studio, the app builder), or "" when the console has no
 * studio: then the Studio section is hidden.
 *   1. window.CAPP_STUDIO_URL — injected at runtime by Caddy templates (production)
 *   2. import.meta.env.VITE_STUDIO_URL — for development (npm run dev:mock sets it)
 */
export function getStudioUrl(): string {
  return (rendered(window.CAPP_STUDIO_URL) ?? import.meta.env.VITE_STUDIO_URL ?? '').replace(/\/+$/, '')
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

export type DocumentationResource = 'capps' | 'functions' | 'imageBuilds' | 'studio'

const DEV_DOCUMENTATION_URLS: Record<DocumentationResource, string> = {
  capps: 'https://github.com/dana-team/capp-frontend/blob/main/docs/workflows.md#3-creating-a-capp',
  functions: 'https://github.com/dana-team/capp-backend/blob/main/README.md#functions',
  imageBuilds: 'https://github.com/dana-team/capp-frontend/blob/main/README.md#configure-and-inspect-imagebuilds',
  studio: 'https://github.com/dana-team/capp-frontend/blob/main/README.md#studio',
}

/** Returns an explicitly configured external docs URL, or empty when disabled. */
export function getDocumentationUrl(resource: DocumentationResource): string {
  const viteKey = {
    capps: import.meta.env.VITE_CAPP_DOCS_URL,
    functions: import.meta.env.VITE_FUNCTION_DOCS_URL,
    imageBuilds: import.meta.env.VITE_IMAGEBUILDS_DOCS_URL,
    studio: import.meta.env.VITE_STUDIO_DOCS_URL,
  }[resource]
  const value = rendered(window.CAPP_DOCS_URLS?.[resource]) ?? viteKey ?? (import.meta.env.DEV ? DEV_DOCUMENTATION_URLS[resource] : '')
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : ''
  } catch {
    return ''
  }
}
