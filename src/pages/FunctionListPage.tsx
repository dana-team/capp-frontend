import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CfuncHeader } from '@/components/cfunc/CfuncHeader'
import { StatBand } from '@/components/layout/StatBand'
import { StatTile } from '@/components/layout/StatTile'
import { ResourceListSheet, type ListColumn } from '@/components/cfunc/ResourceListSheet'
import { ConfirmDeleteDialog } from '@/components/cfunc/ConfirmDeleteDialog'
import { useNamespaceContext } from '@/context/NamespaceContext'
import { FlavorLogo, flavorName } from '@/components/cfunc/FlavorLogo'
import { TriggerIcon, markVars, triggerColor } from '@/components/cfunc/BrandMark'
import { useDeleteFunction, useFunctions, usePools } from '@/hooks/useCfunc'
import type { FunctionResponse } from '@/types/cfunc'
import { functionHealth } from '@/utils/cfunc'
import { relativeTime } from '@/utils/time'

/** Trigger counts by type, each after its icon: "[globe] 2  [clock] 1". */
const triggerCounts = (f: FunctionResponse) => {
  const http = f.triggers.filter((t) => t.type === 'http').length
  const cron = f.triggers.length - http
  if (!f.triggers.length) return 'none'
  return (
    <span
      className="inline-flex items-center gap-3"
      title={[http && `${http} http`, cron && `${cron} cron`].filter(Boolean).join(' · ')}
    >
      {([['http', http], ['cron', cron]] as const).filter(([, n]) => n > 0).map(([type, n]) => (
        <span key={type} className="inline-flex items-center gap-1">
          <TriggerIcon type={type} size="sm" bare />
          <span className="tabular-nums">{n}</span>
        </span>
      ))}
    </span>
  )
}

/** The columns; flavorOf names the flavor of a function's pool, when the pools are loaded. */
const columns = (flavorOf: (f: FunctionResponse) => string | undefined): ListColumn<FunctionResponse>[] => [
  {
    key: 'namespace', label: 'Namespace', className: 'hidden w-36 shrink-0 md:block',
    sortValue: (f) => f.namespace, render: (f) => f.namespace,
  },
  {
    key: 'pool', label: 'Pool', className: 'hidden w-32 shrink-0 sm:block',
    sortValue: (f) => f.pool,
    render: (f) => (
      <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
        <FlavorLogo flavor={flavorOf(f)} size="sm" bare />
        <span className="truncate">{f.pool}</span>
      </span>
    ),
  },
  {
    key: 'triggers', label: 'Triggers', className: 'hidden w-28 shrink-0 lg:block',
    sortValue: (f) => f.triggers.length, render: triggerCounts,
  },
  {
    key: 'state', label: 'State', className: 'hidden w-28 shrink-0 sm:block',
    sortValue: (f) => functionHealth(f).label, render: (f) => functionHealth(f).label,
  },
  {
    key: 'createdAt', label: 'Created', className: 'hidden w-20 shrink-0 sm:block', end: true,
    sortValue: (f) => f.createdAt ?? '', render: (f) => relativeTime(f.createdAt),
  },
]

export const FunctionListPage: React.FC = () => {
  const navigate = useNavigate()
  const { selectedNamespace } = useNamespaceContext()
  const { data: items, isPending: isLoading, error } = useFunctions(selectedNamespace)
  const { data: pools } = usePools(selectedNamespace)
  const flavorOf = useMemo(() => {
    const byPool = new Map((pools ?? []).map((p) => [`${p.namespace}/${p.name}`, p.flavor]))
    return (f: FunctionResponse) => byPool.get(`${f.namespace}/${f.pool}`)
  }, [pools])
  const listColumns = useMemo(() => columns(flavorOf), [flavorOf])
  const { mutateAsync: deleteFunction, isPending: isDeleting } = useDeleteFunction()
  const [deleteTarget, setDeleteTarget] = useState<FunctionResponse | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const stats = useMemo(() => {
    const list = items ?? []
    const tones = list.map((f) => functionHealth(f).tone)
    const triggers = list.flatMap((f) => f.triggers)
    return {
      total: list.length,
      ready: tones.filter((t) => t === 'success').length,
      building: tones.filter((t) => t === 'warning').length,
      failed: tones.filter((t) => t === 'danger').length,
      http: triggers.filter((t) => t.type === 'http').length,
      cron: triggers.filter((t) => t.type === 'cron').length,
    }
  }, [items])
  const loading = isLoading || !items
  const num = (n: number) => (loading ? '–' : n)
  const maxTriggers = Math.max(stats.http, stats.cron, 1)
  const share = (n: number) => (stats.total ? n / stats.total : 0)

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteFunction({ namespace: deleteTarget.namespace, name: deleteTarget.name })
      setDeleteTarget(null)
    } catch (e) {
      setDeleteError((e as Error).message ?? 'Failed to delete Function')
    }
  }

  return (
    <div className="space-y-4">
      <CfuncHeader view="functions" />

      <StatBand>
        <StatTile index={0} label="Total" value={num(stats.total)} share={stats.total ? 1 : 0} />
        <StatTile index={1} label="Ready" tone="success" value={num(stats.ready)} share={share(stats.ready)} />
        <StatTile index={2} label="Building" tone="warning" value={num(stats.building)} share={share(stats.building)} />
        <StatTile index={3} label="Failed" tone="danger" value={num(stats.failed)} share={share(stats.failed)} />
        <StatTile index={4} label="Triggers" className="col-span-2">
          <ul className="mt-3 space-y-1.5">
            {loading ? (
              <li className="text-xs text-text-muted">Loading…</li>
            ) : (
              ([['http', stats.http], ['cron', stats.cron]] as const).map(([type, n]) => (
                <li key={type} className="flex items-center gap-2 text-xs">
                  <TriggerIcon type={type} size="sm" />
                  <span className="w-20 shrink-0 truncate font-mono text-text-secondary">{type}</span>
                  <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-border-subtle">
                    <span
                      className="block h-full rounded-full bg-[var(--mark)] opacity-80 dark:bg-[var(--mark-dark)]"
                      style={{ width: `${(n / maxTriggers) * 100}%`, ...markVars(triggerColor(type)) }}
                    />
                  </span>
                  <span className="w-5 text-right tabular-nums text-text-muted">{n}</span>
                </li>
              ))
            )}
          </ul>
        </StatTile>
      </StatBand>

      <ResourceListSheet
        title="Functions"
        kind="Function"
        basePath="/functions"
        items={items}
        isLoading={isLoading}
        error={error}
        columns={listColumns}
        subline={(f) => [f.source.url, f.source.path].filter(Boolean).join(' · ')}
        health={functionHealth}
        searchText={(f) => `${f.pool} ${flavorOf(f) ?? ''} ${flavorName(flavorOf(f) ?? '')} ${f.source.url}`}
        emptyDescription="A Function is code from a git repository that runs in a Pool, with the triggers that call it."
        onCreate={() => navigate('/functions/new')}
        onDelete={(f) => { setDeleteTarget(f); setDeleteError(null) }}
      />

      <ConfirmDeleteDialog
        kind="Function"
        name={deleteTarget?.name ?? null}
        note="Its triggers are deleted with it."
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        isDeleting={isDeleting}
        error={deleteError}
      />
    </div>
  )
}
