import React from 'react'
import { ArrowSquareOutIcon, BookOpenTextIcon } from '@phosphor-icons/react'
import { getDocumentationUrl, type DocumentationResource } from '@/lib/config'
import { buttonVariants } from '@/components/ui/button'

const LABELS: Record<DocumentationResource, string> = {
  capps: 'Capp documentation',
  functions: 'Function documentation',
  imageBuilds: 'ImageBuild documentation',
  studio: 'Studio documentation',
}

export const DocumentationLink: React.FC<{ resource: DocumentationResource }> = ({ resource }) => {
  const href = getDocumentationUrl(resource)
  if (!href) return null

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${LABELS[resource]} (opens in a new tab)`}
      className={buttonVariants({ variant: 'secondary' })}
    >
      <BookOpenTextIcon aria-hidden="true" />
      Docs
      <ArrowSquareOutIcon aria-hidden="true" />
    </a>
  )
}
