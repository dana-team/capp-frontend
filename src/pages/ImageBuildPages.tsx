import React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { BackendApiError, isAccessDenied } from '@/api/client'
import { deleteImageBuild, requestImageBuild } from '@/api/imagebuilds'
import type { ImageBuild, ImageBuildList } from '@/api/imagebuilds'
import { getBackendUrl } from '@/lib/config'
import { useImageBuild, useImageBuilds } from '@/hooks/useImageBuilds'
import { useNamespaces } from '@/hooks/useNamespaces'
import { useNamespaceContext } from '@/context/NamespaceContext'
import { useAuthStore } from '@/store/auth'
import { Sheet } from '@/components/layout/Sheet'
import { DetailCrumbs, DetailHeader, SectionSheet } from '@/components/layout/DetailParts'
import { WarningBanner } from '@/components/capps/WarningBanner'
import { BackupBadge } from '@/components/backup/BackupBadge'
import { DriftActions } from '@/components/backup/DriftActions'
import { RestoreActions } from '@/components/backup/Deleted'
import { resolveDrift } from '@/api/drift'
import type { Drift } from '@/types/drift'
import { ImageBuildForm } from './ImageBuildForm'
import { ConfirmDeleteDialog } from '@/components/cfunc/ConfirmDeleteDialog'
import { BetaTag } from '@/components/cfunc/BetaTag'
import type { Warning } from '@/types/capp'
import { Badge } from '@/components/ui/badge'
import { statusVariant } from '@/utils/cappHealth'
import { relativeTime } from '@/utils/time'
import { Button } from '@/components/ui/button'
import { ArrowsDownUp, CubeIcon, MagnifyingGlass, Plus, TrashIcon } from '@phosphor-icons/react'
import { CopyButton } from '@/components/ui/CopyButton'
import { Input } from '@/components/ui/input'
import { SimpleSelect } from '@/components/ui/select'
import { PageHeader } from '@/components/layout/PageHeader'
import { DocumentationLink } from '@/components/layout/DocumentationLink'
import { StatBand } from '@/components/layout/StatBand'
import { StatTile } from '@/components/layout/StatTile'
import { ImageBuildMigrateDialog } from '@/components/imagebuilds/ImageBuildMigrateDialog'

interface ImageBuildDeleteNavState {
  cluster: string
  namespace: string
  warnings?: Warning[]
}

export function ReadError({ error, resourceLabel, stale = false }: { error: unknown; resourceLabel: string; stale?: boolean }) {
  const label = isAccessDenied(error) ? 'Access denied'
    : error instanceof BackendApiError && error.status === 404 ? 'ImageBuild not found'
      : `Unable to load ${resourceLabel}`
  return <div role="alert" className="rounded border border-danger/40 p-4 text-sm text-danger">{label}: {error instanceof Error ? error.message : 'Request failed'}{stale && ' — retained observations are stale.'}</div>
}

