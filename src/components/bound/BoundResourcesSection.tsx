import React from 'react'
import { CircleNotchIcon, LinkSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { SectionSheet } from '@/components/layout/DetailParts'
import { useBoundCapps } from '@/hooks/useBoundCapps'
import { BOUND_KIND_LABEL, BoundResourceKind } from '@/types/bound'
import { BoundResourcesTable, boundCount } from './BoundResourcesTable'

interface BoundResourcesSectionProps {
  kind: BoundResourceKind
  namespace: string
  name: string
}

/** Detail-page section listing the Capps and cfunc functions that use a Secret or ConfigMap. */
export const BoundResourcesSection: React.FC<BoundResourcesSectionProps> = ({ kind, namespace, name }) => {
  const { data, isPending, error } = useBoundCapps(kind, namespace, name)
  const label = BOUND_KIND_LABEL[kind]
  const total = boundCount(data)
  const capps = data?.boundCapps.length ?? 0
  const reloading = data?.toReload.length ?? 0

  return (
    <SectionSheet
      title={<><LinkSimpleIcon size={16} className="text-text-muted" /> Bound resources</>}
      aside={data ? `${total}` : undefined}
    >
      {isPending ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <CircleNotchIcon size={14} className="animate-spin" /> Looking for Capps and functions that use this {label}…
        </div>
      ) : error ? (
        <p className="flex items-center gap-2 text-sm text-danger">
          <WarningCircleIcon size={14} /> Could not load bound resources: {(error as Error).message}
        </p>
      ) : total === 0 ? (
        <p className="text-sm text-text-muted">No Capps or functions in this namespace use this {label}.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">
            {capps > 0 && (
              <>
                {reloading === 0
                  ? `Changing this ${label} rolls out none of its Capps.`
                  : reloading === capps
                    ? `Changing this ${label} rolls out ${capps === 1 ? 'its Capp' : `all ${capps} of its Capps`}.`
                    : `Changing this ${label} rolls out ${reloading} of its ${capps} Capps.`}{' '}
              </>
            )}
            It cannot be deleted while anything uses it.
          </p>
          <BoundResourcesTable kind={kind} namespace={namespace} bound={data} />
        </div>
      )}
    </SectionSheet>
  )
}
