import React, { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { m } from 'motion/react'
import {
  SignOutIcon, ShippingContainerIcon, HammerIcon, DownloadSimpleIcon,
  BookOpenTextIcon, KeyIcon,
  GearSixIcon, DotsThreeIcon, LightningIcon, MagicWandIcon, CaretDownIcon, CheckIcon,
} from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import { getStudioUrl } from '@/lib/config'
import { useAuthStore } from '@/store/auth'
import { useNamespaces } from '@/hooks/useNamespaces'
import { useClusters } from '@/hooks/useClusters'
import { useCfuncFeatures } from '@/hooks/useCfunc'
import { imageBuildFeatureAvailable, useImageBuilds } from '@/hooks/useImageBuilds'
import { useRobots } from '@/hooks/useRobots'
import { BetaTag } from '@/components/cfunc/BetaTag'
import { useNamespaceContext } from '@/context/NamespaceContext'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { NamespaceQuotaBar } from './NamespaceQuotaBar'
import { CreateNamespaceDialog } from '@/components/namespace/CreateNamespaceDialog'
import { NamespaceSettingsDialog } from '@/components/namespace/NamespaceSettingsDialog'
import { DeletedNamespacesDialog } from '@/components/namespace/DeletedNamespacesDialog'
import packageJson from '../../../package.json'
import { backendFetch } from '@/api/client'
import { CliDownloadsDialog } from './CliDownloadsDialog'

type VersionResponse = { version?: string }

/** The one Functions tab also holds the Pools pages. It shows only when the backend serves cfunc. */
const CFUNC_PATHS = ['/functions', '/pools']

const navItems: { to: string; label: string; Icon: typeof KeyIcon; cfunc?: boolean; beta?: boolean; studio?: boolean }[] = [
  { to: '/capps',      label: 'Capps',      Icon: ShippingContainerIcon },
  { to: '/functions',  label: 'Functions',  Icon: LightningIcon, cfunc: true },
  { to: '/imagebuilds', label: 'ImageBuilds', Icon: HammerIcon, beta: true },
  { to: '/secrets',    label: 'Secrets',    Icon: KeyIcon },
  { to: '/configmaps', label: 'ConfigMaps', Icon: BookOpenTextIcon },
  // RCS Studio, the app builder: only when the console has a studio URL.
  { to: '/studio',     label: 'Studio',     Icon: MagicWandIcon, studio: true },
]

const Seal: React.FC = () => (
  <span
    aria-hidden="true"
    className="relative inline-flex h-7 w-7 shrink-0 -rotate-2 items-center justify-center rounded-[2px] bg-primary text-primary-foreground"
  >
    <span className="absolute inset-[2px] rounded-[1px] border border-primary-foreground/45" />
    <span className="relative font-sans text-[9.5px] font-extrabold leading-none tracking-[0.02em]">RCS</span>
  </span>
)

/** Irregular brush stroke laid under the active link; shared layoutId makes it glide. */
const BrushMarker: React.FC = () => (
  <m.span
    layoutId="nav-brush"
    aria-hidden="true"
    className="pointer-events-none absolute -bottom-[3px] left-2.5 right-2.5 h-[5px] text-primary"
    transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.8 }}
  >
    <svg viewBox="0 0 60 5" className="h-full w-full" preserveAspectRatio="none">
      <path
        d="M0.5 3.1 C6 1.2 10 3.9 17 2.4 C24 0.9 28 3.8 36 2.3 C44 0.8 50 3.6 59.5 2 C58.2 3.4 59 4.2 57 4.4 C49 4.9 44 3.4 36 4.2 C28 5 23 3.6 16 4.3 C9 4.9 5 3.4 0.5 3.1 Z"
        fill="currentColor"
      />
    </svg>
  </m.span>
)

const SectionLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="font-sans text-[12px] font-medium leading-none tracking-[0.01em] text-text-secondary">{children}</span>
)

const triggerCls = 'h-8 text-xs font-mono bg-transparent border-border'

/**
 * Closes on outside pointer-down / Escape. Popovers the panel opens itself
 * (e.g. its select menus, portaled to <body>) are marked with
 * PANEL_LAYER_ATTR so clicks inside them count as inside the panel.
 */
const PANEL_LAYER_ATTR = 'data-topbar-layer'
const panelLayer = { [PANEL_LAYER_ATTR]: '' }

function usePanel() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (ref.current?.contains(t)) return
      if (t?.closest?.(`[${PANEL_LAYER_ATTR}]`)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return { open, setOpen, ref }
}