function Value({ value }: { value: unknown }) {
  if (value === undefined || value === null || value === '') return <span>Unknown</span>
  return <pre className="whitespace-pre-wrap break-all font-mono text-xs">{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function ConfigGroup({ title, fields }: { title: string; fields: Array<[string, unknown, boolean?]> }) {
  const visible = fields.filter(([, value]) => value !== undefined && value !== null && value !== '')
  if (!visible.length) return null
  return <section className="space-y-2">
    <h3 className="font-display text-base font-medium text-text">{title}</h3>
    <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-border-subtle bg-background/30 p-4 sm:grid-cols-[minmax(8rem,0.3fr)_1fr]">
      {visible.map(([label, value, copyable]) => <React.Fragment key={label}>
        <dt className="text-sm text-text-muted">{label}</dt>
        <dd className="flex min-w-0 items-start gap-1 break-all text-sm text-text"><span className="min-w-0"><Value value={value} /></span>{copyable && typeof value === 'string' && <CopyButton text={value} />}</dd>
      </React.Fragment>)}
    </dl>
  </section>
}

function buildCondition(status?: Record<string, unknown>): Record<string, unknown> | undefined {
  const conditions = Array.isArray(status?.conditions) ? status.conditions : []
  return conditions.find((condition) => typeof condition === 'object' && condition !== null && (condition as Record<string, unknown>).type === 'BuildSucceeded') as Record<string, unknown> | undefined
}

function buildStatus(status?: Record<string, unknown>): 'Succeeded' | 'Failed' | 'Running' | 'Pending / unknown' {
  const condition = buildCondition(status)
  if (condition?.status === 'True') return 'Succeeded'
  if (condition?.status === 'False') return 'Failed'
  return condition?.reason === 'BuildRunRunning' ? 'Running' : 'Pending / unknown'
}

function ImageBuildConfiguration({ spec, webhookUrl }: { spec: Record<string, unknown>; webhookUrl: string }) {
  const source = record(spec.source)
  const git = record(source.git)
  const buildFile = record(spec.buildFile)
  const output = record(spec.output)
  const known = new Set(['source', 'buildFile', 'output', 'rebuild', 'onPush', 'gitWebhook'])
  const extras = Object.fromEntries(Object.entries(spec).filter(([key]) => !known.has(key)))
  const rebuild = record(spec.rebuild)
  const onPush = record(spec.onPush)
  const gitWebhook = record(spec.gitWebhook)
  return <div className="space-y-5">
    <ConfigGroup title="Source" fields={[["Type", source.type], ["Repository URL", git.url], ["Revision", git.revision], ["Context directory", source.contextDir], ["Clone Secret", git.cloneSecret]]} />
    <ConfigGroup title="Build method" fields={[["Mode", buildFile.mode === 'Present' ? 'Use a build file (Containerfile or Dockerfile)' : buildFile.mode === 'Absent' ? 'Build from source code' : buildFile.mode]]} />
    <ConfigGroup title="Output" fields={[["Image repository", output.image], ["Push Secret", output.pushSecret]]} />
    <ConfigGroup title="Build triggers" fields={[["Rebuild mode", rebuild.mode], ["Git webhook URL", webhookUrl, true], ["Git webhook Secret", gitWebhook.secretName], ["Git webhook Secret key", gitWebhook.secretKey], ["Operator webhook Secret", onPush.webhookSecretName], ["Operator webhook Secret key", onPush.webhookSecretKey]]} />
    <p className="text-xs text-text-muted">Use this URL to configure an external webhook that triggers a build. The payload must include a <code>tag</code> field.</p>
    <ConfigGroup title="Other settings" fields={Object.entries(extras)} />
  </div>
}

function DriftDetails({ drift, showBadge = true }: { drift?: Drift; showBadge?: boolean }) {
  if (!drift) return null
  return <div className="space-y-2">{showBadge && <BackupBadge drift={drift} />}{drift.fields?.map((field) => <div key={field.path} className="text-sm"><strong>{field.path}</strong><div>Desired: <Value value={field.desired} /></div><div>Live: <Value value={field.live} /></div></div>)}</div>
}

export function ImageBuildListPage() {
  const queryClient = useQueryClient()
  const { selectedNamespace } = useNamespaceContext()
  const cluster = useAuthStore((s) => s.cluster)
  const namespaceQuery = useNamespaces()
  const listQuery = useImageBuilds(selectedNamespace)
  const allMode = !selectedNamespace
  const builds = listQuery.data?.items ?? []
  const missing = listQuery.data?.missing ?? []
  const error = listQuery.error
  const isLoading = listQuery.isLoading
  const [search, setSearch] = React.useState('')
  const [sortField, setSortField] = React.useState<'name' | 'namespace' | 'output' | 'status'>('name')
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc')
  const [searchParams, setSearchParams] = useSearchParams()
  const isCreating = searchParams.has('creating')
  const creatingNamespace = isCreating ? selectedNamespace ?? searchParams.get('namespace') ?? undefined : undefined
  const location = useLocation()
  const result = location.state as ImageBuildDeleteNavState | null
  const stateCounts = {
    succeeded: builds.filter((build) => buildStatus(build.status) === 'Succeeded').length,
    failed: builds.filter((build) => buildStatus(build.status) === 'Failed').length,
    pending: builds.filter((build) => !['Succeeded', 'Failed'].includes(buildStatus(build.status))).length,
  }
  const needle = search.trim().toLowerCase()
  const filteredBuilds = builds.filter((build) => {
    const output = record(build.spec.output).image
    return !needle || `${build.name} ${build.namespace} ${typeof output === 'string' ? output : ''}`.toLowerCase().includes(needle)
  })
  const visibleBuilds = React.useMemo(() => [...filteredBuilds].sort((a, b) => {
    const value = (build: ImageBuild) => {
      if (sortField === 'name') return build.name
      if (sortField === 'namespace') return build.namespace
      if (sortField === 'output') {
        const output = record(build.spec.output).image
        return typeof output === 'string' ? output : ''
      }
      return buildStatus(build.status)
    }
    const comparison = value(a).localeCompare(value(b), undefined, { sensitivity: 'base' })
    return sortDir === 'asc' ? comparison : -comparison
  }), [filteredBuilds, sortDir, sortField])
  const handleSort = (field: typeof sortField) => {
    if (sortField === field) setSortDir((direction) => direction === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('asc') }
  }
  const sortButton = (field: typeof sortField, label: string) => <button
    type="button"
    onClick={() => handleSort(field)}
    aria-label={`Sort by ${label}`}
    aria-sort={sortField === field ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
    className={`inline-flex items-center gap-1 ${sortField === field ? 'text-text' : 'text-text-muted'} hover:text-text`}
  >{label}<ArrowsDownUp size={11} className={sortField === field ? 'text-primary' : 'opacity-40'} /></button>
  const namespaceCounts = [...builds.reduce((counts, build) => counts.set(build.namespace, (counts.get(build.namespace) ?? 0) + 1), new Map<string, number>()).entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4)
  const maxNamespaceCount = namespaceCounts[0]?.[1] ?? 1
  const loadingTile = isLoading
  const num = (value: number) => loadingTile ? '–' : value
  const share = (value: number) => builds.length ? value / builds.length : 0
  return <div className="space-y-4">
    <PageHeader title="ImageBuilds" count={!isLoading && !error ? builds.length : undefined} badge={<BetaTag />} description={selectedNamespace ? `Namespace ${selectedNamespace}` : 'All namespaces'} actions={<><DocumentationLink resource="imageBuilds" /><Button variant="primary" onClick={() => setSearchParams({ creating: 'true' })} disabled={!cluster}><Plus size={14} />New ImageBuild</Button></>} />
    {result?.cluster === cluster && (!selectedNamespace || result.namespace === selectedNamespace) && <WarningBanner warnings={result.warnings} />}
    {!cluster ? <Sheet className="p-5">Select a cluster to view ImageBuilds.</Sheet> : <>
      {!isCreating && <StatBand className={allMode ? undefined : 'lg:grid-cols-4'}>
        <StatTile index={0} label="Total" value={num(builds.length)} share={builds.length ? 1 : 0} />
        <StatTile index={1} label="Succeeded" tone="success" value={num(stateCounts.succeeded)} share={share(stateCounts.succeeded)} />
        <StatTile index={2} label="Failed" tone="danger" value={num(stateCounts.failed)} share={share(stateCounts.failed)} />
        <StatTile index={3} label="Running / unknown" tone="neutral" value={num(stateCounts.pending)} share={share(stateCounts.pending)} />
        {allMode && <StatTile index={4} label={namespaceQuery.data?.items?.length === 1 ? '1 namespace' : `${namespaceQuery.data?.items?.length ?? 0} namespaces`} className="col-span-2">
          <ul className="mt-3 space-y-1.5">
            {namespaceCounts.length === 0 && <li className="text-xs text-text-muted">{isLoading ? 'Loading…' : 'No ImageBuilds yet'}</li>}
            {namespaceCounts.map(([namespace, count]) => <li key={namespace} className="flex items-center gap-2 text-xs">
              <span className="w-24 shrink-0 truncate font-mono text-text-secondary" title={namespace}>{namespace}</span>
              <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-border-subtle"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${(count / maxNamespaceCount) * 100}%` }} /></span>
              <span className="w-5 text-right tabular-nums text-text-muted">{count}</span>
            </li>)}
          </ul>
        </StatTile>}
      </StatBand>}
      {isCreating && <Sheet className="space-y-5 p-5">
        {!creatingNamespace ? <>
          {namespaceQuery.error && <ReadError error={namespaceQuery.error} resourceLabel="namespaces" />}
          <SimpleSelect
          label="Namespace"
          hint="Choose where the new ImageBuild will be created."
          placeholder={namespaceQuery.isLoading ? 'Loading namespaces…' : 'Select a namespace'}
          options={(namespaceQuery.data?.items ?? []).map((namespace) => ({ value: namespace.name, label: namespace.name }))}
          disabled={namespaceQuery.isLoading || !!namespaceQuery.error}
          onChange={(namespace) => setSearchParams({ creating: 'true', namespace })}
          />
        </> : <>
          <p className="text-sm text-text-muted">Creating in namespace <span className="font-mono text-text">{creatingNamespace}</span>.</p>
          <ImageBuildForm key={`${cluster}/${creatingNamespace}`} cluster={cluster} namespace={creatingNamespace} onClose={() => setSearchParams({})} />
        </>}
      </Sheet>}
      {!isCreating && isLoading && <Sheet className="p-5">Loading ImageBuilds…</Sheet>}
      {!isCreating && error && <ReadError error={error} resourceLabel="ImageBuilds" stale={builds.length > 0} />}
      {!isCreating && !isLoading && !error && <Sheet>
        <div className="border-b border-border-subtle px-4 py-3"><div className="relative w-full max-w-xs">
          <MagnifyingGlass size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search ImageBuilds…" aria-label="Search ImageBuilds" className="h-8 border-border bg-card pl-8 text-sm" />
        </div></div>
        {visibleBuilds.length ? <div className="overflow-x-auto"><table className="w-full text-left">
          <thead><tr className="border-b border-border-subtle text-xs font-medium text-text-muted"><th scope="col" className="px-4 py-2">{sortButton('name', 'Name')}</th><th scope="col" className="px-4 py-2">{sortButton('namespace', 'Namespace')}</th><th scope="col" className="px-4 py-2">{sortButton('output', 'Output repository')}</th><th scope="col" className="px-4 py-2">{sortButton('status', 'Status')}</th></tr></thead>
          <tbody>{visibleBuilds.map((item) => {
            const label = buildStatus(item.status)
            const condition = buildCondition(item.status)
            const output = record(item.spec.output).image
            const tone = label === 'Succeeded' ? 'text-success' : label === 'Failed' ? 'text-danger' : 'text-text-muted'
            const message = label === 'Failed' && typeof condition?.message === 'string' ? condition.message : undefined
            return <tr key={`${item.namespace}/${item.name}`} className="border-b border-border-subtle last:border-0 hover:bg-background/40">
              <td className="px-4 py-3"><Link className="font-medium text-primary hover:underline" to={`/imagebuilds/${encodeURIComponent(item.namespace)}/${encodeURIComponent(item.name)}`}>{item.name}</Link>{item.warnings?.length ? <WarningBanner warnings={item.warnings} /> : null}</td>
              <td className="px-4 py-3 font-mono text-xs text-text-muted">{item.namespace}</td>
              <td className="max-w-md break-all px-4 py-3 font-mono text-xs text-text-secondary">{typeof output === 'string' ? output : 'Unknown'}</td>
              <td className={`px-4 py-3 text-xs ${tone}`}><span className="whitespace-nowrap font-medium">{label}</span>{message && <p className="mt-1 max-w-sm whitespace-normal text-text-secondary">{message}</p>}</td>
            </tr>
          })}</tbody>
        </table></div> : <p className="p-5 text-sm text-text-muted">{search ? `No ImageBuilds match “${search}”.` : `No ImageBuilds ${allMode ? 'in accessible namespaces' : 'in this namespace'}.`}</p>}
      </Sheet>}
      {!isCreating && missing.length > 0 && <SectionSheet title="Deleted from cluster" aside={`${missing.length}`} defaultOpen={false}>
        <p className="mb-4 text-sm text-text-secondary">These ImageBuilds are missing from the cluster. Their recorded configuration remains available for drift review.</p>
        <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
          {missing.map((item) => <li key={`${item.namespace}/${item.name}`} className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
            <div className="min-w-0"><div className="font-mono text-sm text-text">{item.name}</div>{allMode && <div className="mt-0.5 text-xs text-text-muted">{item.namespace}</div>}</div>
            <div className="space-y-2"><DriftDetails drift={item.drift} showBadge={false} /><RestoreActions restores="The ImageBuild is recreated with its backed-up configuration." resolve={async (action) => {
              try {
                return await resolveDrift('imagebuilds', action, item.namespace, item.name, { generation: item.drift.generation ?? 0 })
              } finally {
                await queryClient.invalidateQueries({ queryKey: ['imagebuilds', getBackendUrl(), cluster] })
              }
            }} /></div>
          </li>)}
        </ul>
      </SectionSheet>}
    </>}
  </div>
}

export function ImageBuildDetailPage() {
  const { namespace, name = '' } = useParams()
  const cluster = useAuthStore((s) => s.cluster)
  const { data, error, isLoading } = useImageBuild(namespace, name)
  const [editing, setEditing] = React.useState(false)
  const [migrating, setMigrating] = React.useState(false)
  return <div className="space-y-4">
    <DetailCrumbs to="/imagebuilds" parent="ImageBuilds" name={name} />
    {!cluster || !namespace ? <Sheet className="p-5">Select a cluster and namespace to inspect this ImageBuild.</Sheet> : <>
      {isLoading && <Sheet className="p-5">Loading ImageBuild…</Sheet>}
      {error && <ReadError error={error} resourceLabel="ImageBuild" stale={!!data} />}
      {data && <>
        <DetailHeader title={data.name} meta={`${cluster} / ${namespace}`} badges={<><BetaTag /><BackupBadge drift={data.drift} /></>} actions={<><DocumentationLink resource="imageBuilds" /><DriftActions kind="imagebuilds" namespace={namespace} name={data.name} drift={data.drift} /><Button variant="secondary" size="sm" onClick={() => setEditing(true)} disabled={!!error}>Edit configuration</Button><Button variant="secondary" size="sm" onClick={() => setMigrating(true)} disabled={!!error}>Migrate</Button><DeleteImageBuild key={`delete-imagebuild:${getBackendUrl()}/${cluster}/${namespace}/${name}`} cluster={cluster} namespace={namespace} name={name} /></>} />
        <ImageBuildMigrateDialog open={migrating} onOpenChange={setMigrating} cluster={cluster} namespace={namespace} name={data.name} />
        {editing ? <Sheet className="p-5"><ImageBuildForm key={`${cluster}/${namespace}/${name}`} cluster={cluster} namespace={namespace} build={data} onClose={() => setEditing(false)} /></Sheet> : <>
          <BuildRequest key={`build-request:${getBackendUrl()}/${cluster}/${namespace}/${name}`} cluster={cluster} namespace={namespace} name={name} />
          <WarningBanner warnings={data.warnings} />
          <SectionSheet title="Configuration"><div className="space-y-5"><ImageBuildConfiguration spec={data.spec} webhookUrl={`${getBackendUrl().replace(/\/$/, '')}/api/v1/clusters/${encodeURIComponent(cluster)}/namespaces/${encodeURIComponent(namespace)}/imagebuilds/${encodeURIComponent(data.name)}/git-webhook`} /><DriftDetails drift={data.drift} /></div></SectionSheet>
          <Observations status={data.status} />
        </>}
      </>}
    </>}
  </div>
}

function DeleteImageBuild({ cluster, namespace, name }: { cluster: string; namespace: string; name: string }) {
  const [open, setOpen] = React.useState(false)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { setSelectedNamespace } = useNamespaceContext()
  const backend = getBackendUrl()
  const active = React.useRef(true)
  React.useEffect(() => { active.current = true; return () => { active.current = false } }, [])

  async function remove() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const result = await deleteImageBuild(cluster, namespace, name)
      await queryClient.cancelQueries({ queryKey: ['imagebuild', backend, cluster, namespace, name], exact: true })
      const listKey = ['imagebuilds', backend, cluster, namespace]
      await queryClient.cancelQueries({ queryKey: listKey, exact: true })
      queryClient.setQueryData<ImageBuildList>(listKey, (list) => list && { ...list, items: list.items?.filter((item) => item.name !== name) ?? null })
      await queryClient.invalidateQueries({ queryKey: listKey })
      if (active.current) {
        setSelectedNamespace(namespace)
        navigate('/imagebuilds', { replace: true, state: { cluster, namespace, warnings: result?.warnings } satisfies ImageBuildDeleteNavState })
      }
      queryClient.removeQueries({ queryKey: ['imagebuild', backend, cluster, namespace, name], exact: true })
    } catch (err) {
      if (active.current) setError(`${isAccessDenied(err) ? 'Access denied' : 'Unable to delete ImageBuild'}: ${err instanceof Error ? err.message : 'Request failed'}`)
    } finally {
      if (active.current) setPending(false)
    }
  }

  return <><Button type="button" variant="danger" size="sm" className="bg-card" icon={<TrashIcon size={14} />} aria-label="Delete build" title="Delete build" onClick={() => { setError(null); setOpen(true) }}>Delete</Button>
    <ConfirmDeleteDialog kind="ImageBuild" name={open ? name : null} note={`Cluster: ${cluster}. Namespace: ${namespace}. Capps and published images are not deleted.`} onClose={() => setOpen(false)} onConfirm={() => void remove()} isDeleting={pending} error={error} />
  </>
}

function BuildRequest({ cluster, namespace, name }: { cluster: string; namespace: string; name: string }) {
  const [tag, setTag] = React.useState('')
  const [pending, setPending] = React.useState(false)
  const [accepted, setAccepted] = React.useState(false)
  const [error, setError] = React.useState<unknown>()
  const queryClient = useQueryClient()
  const backend = getBackendUrl()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!tag || pending) return
    setAccepted(false)
    setError(undefined)
    setPending(true)
    try {
      await requestImageBuild(cluster, namespace, name, tag)
      setAccepted(true)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['imagebuilds', backend, cluster, namespace] }),
        queryClient.invalidateQueries({ queryKey: ['imagebuild', backend, cluster, namespace, name] }),
      ])
    } catch (err) {
      setError(err)
    } finally {
      setPending(false)
    }
  }

  let errorLabel = 'Build request failed due to a transport error'
  if (error instanceof BackendApiError) {
    errorLabel = 'Build request failed'
    if (isAccessDenied(error)) {
      errorLabel = 'Access denied'
    } else switch (error.status) {
      case 409:
      case 429:
        errorLabel = 'Request slot or queue unavailable; retry later'
        break
      case 400:
      case 422:
        errorLabel = 'Invalid build request'
        break
      case 405:
      case 501:
        errorLabel = 'Build requests are unsupported'
        break
    }
  }

  return <SectionSheet title="Request a build"><form onSubmit={(event) => void submit(event)} className="space-y-3">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Input label="Output tag" placeholder="v1.2.3" required disabled={pending} className="sm:max-w-md" value={tag} onChange={(event) => { setTag(event.target.value); setAccepted(false) }} />
      <Button type="submit" variant="primary" loading={pending} disabled={pending}>{pending ? 'Requesting…' : 'Request build'}</Button>
    </div>
    <p className="text-xs text-text-muted">Enter the tag only, for example v1.2.3.</p>
    {accepted && <p role="status">Build request accepted by the backend. Check operator observations for its progress.</p>}
    {error !== undefined && <p role="alert" className="text-danger">{errorLabel}: {error instanceof Error ? error.message : 'Request failed'}</p>}
  </form></SectionSheet>
}

