// The link between console objects and RCS Studio apps. Studio labels each
// object it publishes for an app (its Capp, functions and runtime Secret)
// with STUDIO_APP_LABEL; capp-backend lists them with ?labelSelector=.

export const STUDIO_APP_LABEL = 'studio.rcs.dana.io/app'

/** The Studio app an object belongs to, from its labels. */
export function studioAppOf(labels: Record<string, string> | undefined): string | undefined {
  return labels?.[STUDIO_APP_LABEL] || undefined
}

/** The label selector of an app's objects. */
export const studioAppSelector = (app: string): string => `${STUDIO_APP_LABEL}=${app}`

/** The console page of a Studio app. */
export const studioAppPath = (namespace: string, app: string): string =>
  `/studio/apps/${encodeURIComponent(namespace)}/${encodeURIComponent(app)}`

/** `?labelSelector=…`, or nothing without a selector. */
export const selectorQuery = (labelSelector?: string): string =>
  labelSelector ? `?labelSelector=${encodeURIComponent(labelSelector)}` : ''
