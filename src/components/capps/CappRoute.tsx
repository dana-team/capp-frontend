import React from 'react'
import { Badge } from '@/components/ui/badge'
import { CappResponse } from '@/types/capp'

/** Strips the scheme so the tile shows the host, as it does for a custom hostname. */
const hostOf = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

/**
 * The Route tile's value. A custom hostname comes first; without one, the
 * default route Knative gives every Capp (status.defaultUrl) is shown instead,
 * labelled so it is not mistaken for a hostname someone set.
 */
export const CappRoute: React.FC<{ capp: Pick<CappResponse, 'routeSpec' | 'status'> }> = ({ capp }) => {
  const hostname = capp.routeSpec?.hostname
  const defaultUrl = capp.status?.defaultUrl
  const linkCls = 'block truncate text-sm font-medium text-accent hover:underline'

  if (hostname) {
    return (
      <div className="mt-3 min-w-0">
        <a
          href={`http${capp.routeSpec?.tlsEnabled ? 's' : ''}://${hostname}`}
          target="_blank"
          rel="noopener noreferrer"
          className={linkCls}
        >
          {hostname}
        </a>
        <div className="mt-2">
          {capp.routeSpec?.tlsEnabled
            ? <Badge variant="success">TLS enabled</Badge>
            : <Badge variant="default">TLS disabled</Badge>}
        </div>
      </div>
    )
  }

  if (defaultUrl) {
    return (
      <div className="mt-3 min-w-0">
        <a
          href={defaultUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={defaultUrl}
          className={linkCls}
        >
          {hostOf(defaultUrl)}
        </a>
        <div className="mt-2">
          <Badge variant="default" title="Knative's default URL for this Capp. Set a hostname for a custom one.">Default route</Badge>
        </div>
      </div>
    )
  }

  // An older backend, or Knative has not reported a URL yet.
  return (
    <div className="mt-3 min-w-0">
      <span className="text-sm text-text-muted">No hostname</span>
      {capp.routeSpec && <div className="mt-2"><Badge variant="default">TLS disabled</Badge></div>}
    </div>
  )
}
