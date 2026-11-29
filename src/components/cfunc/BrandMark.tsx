import React from 'react'
import { ClockIcon, GitBranchIcon, GlobeSimpleIcon } from '@phosphor-icons/react'
import {
  siBitbucket, siCodeberg, siForgejo, siGit, siGitea, siGithub, siGitlab,
  type SimpleIcon,
} from 'simple-icons'
import type { TriggerType } from '@/types/cfunc'
import { cn } from '@/lib/utils'

export const TEXT_COLOR = 'hsl(var(--text))'

/** A mark's colors: light theme, and dark theme when the light one is too dark there. */
export interface MarkColor {
  light: string
  dark?: string
}

/** CSS variables --mark and --mark-dark, for tinting the mark and nearby elements. */
export function markVars(color: MarkColor | undefined): React.CSSProperties | undefined {
  if (!color) return undefined
  return { '--mark': color.light, '--mark-dark': color.dark ?? color.light } as React.CSSProperties
}

const TILE_SIZE = { sm: 'h-5 w-5 rounded-[5px]', md: 'h-7 w-7 rounded-md', lg: 'h-9 w-9 rounded-lg' } as const
const GLYPH_PX = { sm: 12, md: 16, lg: 20 } as const

export type MarkSize = keyof typeof TILE_SIZE

interface BrandMarkProps {
  /** Draws the glyph at the given pixel size. */
  glyph: (px: number) => React.ReactNode
  /** Without a color the mark is neutral. */
  color?: MarkColor
  title: string
  /** sm for text rows, md for pickers and lists, lg for stat tiles. */
  size?: MarkSize
  /** Draws the glyph without its tinted tile, for inline text. */
  bare?: boolean
  className?: string
}

/** A glyph on a small tile tinted with its color: the shared look of flavor, source and trigger marks. */
export const BrandMark: React.FC<BrandMarkProps> = ({ glyph, color, title, size = 'md', bare, className }) => {
  const px = bare ? Math.round(GLYPH_PX[size] * 1.15) : GLYPH_PX[size]
  const tint = color ? 'text-[var(--mark)] dark:text-[var(--mark-dark)]' : 'text-text-muted'
  return (
    <span
      title={title}
      style={markVars(color)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        tint,
        !bare && ['border', TILE_SIZE[size]],
        !bare && (color
          ? [
              'border-[color-mix(in_srgb,var(--mark)_22%,transparent)] bg-[color-mix(in_srgb,var(--mark)_9%,transparent)]',
              'dark:border-[color-mix(in_srgb,var(--mark-dark)_28%,transparent)] dark:bg-[color-mix(in_srgb,var(--mark-dark)_12%,transparent)]',
            ]
          : 'border-border bg-surface'),
        className,
      )}
    >
      {glyph(px)}
    </span>
  )
}

/** Draws a Simple Icons logo; backdrop fills its knocked-out parts. */
export const simpleIconGlyph = (icon: SimpleIcon, backdrop?: string) => (px: number) => (
  <svg viewBox="0 0 24 24" width={px} height={px} aria-hidden className="shrink-0">
    {backdrop && <rect x="1" y="1" width="22" height="22" fill={backdrop} />}
    <path d={icon.path} fill="currentColor" />
  </svg>
)

// ── Source control ───────────────────────────────────────────────────────────

interface GitHost {
  label: string
  icon: SimpleIcon
  color: MarkColor
}

const GIT_HOSTS: { match: RegExp; host: GitHost }[] = [
  { match: /github/, host: { label: 'GitHub', icon: siGithub, color: { light: TEXT_COLOR } } },
  { match: /gitlab/, host: { label: 'GitLab', icon: siGitlab, color: { light: '#E24329', dark: '#FC6D26' } } },
  { match: /bitbucket/, host: { label: 'Bitbucket', icon: siBitbucket, color: { light: '#0052CC', dark: '#4C9AFF' } } },
  { match: /codeberg/, host: { label: 'Codeberg', icon: siCodeberg, color: { light: '#2185D0', dark: '#4DA3E8' } } },
  { match: /forgejo/, host: { label: 'Forgejo', icon: siForgejo, color: { light: '#F06E00', dark: '#FB923C' } } },
  { match: /gitea/, host: { label: 'Gitea', icon: siGitea, color: { light: '#609926', dark: '#7DB83F' } } },
]

const GIT: GitHost = { label: 'Git', icon: siGit, color: { light: '#F05032' } }

/**
 * The git host of a repository URL, by its hostname: github.com and a GitHub
 * Enterprise host such as github.example.com both match. Any other host is Git.
 */
export function gitHost(url: string | undefined): GitHost | undefined {
  if (!url?.trim()) return undefined
  let hostname: string
  try {
    hostname = new URL(url.trim()).hostname.toLowerCase()
  } catch {
    return GIT
  }
  return GIT_HOSTS.find((h) => h.match.test(hostname))?.host ?? GIT
}

/** The logo of a repository's git host. An empty URL gets a neutral branch glyph. */
export const SourceLogo: React.FC<{ url: string | undefined; size?: MarkSize; bare?: boolean; className?: string }> = ({
  url, ...rest
}) => {
  const host = gitHost(url)
  if (!host) {
    return (
      <BrandMark
        {...rest}
        title="Git repository"
        glyph={(px) => <GitBranchIcon size={px} weight="bold" aria-hidden className="shrink-0" />}
      />
    )
  }
  return <BrandMark {...rest} title={host.label} color={host.color} glyph={simpleIconGlyph(host.icon)} />
}

// ── Triggers ─────────────────────────────────────────────────────────────────

const TRIGGER_MARK: Record<TriggerType, { label: string; color: MarkColor; Icon: typeof ClockIcon }> = {
  http: { label: 'HTTP trigger', color: { light: '#0284C7', dark: '#38BDF8' }, Icon: GlobeSimpleIcon },
  cron: { label: 'Time trigger (cron)', color: { light: '#0D9488', dark: '#2DD4BF' }, Icon: ClockIcon },
}

/** A trigger type's color, for tinting elements next to its icon such as bars. */
export const triggerColor = (type: TriggerType): MarkColor => (TRIGGER_MARK[type] ?? TRIGGER_MARK.http).color

/** A globe for an http trigger, a clock for a cron (time) trigger. */
export const TriggerIcon: React.FC<{ type: TriggerType; size?: MarkSize; bare?: boolean; className?: string }> = ({
  type, ...rest
}) => {
  const { label, color, Icon } = TRIGGER_MARK[type] ?? TRIGGER_MARK.http
  return (
    <BrandMark
      {...rest}
      title={label}
      color={color}
      glyph={(px) => <Icon size={px} weight="bold" aria-hidden className="shrink-0" />}
    />
  )
}
