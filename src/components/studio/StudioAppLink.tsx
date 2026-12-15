import React from 'react'
import { Link } from 'react-router-dom'
import { MagicWandIcon } from '@phosphor-icons/react'
import { getStudioUrl } from '@/lib/config'
import { studioAppOf, studioAppPath } from '@/lib/studioApp'

/**
 * On an object's detail page: a link to the Studio app the object belongs to.
 * Nothing when the object has no app label or Studio is off in this console.
 */
export const StudioAppLink: React.FC<{ namespace: string; labels?: Record<string, string> }> = ({ namespace, labels }) => {
  const app = studioAppOf(labels)
  if (!app || getStudioUrl() === '') return null
  return (
    <Link
      to={studioAppPath(namespace, app)}
      className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 px-2.5 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <MagicWandIcon size={12} aria-hidden="true" />
      Part of Studio app <span className="font-mono">{app}</span>
    </Link>
  )
}
