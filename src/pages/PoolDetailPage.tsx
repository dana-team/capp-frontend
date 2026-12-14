import React, { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  CircleNotchIcon, PencilSimpleIcon, TrashIcon, WarningCircleIcon,
} from '@phosphor-icons/react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, DetailCrumbs, DetailHeader, SectionSheet, rowCls } from '@/components/layout/DetailParts'
import { Sheet } from '@/components/layout/Sheet'
import { StatBand } from '@/components/layout/StatBand'
import { StatTile, toneDot } from '@/components/layout/StatTile'
import { ConditionsSection, TileValue } from '@/components/cfunc/ConditionsSection'
import { FlavorLogo, flavorName } from '@/components/cfunc/FlavorLogo'
import { ConfirmDeleteDialog } from '@/components/cfunc/ConfirmDeleteDialog'
import { useCfuncFeatures, useDeletePool, useFunctions, usePool } from '@/hooks/useCfunc'
import type { EnvVar } from '@/types/capp'
import type { PoolResponse } from '@/types/cfunc'
import { TONE_TEXT, functionHealth, poolHealth } from '@/utils/cfunc'
import { formatTimestamp, relativeTime } from '@/utils/time'
import { cn } from '@/lib/utils'

function envValue(env: EnvVar): string {
  const secret = env.valueFrom?.secretKeyRef
  const configMap = env.valueFrom?.configMapKeyRef
  if (secret) return `secret ${secret.name} / ${secret.key}`
  if (configMap) return `configmap ${configMap.name} / ${configMap.key}`
  return env.value ?? ''
}

// Tiles start their value right under the label, so the values line up across the row.
const TILE = 'justify-start'

const quantityLine = (q?: { cpu?: string; memory?: string }) =>
  [q?.cpu && `${q.cpu} cpu`, q?.memory].filter(Boolean).join(' · ')

const PoolFunctions: React.FC<{ pool: PoolResponse }> = ({ pool }) => {
  const { data: functions, error } = useFunctions(pool.namespace)
  const using = (functions ?? []).filter((f) => f.pool === pool.name)
  return (
    <SectionSheet title="Functions" aside={functions ? `${using.length}` : undefined}>
      {error ? (
        <p className="text-sm text-danger">{(error as Error).message}</p>
      ) : using.length === 0 ? (
        <p className="text-sm text-text-muted">{functions ? 'No Function runs in this Pool.' : 'Loading…'}</p>
      ) : (
        <DataTable head={['Name', 'State', 'Triggers']}>
          {using.map((f) => {
            const health = functionHealth(f)
            return (
              <tr key={f.name} className={rowCls}>
                <td className="px-3 py-2">
                  <Link to={`/functions/${f.namespace}/${f.name}`} className="font-mono text-sm text-primary hover:underline">
                    {f.name}
                  </Link>
                </td>
                <td className={cn('px-3 py-2 text-sm', TONE_TEXT[health.tone])}>{health.label}</td>
                <td className="px-3 py-2 font-mono text-xs text-text-secondary">
                  {f.triggers.map((t) => `${t.type}:${t.name}`).join(', ') || '—'}
                </td>
              </tr>
            )
          })}
        </DataTable>
      )}
    </SectionSheet>
  )
}

