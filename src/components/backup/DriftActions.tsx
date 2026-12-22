import React, { useState } from 'react'
import {
  ArrowCounterClockwiseIcon, CheckIcon, CircleNotchIcon, DatabaseIcon, WarningCircleIcon, WarningIcon,
} from '@phosphor-icons/react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { DataTable, rowCls } from '@/components/layout/DetailParts'
import { BackendApiError } from '@/api/client'
import type { DriftAction, DriftKind } from '@/api/drift'
import { useResolveDrift } from '@/hooks/useDrift'
import type { Drift } from '@/types/drift'
import { fieldLabel } from '@/utils/backup'
import { relativeTime, formatTimestamp } from '@/utils/time'

interface DriftTarget {
  kind: DriftKind
  namespace: string
  name: string
}

const NOUN: Record<DriftKind, string> = { capps: 'Capp', configmaps: 'ConfigMap', secrets: 'Secret', imagebuilds: 'ImageBuild' }

/** What each choice does, said before it is made. */
const CONSEQUENCE: Record<DriftAction, Record<DriftKind, string>> = {
  revert: {
    capps: 'The Capp is changed back to its backup, which rolls out a new revision.',
    configmaps: 'The ConfigMap is changed back to its backup. Capps that roll out on its changes are restarted.',
    secrets: 'The Secret is changed back to its backup. Capps that roll out on its changes are restarted.',
    imagebuilds: 'The ImageBuild configuration is changed back to its backup.',
  },
  accept: {
    capps: 'The cluster is left as it is, and becomes the new backup.',
    configmaps: 'The cluster is left as it is, and becomes the new backup.',
    secrets: 'The cluster is left as it is, and becomes the new backup.',
    imagebuilds: 'The cluster is left as it is, and becomes the new backup.',
  },
}

const ACTION_LABEL: Record<DriftAction, string> = { revert: 'Restore backup', accept: 'Keep cluster version' }

/** "One field" or "3 fields", for a sentence about how many differ. */
export const fieldCount = (drift: Drift): string => {
  const n = drift.fields?.length ?? 0
  return n === 1 ? 'One field' : `${n} fields`
}

/** A failed revert or accept, as the user reads it. */
function failure(e: unknown): string {
  if (e instanceof BackendApiError && e.code === 'DRIFT_DETECTED') {
    return 'It changed again in the meantime. The current difference is shown; decide again.'
  }
  return (e as Error).message
}

const Muted: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="italic text-text-muted">{children}</span>
)

