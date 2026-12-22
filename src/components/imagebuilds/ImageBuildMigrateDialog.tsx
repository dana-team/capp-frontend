import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CircleNotchIcon } from '@phosphor-icons/react'
import { migrateImageBuild, type MigrateImageBuildResponse } from '@/api/imagebuilds'
import { getBackendUrl } from '@/lib/config'
import { useClusters } from '@/hooks/useClusters'
import { useNamespacesForCluster } from '@/hooks/useNamespaces'
import { useAuthStore } from '@/store/auth'
import { useNamespaceContext } from '@/context/NamespaceContext'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { SimpleSelect } from '@/components/ui/select'
import { WarningBanner } from '@/components/capps/WarningBanner'
import { isAccessDenied } from '@/api/client'
import { cn } from '@/lib/utils'

interface ImageBuildMigrateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  cluster: string
  namespace: string
  name: string
}

export function ImageBuildMigrateDialog({ open, onOpenChange, cluster, namespace, name }: ImageBuildMigrateDialogProps) {
  const navigate = useNavigate()
  const currentCluster = useAuthStore((state) => state.cluster)
  const { setSelectedNamespace } = useNamespaceContext()
  const queryClient = useQueryClient()
  const backend = getBackendUrl()
  const { data: clusters } = useClusters()

  const [targetCluster, setTargetCluster] = useState('')
  const [targetNamespace, setTargetNamespace] = useState('')
  const [deleteSource, setDeleteSource] = useState(false)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<MigrateImageBuildResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { data: namespaces, isLoading: namespacesLoading, error: namespacesError } = useNamespacesForCluster(targetCluster)
  const namespacesDenied = isAccessDenied(namespacesError)
  const healthyClusters = clusters?.filter((item) => item.healthy) ?? []
  const targetNamespaces = (namespaces ?? []).filter(
    (item) => !(targetCluster === currentCluster && item.name === namespace),
  )

  const reset = () => {
    setTargetCluster('')
    setTargetNamespace('')
    setDeleteSource(false)
    setResult(null)
    setError(null)
  }

  const handleClose = (value: boolean) => {
    if (!value) {
      if (pending) return
      if (result?.sourceDeleted) {
        reset()
        onOpenChange(false)
        setSelectedNamespace(namespace)
        navigate('/imagebuilds', { replace: true, state: { cluster, namespace, warnings: result.warnings } })
        return
      }
      reset()
    }
    onOpenChange(value)
  }

  const handleClusterChange = (value: string) => {
    setTargetCluster(value)
    setTargetNamespace('')
  }

  const handleSubmit = async () => {
    if (!targetCluster || !targetNamespace || namespacesDenied || pending) return
    setError(null)
    setPending(true)
    try {
      const response = await migrateImageBuild(cluster, namespace, name, { targetCluster, targetNamespace, deleteSource })
      setResult(response)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['imagebuilds', backend, cluster, namespace] }),
        queryClient.invalidateQueries({ queryKey: ['imagebuilds', backend, targetCluster, targetNamespace] }),
        queryClient.invalidateQueries({ queryKey: ['imagebuild', backend, cluster, namespace, name], exact: true }),
      ])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed')
    } finally {
      setPending(false)
    }
  }

  const handleRetry = () => {
    setError(null)
    void handleSubmit()
  }

  const canSubmit = targetCluster !== '' && targetNamespace !== '' && !namespacesDenied &&
    !(targetCluster === currentCluster && targetNamespace === namespace)

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="gap-5 rounded-[10px] shadow-[0_24px_70px_-20px_hsl(var(--text)/0.5)] sm:max-w-md">
        <DialogHeader className="gap-1.5 border-b border-border-subtle pb-4 pr-6">
          <DialogTitle>Migrate ImageBuild</DialogTitle>
          <DialogDescription>
            Migrate <span className="font-mono font-medium text-text">{name}</span> to a different cluster or namespace.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
              ImageBuild migrated to <span className="font-mono font-medium">{result.targetCluster}/{result.targetNamespace}</span>.
            </div>
            <WarningBanner warnings={result.warnings} />
            <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
              <Button variant="outline" onClick={() => handleClose(false)}>Close</Button>
            </DialogFooter>
          </div>
        ) : error ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</div>
            <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
              <Button variant="outline" onClick={() => handleClose(false)}>Close</Button>
              <Button onClick={handleRetry} disabled={pending}>
                {pending && <CircleNotchIcon size={14} className="mr-1.5 animate-spin" />}Retry
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <SimpleSelect
              label="Target Cluster"
              required
              placeholder="Select a cluster"
              options={healthyClusters.map((item) => ({ value: item.name, label: item.displayName }))}
              value={targetCluster}
              onChange={handleClusterChange}
            />

            <SimpleSelect
              label="Target Namespace"
              required
              placeholder={
                !targetCluster
                  ? 'Select a cluster first'
                  : namespacesLoading
                    ? 'Loading namespaces…'
                    : namespacesError
                      ? 'Unable to load namespaces'
                      : targetNamespaces.length === 0
                        ? 'No accessible namespaces found'
                        : 'Select a namespace'
              }
              options={targetNamespaces.map((item) => ({ value: item.name, label: item.name }))}
              value={targetNamespace}
              onChange={setTargetNamespace}
              disabled={!targetCluster || namespacesLoading || namespacesDenied || targetNamespaces.length === 0}
            />

            {namespacesError && <p role="alert" className="text-sm text-danger">{namespacesError.message}</p>}

            <div className="flex items-center gap-3 rounded-lg border border-border-subtle bg-background/40 px-3.5 py-3">
              <button
                type="button"
                role="switch"
                aria-checked={deleteSource}
                onClick={() => setDeleteSource(!deleteSource)}
                className={cn(
                  'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors',
                  deleteSource ? 'bg-primary' : 'bg-border',
                )}
              >
                <span className={cn(
                  'pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                  deleteSource ? 'translate-x-4' : 'translate-x-0',
                )} />
              </button>
              <label className="font-sans text-sm text-text-secondary">Delete source after migration</label>
            </div>

            <p className="text-xs text-text-muted">OnPush builds, builds with pending requests, and builds without a terminal result cannot be migrated.</p>

            <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
              <Button variant="outline" onClick={() => handleClose(false)} disabled={pending}>Cancel</Button>
              <Button onClick={() => void handleSubmit()} disabled={!canSubmit || pending}>
                {pending && <CircleNotchIcon size={14} className="mr-1.5 animate-spin" />}
                {pending ? 'Migrating…' : 'Migrate'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