export const PoolDetailPage: React.FC = () => {
  const { namespace = '', name = '' } = useParams<{ namespace: string; name: string }>()
  const navigate = useNavigate()
  const features = useCfuncFeatures()
  const { data: pool, isLoading, error } = usePool(namespace, name)
  const { mutateAsync: deletePool, isPending: isDeleting } = useDeletePool()
  const [showDelete, setShowDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const handleDelete = async () => {
    try {
      await deletePool({ namespace, name })
      navigate('/pools')
    } catch (e) {
      setDeleteError((e as Error).message ?? 'Failed to delete Pool')
    }
  }

  const health = pool ? poolHealth(pool) : undefined
  const requests = pool?.resources?.requests
  const limits = pool?.resources?.limits

  return (
    <div>
      <DetailCrumbs to="/pools" parent="Pools" name={name} />

      {isLoading && (
        <Sheet className="flex items-center justify-center py-16">
          <CircleNotchIcon className="h-8 w-8 animate-spin text-text-muted" />
        </Sheet>
      )}

      {error && (
        <Alert variant="destructive" className="bg-card">
          <WarningCircleIcon className="h-4 w-4" />
          <AlertDescription>{(error as Error).message ?? 'Failed to load Pool'}</AlertDescription>
        </Alert>
      )}

      {pool && health && (
        <div className="flex flex-col gap-4">
          <DetailHeader
            title={pool.name}
            badges={
              <>
                <Badge variant="secondary" className="gap-1.5 py-1 pl-1.5">
                  <FlavorLogo flavor={pool.flavor} size="sm" bare />
                  {pool.flavor ? flavorName(pool.flavor) : 'custom runtime'}
                </Badge>
                {pool.advanced && <Badge variant="default">custom settings</Badge>}
              </>
            }
            meta={
              <>
                <span className="inline-flex items-center gap-2">
                  <span className={cn('h-2 w-2 rounded-full', toneDot[health.tone])} aria-hidden />
                  <span className={cn('font-medium', TONE_TEXT[health.tone])}>{health.label.toLowerCase()}</span>
                </span>
                <Badge variant="namespace">{pool.namespace}</Badge>
                {pool.uid && <span className="font-mono text-xs text-text-muted">{pool.uid}</span>}
              </>
            }
            actions={
              <>
                <Link to={`/pools/${namespace}/${name}/edit`}>
                  <Button variant="secondary" size="sm">
                    <PencilSimpleIcon size={14} className="mr-1.5" /> Edit
                  </Button>
                </Link>
                <Button
                  variant="danger" size="sm" disabled={isDeleting}
                  onClick={() => { setDeleteError(null); setShowDelete(true) }}
                >
                  <TrashIcon size={14} className="mr-1.5" /> Delete
                </Button>
              </>
            }
          />

          <StatBand className="lg:grid-cols-5">
            <StatTile index={0} label="State" tone={health.tone} className={TILE}>
              <TileValue main={<span className={TONE_TEXT[health.tone]}>{health.label}</span>} sub={health.detail} />
            </StatTile>
            <StatTile index={1} label="Flavor" className={TILE}>
              <div className="mt-3 min-w-0">
                <div className="flex h-[34px] min-w-0 items-center gap-3">
                  <FlavorLogo flavor={pool.flavor} size="lg" />
                  <div className="truncate font-display text-[28px] font-medium leading-[1.2] text-text">{pool.flavor ? flavorName(pool.flavor) : '—'}</div>
                </div>
                {!pool.flavor && (
                  <div className="mt-2 truncate text-xs text-text-muted">The image matches no configured flavor</div>
                )}
              </div>
            </StatTile>
            <StatTile index={2} label="Size" className={TILE}>
              <TileValue
                main={pool.size || 'custom'}
                sub={
                  (requests || limits) && (
                    <>
                      <div>Requests: {quantityLine(requests) || '—'}</div>
                      <div>Limits: {quantityLine(limits) || '—'}</div>
                    </>
                  )
                }
              />
            </StatTile>
            <StatTile index={3} label="Warm pods" className={TILE}>
              <TileValue main={pool.poolSize} />
            </StatTile>
            <StatTile index={4} label="Created" className={TILE}>
              <TileValue main={relativeTime(pool.createdAt)} sub={formatTimestamp(pool.createdAt)} />
            </StatTile>
          </StatBand>

          {features.functions && <PoolFunctions pool={pool} />}

          <SectionSheet title="Environment variables" aside={pool.env?.length ? `${pool.env.length}` : undefined}>
            <p className="mb-3 text-xs text-text-muted">
              Shared by every function that runs on this pool, so use them for settings that functions have in common,
              such as a database URI (<span className="font-mono">DB_URI</span>).
            </p>
            {pool.env && pool.env.length > 0 ? (
              <DataTable head={['Name', 'Value']}>
                {pool.env.map((env) => (
                  <tr key={env.name} className={rowCls}>
                    <td className="max-w-[40%] break-all px-3 py-2 align-top font-mono text-sm text-text">{env.name}</td>
                    <td className="break-all px-3 py-2 font-mono text-sm text-text-secondary">{envValue(env)}</td>
                  </tr>
                ))}
              </DataTable>
            ) : (
              <p className="text-sm text-text-muted">This Pool has no environment variables.</p>
            )}
          </SectionSheet>

          <ConditionsSection conditions={pool.status?.conditions} />

          <ConfirmDeleteDialog
            kind="Pool"
            name={showDelete ? name : null}
            note="The backend refuses the delete while a Function of the namespace uses the Pool."
            onClose={() => setShowDelete(false)}
            onConfirm={handleDelete}
            isDeleting={isDeleting}
            error={deleteError}
          />
        </div>
      )}
    </div>
  )
}
