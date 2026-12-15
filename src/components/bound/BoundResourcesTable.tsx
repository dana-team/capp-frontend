import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowsClockwiseIcon, CubeIcon, LightningIcon } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { BOUND_KIND_LABEL, BoundCappsResponse, BoundResourceKind } from '@/types/bound'
import { NO_ROLLOUT_HINT, sortBound } from './BoundCappList'

type BoundRow =
  | { type: 'capp'; name: string; reloads: boolean }
  | { type: 'function'; name: string }

/** Capps (rolling out first), then functions, each by name. */
export function boundRows(bound: BoundCappsResponse): BoundRow[] {
  return [
    ...sortBound(bound).map((c) => ({ type: 'capp' as const, ...c })),
    ...[...(bound.boundFunctions ?? [])]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ type: 'function' as const, name })),
  ]
}

export const boundCount = (bound?: BoundCappsResponse) =>
  (bound?.boundCapps.length ?? 0) + (bound?.boundFunctions?.length ?? 0)

const TYPE = {
  capp: { label: 'Capp', Icon: CubeIcon, path: 'capps' },
  function: { label: 'Function', Icon: LightningIcon, path: 'functions' },
} as const

/** An "On change" value that explains itself on hover or keyboard focus. */
const Hint: React.FC<{ text: string; children: React.ReactNode }> = ({ text, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        className="inline-flex cursor-help rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent side="top">{text}</TooltipContent>
  </Tooltip>
)

interface BoundResourcesTableProps {
  kind: BoundResourceKind
  namespace: string
  bound: BoundCappsResponse
  /** Hide the rollout column, e.g. when deleting, where rollouts do not apply. */
  hideRollout?: boolean
  /** Opens links in a new tab so an open dialog survives. */
  newTab?: boolean
}

/** The Capps and cfunc functions that use a Secret or ConfigMap, with their type. */
export const BoundResourcesTable: React.FC<BoundResourcesTableProps> = ({
  kind, namespace, bound, hideRollout, newTab,
}) => (
  <div className="overflow-hidden rounded-lg border border-border-subtle">
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          {!hideRollout && <TableHead className="text-right">On change</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {boundRows(bound).map((row) => {
          const { label, Icon, path } = TYPE[row.type]
          return (
            <TableRow key={`${row.type}/${row.name}`}>
              <TableCell className="py-2">
                <Link
                  to={`/${path}/${encodeURIComponent(namespace)}/${encodeURIComponent(row.name)}`}
                  {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className="flex min-w-0 items-center gap-2 font-mono text-sm text-text hover:text-primary hover:underline"
                >
                  <Icon size={14} weight="duotone" className="shrink-0 text-text-muted" />
                  <span className="truncate">{row.name}</span>
                </Link>
              </TableCell>
              <TableCell className="py-2">
                <Badge variant={row.type === 'capp' ? 'secondary' : 'info'}>{label}</Badge>
              </TableCell>
              {!hideRollout && (
                <TableCell className="py-2 text-right">
                  {row.type === 'function' ? (
                    <Hint text={`Functions are not rolled out. A pod loads the ${BOUND_KIND_LABEL[kind]} when it takes the function, so only new pods get the change.`}>
                      <span className="px-1 text-text-muted">—</span>
                    </Hint>
                  ) : row.reloads ? (
                    <Hint text={`Changing this ${BOUND_KIND_LABEL[kind]} starts a new revision of this Capp, which picks up the new data.`}>
                      <Badge variant="warning" className="gap-1">
                        <ArrowsClockwiseIcon size={12} /> Rolls out
                      </Badge>
                    </Hint>
                  ) : (
                    <Hint text={NO_ROLLOUT_HINT[kind]}>
                      <Badge variant="default">No rollout</Badge>
                    </Hint>
                  )}
                </TableCell>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  </div>
)
