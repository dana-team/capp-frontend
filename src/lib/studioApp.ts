// The link between console objects and RCS Studio apps. Studio labels each
// object it publishes for an app (its Capp, functions and runtime Secret)
// with STUDIO_APP_LABEL; capp-backend lists them with ?filter=labels.<key>=<value>,
// the one filter convention of its list endpoints.

export const STUDIO_APP_LABEL = 'studio.rcs.dana.io/app'

/** The Studio app an object belongs to, from its labels. */
export function studioAppOf(labels: Record<string, string> | undefined): string | undefined {
  return labels?.[STUDIO_APP_LABEL] || undefined
}

/** The list filter of an app's objects: its label equal to the app. */
export const studioAppFilter = (app: string): string => `labels.${STUDIO_APP_LABEL}=${app}`

/** The console page of a Studio app. */
export const studioAppPath = (namespace: string, app: string): string =>
  `/studio/apps/${encodeURIComponent(namespace)}/${encodeURIComponent(app)}`

/** `?filter=…`, one parameter per `<field>=<value>` (an object must meet all), or nothing without a filter. */
export const filterQuery = (filter?: string | string[]): string => {
  const filters = (Array.isArray(filter) ? filter : [filter]).filter((f): f is string => Boolean(f))
  return filters.length ? `?${filters.map((f) => `filter=${encodeURIComponent(f)}`).join('&')}` : ''
}
