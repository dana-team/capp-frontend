import React from 'react'
import { CodeIcon } from '@phosphor-icons/react'
import {
  siBun, siDeno, siDotnet, siGnubash, siGo, siJavascript, siKotlin, siNodedotjs, siOpenjdk,
  siPerl, siPhp, siPython, siRuby, siRust, siSwift, siTensorflow, siTypescript,
  type SimpleIcon,
} from 'simple-icons'
import { cn } from '@/lib/utils'
import { BrandMark, TEXT_COLOR, simpleIconGlyph, type MarkSize } from './BrandMark'

interface Brand {
  label: string
  icon: SimpleIcon
  /** Glyph color in the light theme. */
  light: string
  /** Glyph color in the dark theme, when the light one is too dark there. */
  dark?: string
  /** Fills the knocked-out parts of the glyph, e.g. the black letters of the JS square. */
  backdrop?: string
}

const TEXT = TEXT_COLOR

const BRANDS: { match: RegExp; brand: Brand }[] = [
  { match: /^(python|py)\d*$/, brand: { label: 'Python', icon: siPython, light: '#3776AB', dark: '#5A9FD4' } },
  { match: /^(go|golang)\d*$/, brand: { label: 'Go', icon: siGo, light: '#00ADD8' } },
  { match: /^(node|nodejs)\d*$/, brand: { label: 'Node.js', icon: siNodedotjs, light: '#5FA04E' } },
  { match: /^(js|javascript)\d*$/, brand: { label: 'JavaScript', icon: siJavascript, light: '#F7DF1E', backdrop: '#1c1c1c' } },
  { match: /^(ts|typescript)\d*$/, brand: { label: 'TypeScript', icon: siTypescript, light: '#3178C6', dark: '#4A90E2' } },
  { match: /^(java|jvm|jdk|openjdk)\d*$/, brand: { label: 'Java', icon: siOpenjdk, light: '#E76F00', dark: '#F08A24' } },
  { match: /^ruby\d*$/, brand: { label: 'Ruby', icon: siRuby, light: '#CC342D', dark: '#E0533F' } },
  { match: /^php\d*$/, brand: { label: 'PHP', icon: siPhp, light: '#777BB4', dark: '#8F93D2' } },
  { match: /^(dotnet|net|csharp|cs)\d*$/, brand: { label: '.NET', icon: siDotnet, light: '#512BD4', dark: '#8A6CF0' } },
  { match: /^rust\d*$/, brand: { label: 'Rust', icon: siRust, light: TEXT } },
  { match: /^perl\d*$/, brand: { label: 'Perl', icon: siPerl, light: '#0073A1', dark: '#3AA0CF' } },
  { match: /^(tensorflow|tf)\d*$/, brand: { label: 'TensorFlow', icon: siTensorflow, light: '#FF6F00' } },
  { match: /^kotlin\d*$/, brand: { label: 'Kotlin', icon: siKotlin, light: '#7F52FF', dark: '#9B78FF' } },
  { match: /^swift\d*$/, brand: { label: 'Swift', icon: siSwift, light: '#F05138' } },
  { match: /^deno\d*$/, brand: { label: 'Deno', icon: siDeno, light: TEXT } },
  { match: /^bun\d*$/, brand: { label: 'Bun', icon: siBun, light: TEXT } },
  { match: /^(binary|bash|shell|sh)\d*$/, brand: { label: 'Bash', icon: siGnubash, light: '#4EAA25', dark: '#62C236' } },
]

/**
 * The language of a flavor name. Flavors are backend config, so the name is
 * matched by its parts: "python", "python3", "python-3.12" and "go-1.23" all match.
 */
export function flavorBrand(flavor: string | undefined): Brand | undefined {
  if (!flavor) return undefined
  const parts = flavor.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  for (const part of parts) {
    const hit = BRANDS.find((b) => b.match.test(part))
    if (hit) return hit.brand
  }
  return undefined
}