function useWide() {
  const query = '(min-width: 1100px)'
  const [wide, setWide] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

const iconBtn = 'inline-flex h-8 w-8 items-center justify-center rounded border border-transparent text-text-secondary transition-colors duration-150 hover:border-border hover:text-text'
const panelCls = 'absolute right-0 top-full z-30 mt-3 w-64 rounded-[10px] border border-border bg-card p-3 shadow-[0_18px_50px_-18px_hsl(var(--text)/0.35)]'

export const TopBar: React.FC = () => {
  const { cluster, logout, setCredentials, token, refreshToken } = useAuthStore()
  const navigate = useNavigate()
  const { selectedNamespace, setSelectedNamespace, canListAll } = useNamespaceContext()

  const { data: namespaces } = useNamespaces()
  const { data: clusters } = useClusters()
  const features = useCfuncFeatures()
  const imageBuildQuery = useImageBuilds(selectedNamespace ?? namespaces?.items?.[0]?.name)
  const imageBuildAvailable = imageBuildFeatureAvailable(imageBuildQuery.data, imageBuildQuery.error)
  const { pathname } = useLocation()
  const onCfuncPage = CFUNC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  const visibleNavItems = navItems.filter((item) => (!item.cfunc || features.pools) && (item.to !== '/imagebuilds' || imageBuildAvailable === true) && (!item.studio || getStudioUrl() !== ''))

  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false)
  const [deletedDialogOpen, setDeletedDialogOpen] = useState(false)
  const [backendVersion, setBackendVersion] = useState<string>()
  const [cliDialogOpen, setCliDialogOpen] = useState(false)
  const [namespaceSearch, setNamespaceSearch] = useState('')
  const namespaceTriggerRef = useRef<HTMLButtonElement>(null)
  const namespacePanelId = useId()
  const moreButtonRef = useRef<HTMLButtonElement>(null)

  const wide = useWide()
  const more = usePanel()
  const namespacePanel = usePanel()

  useEffect(() => {
    let active = true
    backendFetch('/healthz')
      .then((response) => response.json() as Promise<VersionResponse>)
      .then((body) => { if (active) setBackendVersion(typeof body.version === 'string' && body.version.trim() ? body.version : 'unknown') })
      .catch(() => { if (active) setBackendVersion('unknown') })
    return () => { active = false }
  }, [])

  const canCreate = namespaces?.canCreate ?? false
  // The backend lists deleted namespaces only to users who may create namespaces.
  const deletedNamespaces = namespaces?.missing ?? []
  const currentCluster = clusters?.find((c) => c.name === cluster)
  const selectedNsItem = namespaces?.items?.find((ns) => ns.name === selectedNamespace)
  // The robot list succeeds only when the backend serves robots and the user
  // has a role here, so it also decides whether non-operators see the gear.
  const robotsAvailable = useRobots(selectedNsItem?.name).isSuccess

  // Mock clusters are regenerated on server restart. Recover the persisted
  // selection when it no longer exists so namespace-scoped pages remain usable.
  useEffect(() => {
    if (!import.meta.env.DEV || !clusters?.length || currentCluster) return
    const fallback = clusters.find((item) => item.healthy) ?? clusters[0]
    setCredentials(fallback.name, token, refreshToken)
  }, [clusters, currentCluster, refreshToken, setCredentials, token])

  const handleLogout = () => { logout(); navigate('/login') }
  const handleClusterChange = (name: string) => {
    // NamespaceProvider restores the namespace last used in the new cluster.
    setCredentials(name, token, refreshToken)
  }

  const matchingNamespaces = (namespaces?.items ?? []).filter((ns) =>
    ns.name.toLowerCase().includes(namespaceSearch.trim().toLowerCase())
  )
  const namespaceOptionCls = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm outline-none hover:bg-surface focus:bg-surface'
  const selectNamespace = (value: string | undefined) => {
    setSelectedNamespace(value)
    namespacePanel.setOpen(false)
    namespaceTriggerRef.current?.focus()
  }

  const namespaceSelect = (
    <div ref={namespacePanel.ref} className={cn('relative', wide ? 'w-[150px]' : 'w-full')}>
      <button
        ref={namespaceTriggerRef}
        type="button"
        aria-label={selectedNamespace ? `Namespace: ${selectedNamespace}` : canListAll === false ? 'Namespace' : 'Namespace: All Namespaces'}
        aria-expanded={namespacePanel.open}
        aria-controls={namespacePanelId}
        onClick={() => {
          if (!namespacePanel.open) setNamespaceSearch('')
          namespacePanel.setOpen(!namespacePanel.open)
        }}
        className={cn('flex w-full items-center justify-between rounded border px-3 py-2 text-left outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2', triggerCls)}
      >
        <span className="truncate">{selectedNamespace ?? (canListAll === false ? 'Namespace' : 'All Namespaces')}</span>
        <CaretDownIcon className="h-4 w-4 shrink-0 opacity-50" />
      </button>
      {namespacePanel.open && (
        <div
          id={namespacePanelId}
          role="dialog"
          aria-label="Choose namespace"
          className="absolute left-0 top-full z-50 mt-1 max-h-80 min-w-full overflow-y-auto rounded border border-border bg-popover p-1 text-popover-foreground shadow-md"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              namespacePanel.setOpen(false)
              namespaceTriggerRef.current?.focus()
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) namespacePanel.setOpen(false)
          }}
          onMouseDown={(event) => {
            // Keep the search focused until Safari dispatches the option click.
            if ((event.target as Element).closest('button')) event.preventDefault()
          }}
        >
          <input
            autoFocus
            aria-label="Search namespaces"
            placeholder="Search…"
            value={namespaceSearch}
            onChange={(event) => setNamespaceSearch(event.target.value)}
            className="mb-1 w-full rounded border border-border bg-card px-2 py-1.5 text-sm text-text outline-none focus:border-primary"
          />
          {canListAll !== false && (
            <button type="button" className={namespaceOptionCls} onClick={() => selectNamespace(undefined)}>
              <span className="w-4 shrink-0">{!selectedNamespace && <CheckIcon size={14} />}</span>All Namespaces
            </button>
          )}
          {matchingNamespaces.map((ns) => (
            <button key={ns.name} type="button" className={namespaceOptionCls} onClick={() => selectNamespace(ns.name)}>
              <span className="w-4 shrink-0">{selectedNamespace === ns.name && <CheckIcon size={14} />}</span>{ns.name}
            </button>
          ))}
          {namespaceSearch.trim() && matchingNamespaces.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-text-muted">No matching namespaces.</p>
          )}
          {canCreate && (
            <button type="button" className={namespaceOptionCls} onClick={() => { namespacePanel.setOpen(false); setCreateDialogOpen(true) }}>+ Create Namespace</button>
          )}
          {deletedNamespaces.length > 0 && (
            <button type="button" className={namespaceOptionCls} onClick={() => { namespacePanel.setOpen(false); setDeletedDialogOpen(true) }}>Restore deleted ({deletedNamespaces.length})…</button>
          )}
        </div>
      )}
    </div>
  )

  const settingsButton = (selectedNsItem?.canEdit || robotsAvailable) && (
    <button
      onClick={() => setSettingsDialogOpen(true)}
      aria-label="Namespace settings"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-150 hover:text-primary"
    >
      <GearSixIcon size={13} weight="bold" />
    </button>
  )

  const clusterControl = clusters && clusters.length > 1 ? (
    <Select value={cluster} onValueChange={handleClusterChange}>
      <SelectTrigger aria-label="Cluster" className={cn(triggerCls, wide ? 'w-[170px]' : 'w-full')}>
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn(
            'relative inline-flex h-2 w-2 shrink-0 rounded-full',
            currentCluster?.healthy !== false ? 'bg-success' : 'bg-danger'
          )} />
          <SelectValue />
        </div>
      </SelectTrigger>
      <SelectContent {...panelLayer}>
        {clusters.map((c) => (
          <SelectItem key={c.name} value={c.name}>
            <div className="flex items-center gap-2">
              <span className={cn(
                'relative inline-flex h-2 w-2 shrink-0 rounded-full',
                c.healthy ? 'bg-success' : 'bg-danger'
              )} />
              {c.displayName || c.name}
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ) : (
    <div className={cn(
      'flex h-8 items-center gap-2 rounded-[3px] border border-border px-2 text-xs font-mono text-text-muted',
      wide ? 'max-w-[170px]' : 'w-full'
    )}>
      <span className="relative flex h-2 w-2 shrink-0">
        {currentCluster?.healthy !== false && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
        )}
        <span className={cn(
          'relative inline-flex h-2 w-2 rounded-full',
          currentCluster?.healthy !== false ? 'bg-success' : 'bg-danger'
        )} />
      </span>
      <span className="truncate">{currentCluster?.displayName || cluster}</span>
    </div>
  )

  const disconnect = (
    <button
      onClick={handleLogout}
      className="group flex w-full items-center gap-1.5 text-xs text-text-muted transition-colors duration-150 hover:text-primary"
    >
      <SignOutIcon size={13} className="transition-transform duration-150 group-hover:translate-x-[-1px]" />
      Disconnect
    </button>
  )

  const quota = selectedNsItem?.quota

  return (
    <header className={cn(
      'fixed left-1/2 top-4 z-20 flex h-14 -translate-x-1/2 items-center justify-between gap-5 rounded-full border border-border bg-card px-6 shadow-[0_10px_30px_-14px_hsl(var(--text)/0.35)]',
      // As wide as the page below it.
      'w-[calc(100vw-32px)] sm:w-[calc(100vw-64px)]',
    )}>
      {/* Brand */}
      <Link to="/capps" aria-label="Run Container Service home" className="flex min-w-0 shrink-0 items-center gap-2.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <Seal />
        <span className="font-sans text-[13px] font-semibold leading-[1.1] text-text">
          {wide ? <>Run Container<br />Service</> : <span className="hidden sm:inline">Run Container Service</span>}
        </span>
      </Link>

      {/* Nav */}
      <nav className="flex items-center gap-0.5" aria-label="Primary">
        {visibleNavItems.map(({ to, label, Icon, cfunc, beta, studio }) => (
          <NavLink
            key={to}
            to={cfunc && !features.functions ? '/pools' : to}
            aria-label={label}
            className={({ isActive }) => cn(
              'group relative flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] transition-colors duration-150 hover:bg-primary/15',
              isActive || (cfunc && onCfuncPage) ? 'font-medium text-text' : 'text-text-secondary hover:text-text'
            )}
          >
            {({ isActive: linkActive }) => {
              const isActive = linkActive || Boolean(cfunc && onCfuncPage)
              return (
              <>
                {isActive && <BrushMarker />}
                <Icon
                  size={14}
                  weight="light"
                  className={cn(
                    'shrink-0 transition-colors duration-150',
                    isActive ? 'text-primary' : 'text-text-muted group-hover:text-text-secondary'
                  )}
                />
                <span className={cn(!wide && 'hidden md:inline')}>{label}</span>
                {(cfunc || beta || studio) && <BetaTag className={cn(!wide && 'hidden md:inline-flex')} />}
              </>
              )
            }}
          </NavLink>
        ))}
      </nav>

      {/* Controls */}
      <div className="flex shrink-0 items-center gap-2">
        {wide && (
          <>
            {clusterControl}
            {namespaceSelect}
            {settingsButton}
          </>
        )}
        <ThemeToggle size={14} />
        <div ref={more.ref} className="relative">
          <button
            type="button"
            ref={moreButtonRef}
            onClick={() => more.setOpen((o) => !o)}
            aria-label="More"
            aria-expanded={more.open}
            className={iconBtn}
          >
            <DotsThreeIcon size={18} weight="bold" />
          </button>
          {more.open && (
            <div className={cn(panelCls, 'flex flex-col gap-3')}>
              {!wide && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <SectionLabel>Namespace</SectionLabel>
                    {settingsButton}
                  </div>
                  {namespaceSelect}
                </div>
              )}
              {quota && <NamespaceQuotaBar quota={quota} />}
              {!wide && (
                <div className="flex flex-col gap-1.5">
                  <SectionLabel>Cluster</SectionLabel>
                  {clusterControl}
                </div>
              )}
              <div className="border-t border-border-subtle" />
              <button
                type="button"
                onClick={() => { more.setOpen(false); setCliDialogOpen(true) }}
                className="flex w-full items-center gap-1.5 text-xs text-text-muted transition-colors duration-150 hover:text-primary"
              >
                <DownloadSimpleIcon size={13} />
                Download CLI
              </button>
              {disconnect}
              <div className="border-t border-border-subtle" />
              <div className="flex flex-col gap-1" aria-label="Versions">
                <SectionLabel>Version</SectionLabel>
                <div className="flex flex-col gap-1 text-xs text-text-muted">
                <span className="whitespace-nowrap">UI v{packageJson.version}</span>
                <span className="whitespace-nowrap">Backend {backendVersion ?? '…'}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <CreateNamespaceDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={(name) => setSelectedNamespace(name)}
      />
      <NamespaceSettingsDialog
        namespace={selectedNsItem ?? null}
        open={settingsDialogOpen}
        onOpenChange={setSettingsDialogOpen}
        isAdmin={canCreate}
        robotsAvailable={robotsAvailable}
      />
      <DeletedNamespacesDialog
        missing={deletedNamespaces}
        open={deletedDialogOpen}
        onOpenChange={setDeletedDialogOpen}
      />
      <CliDownloadsDialog open={cliDialogOpen} onOpenChange={setCliDialogOpen} onCloseAutoFocus={() => moreButtonRef.current?.focus()} />
    </header>
  )
}