const Code: React.FC<{ value: unknown }> = ({ value }) => (
  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-sm">
    {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
  </pre>
)

/** Entries of `list` that `other` does not have. Lists differ as a whole when their lengths do. */
function onlyIn(list: unknown[], other: unknown[]): unknown[] {
  const others = new Set(other.map((v) => JSON.stringify(v)))
  return list.filter((v) => !others.has(JSON.stringify(v)))
}

const Value: React.FC<{ value: unknown; other: unknown; hidden: boolean }> = ({ value, other, hidden }) => {
  if (hidden) return <Muted>hidden</Muted>
  if (value === undefined) return <Muted>not set</Muted>
  if (!Array.isArray(value) || !Array.isArray(other)) return <Code value={value} />
  // Show what differs, not the whole list.
  const own = onlyIn(value, other)
  const same = value.length - own.length
  return (
    <div className="flex flex-col gap-1">
      {own.map((entry, i) => <Code key={i} value={entry} />)}
      {own.length === 0 && (
        <Muted>
          {same === 0 ? 'empty' : onlyIn(other, value).length === 0 ? 'same entries, other order' : `only the ${same} that match`}
        </Muted>
      )}
      {own.length > 0 && same > 0 && <Muted>and {same} more that match</Muted>}
    </div>
  )
}

interface DriftDialogProps extends DriftTarget {
  open: boolean
  onOpenChange: (open: boolean) => void
  drift: Drift
}

/**
 * Shows how an object differs from its backup and lets the user decide: restore the backup, or keep
 * what is in the cluster. The choice is confirmed in place, before anything is sent.
 */
export const DriftDialog: React.FC<DriftDialogProps> = ({ open, onOpenChange, kind, namespace, name, drift }) => {
  const { mutateAsync, isPending } = useResolveDrift(kind)
  const [confirming, setConfirming] = useState<DriftAction | null>(null)
  const [error, setError] = useState<string | null>(null)

  const dismiss = () => {
    setConfirming(null)
    setError(null)
    onOpenChange(false)
  }

  const close = (value: boolean) => {
    if (value) onOpenChange(true)
    else if (!isPending) dismiss()
  }

  const run = async (action: DriftAction) => {
    setError(null)
    try {
      await mutateAsync({ action, namespace, name, drift })
      dismiss()
    } catch (e) {
      setConfirming(null)
      setError(failure(e))
    }
  }

  const ask = (action: DriftAction) => () => {
    setError(null)
    setConfirming(action)
  }

  const fields = drift.fields ?? []
  const secret = kind === 'secrets'

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="gap-5 rounded-[10px] shadow-[0_24px_70px_-20px_hsl(var(--text)/0.5)] sm:max-w-4xl">
        <DialogHeader className="gap-1.5 border-b border-border-subtle pb-4 pr-6">
          <DialogTitle>Differs from backup</DialogTitle>
          <DialogDescription>
            {fieldCount(drift)} of <span className="font-mono font-medium text-text">{name}</span> in the cluster
            {fields.length === 1 ? ' differs' : ' differ'} from the backup
            {drift.updatedAt && (
              <span title={formatTimestamp(drift.updatedAt)}>
                {' '}taken {relativeTime(drift.updatedAt)}{drift.updatedBy && ` by ${drift.updatedBy}`}
              </span>
            )}
            : changed outside the console, or a change that could not be backed up. Choose which version to keep.
            {secret && ' Secret values are never shown.'}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <WarningCircleIcon className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DataTable head={['Field', 'Backup', 'Live state']} className="max-h-[50vh] overflow-auto">
          {fields.map((f) => (
            <tr key={f.path} className={rowCls}>
              <td className="w-[30%] break-words px-3 py-2 align-top font-mono text-sm text-text" title={f.path}>
                {fieldLabel(f.path)}
              </td>
              <td className="w-[35%] px-3 py-2 align-top text-text-secondary">
                <Value value={f.desired} other={f.live} hidden={secret} />
              </td>
              <td className="w-[35%] px-3 py-2 align-top text-text">
                <Value value={f.live} other={f.desired} hidden={secret} />
              </td>
            </tr>
          ))}
        </DataTable>

        {confirming && (
          <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-text">
            {CONSEQUENCE[confirming][kind]}
            {confirming === 'accept' && ' The current backup is replaced and cannot be restored.'}
          </div>
        )}

        <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
          {confirming ? (
            <>
              <Button variant="outline" onClick={() => setConfirming(null)} disabled={isPending}>
                Back
              </Button>
              <Button
                className="min-w-36"
                aria-label={confirming === 'accept' ? 'Keep cluster version' : 'Restore backup'}
                onClick={() => void run(confirming)}
                disabled={isPending}
              >
                {isPending && <CircleNotchIcon size={14} className="mr-1.5 animate-spin" />}
                <span className="text-primary-foreground">{confirming === 'accept' ? 'Keep cluster version' : 'Restore backup'}</span>
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button variant="secondary" onClick={ask('accept')}>
                <CheckIcon size={14} className="mr-1.5" /> {ACTION_LABEL.accept}
              </Button>
              <Button variant="secondary" onClick={ask('revert')}>
                <ArrowCounterClockwiseIcon size={14} className="mr-1.5" /> {ACTION_LABEL.revert}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Opens the DriftDialog of an object whose cluster version differs from its backup. */
export const ReviewDriftButton: React.FC<DriftTarget & { drift: Drift }> = (props) => {
  const [open, setOpen] = useState(false)
  const n = props.drift.fields?.length ?? 0
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="border-warning/50 text-warning hover:border-warning"
        title={`${fieldCount(props.drift)} in the cluster ${n === 1 ? 'differs' : 'differ'} from the backup`}
        onClick={() => setOpen(true)}
      >
        <WarningIcon size={14} className="mr-1.5" /> Review drift
        {n > 0 && <span className="rounded-sm bg-warning/15 px-1.5 text-xs tabular-nums">{n}</span>}
      </Button>
      <DriftDialog {...props} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** Backs up an object that has no backup yet, with no further question. */
const BackUpNowButton: React.FC<DriftTarget & { drift: Drift }> = ({ kind, namespace, name, drift }) => {
  const { mutateAsync, isPending } = useResolveDrift(kind)
  const [error, setError] = useState<string | null>(null)

  const backUp = async () => {
    setError(null)
    try {
      await mutateAsync({ action: 'accept', namespace, name, drift })
    } catch (e) {
      setError(failure(e))
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void backUp()}
        disabled={isPending}
        title={`There is no backup of this ${NOUN[kind]} yet. It gets one the next time it is saved, or now.`}
      >
        {isPending
          ? <CircleNotchIcon size={14} className="mr-1.5 animate-spin" />
          : <DatabaseIcon size={14} className="mr-1.5" />}
        Back up now
      </Button>
      <AlertDialog open={error !== null} onOpenChange={(open) => { if (!open) setError(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Could not back up</AlertDialogTitle>
            <AlertDialogDescription>{error}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/**
 * The backup action a detail page's header offers, if any: "Review drift" when the cluster differs
 * from the backup, "Back up now" when there is no backup yet.
 */
export const DriftActions: React.FC<DriftTarget & { drift?: Drift }> = ({ drift, ...target }) => {
  if (drift?.state === 'changed') return <ReviewDriftButton {...target} drift={drift} />
  if (drift?.state === 'unmanaged') return <BackUpNowButton {...target} drift={drift} />
  return null
}