/** A flavor name for display, with dots for its dashes (python3-13 → python3.13). */
export function flavorName(flavor: string): string {
  return flavor.replace(/-/g, '.')
}

/** CSS variables --flavor and --flavor-dark with the brand colors, for tinting nearby elements. */
export function flavorVars(flavor: string | undefined): React.CSSProperties | undefined {
  const brand = flavorBrand(flavor)
  if (!brand) return undefined
  return { '--flavor': brand.light, '--flavor-dark': brand.dark ?? brand.light } as React.CSSProperties
}

/**
 * The logo of a flavor's language on a tile tinted with the brand color. An
 * unknown or empty flavor gets a neutral code glyph, so rows stay aligned.
 */
export const FlavorLogo: React.FC<{
  flavor: string | undefined
  /** sm for text rows, md for pickers and lists, lg for stat tiles. */
  size?: MarkSize
  /** Draws the glyph without its tinted tile, for inline text. */
  bare?: boolean
  className?: string
}> = ({ flavor, ...rest }) => {
  const brand = flavorBrand(flavor)
  if (!brand) {
    return (
      <BrandMark
        {...rest}
        title={flavor ? `${flavorName(flavor)} (custom)` : 'Custom runtime'}
        glyph={(px) => <CodeIcon size={px} weight="bold" aria-hidden className="shrink-0" />}
      />
    )
  }
  return (
    <BrandMark
      {...rest}
      title={brand.label}
      color={{ light: brand.light, dark: brand.dark }}
      glyph={simpleIconGlyph(brand.icon, brand.backdrop)}
    />
  )
}

/** A flavor name with its logo in front, for list cells, badges and fact rows. */
export const FlavorLabel: React.FC<{
  flavor: string | undefined
  /** Shown when the flavor is empty. */
  fallback?: string
  className?: string
}> = ({ flavor, fallback = 'custom', className }) => (
  <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
    <FlavorLogo flavor={flavor} size="sm" bare />
    <span className="truncate">{flavor ? flavorName(flavor) : fallback}</span>
  </span>
)

/**
 * A radio group of flavor tiles. A native select cannot show logos, and the
 * flavor list is short, so every choice is visible at once.
 */
export const FlavorPicker: React.FC<{
  flavors: string[]
  value: string
  onChange: (flavor: string) => void
  isLoading?: boolean
  error?: string
  required?: boolean
  className?: string
}> = ({ flavors, value, onChange, isLoading, error, required, className }) => {
  const name = React.useId()
  return (
    <fieldset className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <legend className="mb-1.5 font-sans text-sm font-medium text-text-secondary">
        Flavor
        {required && <span className="ml-1 text-danger">*</span>}
      </legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {isLoading && flavors.length === 0 &&
          Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-[52px] animate-pulse rounded-lg border border-border-subtle bg-surface" />
          ))}
        {flavors.map((flavor) => {
          const checked = flavor === value
          return (
            <label
              key={flavor}
              className={cn(
                'group relative flex cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 transition-colors',
                'has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-primary',
                checked
                  ? 'border-primary bg-primary-subtle'
                  : error ? 'border-danger/60 hover:border-danger' : 'border-border hover:border-text/40',
              )}
            >
              <input
                type="radio"
                name={name}
                value={flavor}
                checked={checked}
                onChange={() => onChange(flavor)}
                className="sr-only"
              />
              <FlavorLogo flavor={flavor} size="md" />
              <span className="min-w-0 flex-1 truncate font-mono text-sm text-text">{flavorName(flavor)}</span>
              <span
                aria-hidden
                className={cn(
                  'h-3.5 w-3.5 shrink-0 rounded-full border transition-colors',
                  checked ? 'border-[4px] border-primary bg-card' : 'border-border group-hover:border-text/40',
                )}
              />
            </label>
          )
        })}
        {!isLoading && flavors.length === 0 && (
          <p className="col-span-full text-xs text-text-muted">The backend lists no flavors.</p>
        )}
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </fieldset>
  )
}