export function Observations({ status }: { status?: Record<string, unknown> }) {
  const conditions = Array.isArray(status?.conditions)
    ? status.conditions.filter((condition): condition is Record<string, unknown> => typeof condition === 'object' && condition !== null)
    : []
  const latestImage = typeof status?.latestImage === 'string' ? status.latestImage : undefined
  const digest = latestImage?.includes('@') ? latestImage.slice(latestImage.indexOf('@') + 1) : undefined
  const taggedImage = latestImage?.includes('@') ? latestImage.slice(0, latestImage.indexOf('@')) : latestImage
  const ready = conditions.find((condition) => condition.type === 'Ready')
  const runRef = typeof status?.lastBuildRunRef === 'string' ? status.lastBuildRunRef : undefined
  const runCount = typeof status?.buildRunCounter === 'number' ? status.buildRunCounter : undefined
  const build = buildCondition(status)
  const buildLabel = buildStatus(status)
  const buildState = typeof build?.status === 'string' ? build.status : 'Unknown'
  const buildVariant = buildLabel === 'Running' ? 'info' : statusVariant(buildState)
  return <>
    <SectionSheet title="Current build">
      <div className="space-y-3">
        {build ? <div className="flex flex-wrap items-center gap-2">
          <Badge variant={buildVariant}>{buildLabel}</Badge>
        </div> : <p className="text-sm text-text-muted">No build status reported yet.</p>}
        {ready?.status === 'False' && <p className="text-sm text-danger">Reconciliation error: {typeof ready.message === 'string' && ready.message ? ready.message : String(ready.reason ?? 'Unknown')}</p>}
        {(runRef || runCount !== undefined) && <dl className="grid gap-2 border-t border-border-subtle pt-3 text-sm sm:grid-cols-2">
          {runRef && <div><dt className="text-xs text-text-muted">Latest build run</dt><dd className="break-all font-mono text-text">{runRef}</dd></div>}
          {runCount !== undefined && <div><dt className="text-xs text-text-muted">Build run count</dt><dd className="tabular-nums text-text">{runCount}</dd></div>}
        </dl>}
      </div>
    </SectionSheet>
    <SectionSheet title="Status conditions" aside={conditions.length ? `${conditions.length}` : undefined} defaultOpen={false}>
      {conditions.length > 0 ? <div className="overflow-hidden rounded-lg border border-border-subtle"><ul className="divide-y divide-border-subtle">
        {[...conditions].sort((a, b) => Number(b.type === 'Ready') - Number(a.type === 'Ready')).map((condition, index) => {
          const type = typeof condition.type === 'string' ? condition.type : 'Condition'
          const state = typeof condition.status === 'string' ? condition.status : 'Unknown'
          const reason = typeof condition.reason === 'string' ? condition.reason : undefined
          const message = typeof condition.message === 'string' ? condition.message : undefined
          const changed = typeof condition.lastTransitionTime === 'string' ? condition.lastTransitionTime : undefined
          return <li key={`${type}-${index}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-3 py-2.5 hover:bg-background/40">
            <span className={`mt-[7px] h-2 w-2 rounded-full ${state === 'True' ? 'bg-success' : state === 'False' ? 'bg-danger' : state === 'Unknown' ? 'bg-warning' : 'bg-text-muted/60'}`} aria-hidden />
            <div className="min-w-0"><div className="flex flex-wrap items-baseline gap-x-2"><span className="text-sm font-medium text-text">{type}</span>{reason && <span className="font-mono text-xs text-text-secondary">{reason}</span>}</div>{message && <p className="mt-0.5 break-words text-xs text-text-muted">{message}</p>}</div>
            <div className="flex items-center gap-2 pt-0.5">{changed && <span className="whitespace-nowrap text-xs tabular-nums text-text-muted">{relativeTime(changed)}</span>}<Badge variant={statusVariant(state)} className="shrink-0">{state}</Badge></div>
          </li>
        })}
      </ul></div> : <p className="text-sm text-text-muted">No status conditions reported yet.</p>}
    </SectionSheet>
    <SectionSheet title="Last successful image" defaultOpen={false}>
      <div className="flex flex-col gap-5">
        <div>
          <p className="mb-1 text-xs text-text-muted">Image tag</p>
          <div className="flex items-center gap-1">
            <CubeIcon size={14} weight="duotone" className="shrink-0 text-text-muted" />
            <span className="min-w-0 break-all font-mono text-sm text-text">{taggedImage ?? 'Unknown'}</span>
            {taggedImage && <CopyButton text={taggedImage} />}
          </div>
        </div>
        {digest && <div>
          <p className="mb-1 text-xs text-text-muted">Digest</p>
          <div className="flex items-center gap-1">
            <span className="min-w-0 break-all font-mono text-sm text-text">{digest}</span>
            <CopyButton text={digest} />
          </div>
        </div>}
        <p className="text-xs text-text-muted">This records the most recent successful build. It can remain here if a later build fails.</p>
      </div>
    </SectionSheet>
  </>
}
