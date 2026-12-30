import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  type ChartPoint,
  type MetricRange,
  formatAxisTick,
  formatChartTime,
  formatMetricValue,
} from '@/utils/metricSeries'

/**
 * A small SVG line chart: horizontal grid, time and value axes, a legend and a hover
 * tooltip. Drawn by hand rather than with a charting library, so a chart costs one
 * render of a few paths instead of a cascade of layout passes and a large bundle.
 */

const SERIES_TOKENS = ['--primary', '--warning', '--success', '--danger'] as const

function readToken(token: string, fallback: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  return raw ? `hsl(${raw})` : fallback
}

function useChartTheme() {
  const read = () => ({
    series: SERIES_TOKENS.map((token) => readToken(token, 'hsl(166 39% 55%)')),
    grid: readToken('--border-subtle', 'hsl(167 13% 14%)'),
    axis: readToken('--border', 'hsl(168 12% 17%)'),
    tick: readToken('--text-muted', 'hsl(168 7% 56%)'),
    popover: readToken('--popover', 'hsl(171 11% 12%)'),
    text: readToken('--text', 'hsl(160 15% 88%)'),
  })
  const [theme, setTheme] = useState(read)
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return theme
}

/** Plot margins in px: room for the value labels on the left and the time labels below. */
const M = { top: 8, right: 12, bottom: 24, left: 68 }
const LEGEND_H = 24
const TICK = 6

/** A round step (1, 2, 2.5 or 5 times a power of ten) giving about `count` steps over `span`. */
function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag
}

function valueTicks(max: number, integers: boolean): number[] {
  const top = max > 0 ? max : 1
  let step = niceStep(top, 5)
  if (integers) step = Math.max(1, Math.ceil(step))
  const ticks: number[] = []
  for (let v = 0; v < top + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)))
  return ticks
}

const TIME_STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400]

function timeTicks(t0: number, t1: number, maxCount: number): number[] {
  const span = t1 - t0
  if (span <= 0) return [t0]
  const step = TIME_STEPS.find((s) => span / s <= maxCount) ?? TIME_STEPS[TIME_STEPS.length - 1]
  const ticks: number[] = []
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) ticks.push(t)
  return ticks
}

/** Index of the point whose time is nearest to `time` (points are sorted by time). */
function nearest(points: ChartPoint[], time: number): number {
  let lo = 0
  let hi = points.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].time < time) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && time - points[lo - 1].time < points[lo].time - time) return lo - 1
  return lo
}

interface MetricLineChartProps {
  points: ChartPoint[]
  legends: string[]
  unit: string
  range: MetricRange
}

const MetricLineChart: React.FC<MetricLineChartProps> = ({ points, legends, unit, range }) => {
  const theme = useChartTheme()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(0)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      setWidth(el.clientWidth)
      setHeight(el.clientHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const svgH = Math.max(0, height - LEGEND_H)
  const plotW = Math.max(1, width - M.left - M.right)
  const plotH = Math.max(1, svgH - M.top - M.bottom)

  const geometry = useMemo(() => {
    const t0 = points[0]?.time ?? 0
    const t1 = points[points.length - 1]?.time ?? 0
    let max = 0
    for (const p of points) for (const l of legends) if (Number.isFinite(p[l]) && p[l] > max) max = p[l]
    const yTicks = valueTicks(max, unit === 'pods')
    const yTop = yTicks[yTicks.length - 1] || 1
    const x = (t: number) => M.left + (t1 > t0 ? ((t - t0) / (t1 - t0)) * plotW : plotW / 2)
    const y = (v: number) => M.top + plotH - (v / yTop) * plotH
    const paths = legends.map((legend) => {
      let d = ''
      for (const p of points) {
        const v = p[legend]
        if (!Number.isFinite(v)) continue // connect across gaps
        d += `${d ? 'L' : 'M'}${x(p.time).toFixed(1)} ${y(v).toFixed(1)}`
      }
      return d
    })
    const xTicks = timeTicks(t0, t1, Math.max(2, Math.floor(plotW / 90)))
    return { t0, t1, x, y, yTicks, xTicks, paths }
  }, [points, legends, unit, plotW, plotH])

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (points.length === 0) return
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    const { t0, t1 } = geometry
    const time = t0 + ((px - M.left) / plotW) * (t1 - t0)
    setHover(nearest(points, time))
  }

  const color = (i: number) => theme.series[i % theme.series.length]
  const hovered = hover === null ? null : points[hover]
  const hoverX = hovered ? geometry.x(hovered.time) : 0

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      {width > 0 && svgH > 0 && (
        <svg
          width={width}
          height={svgH}
          className="block touch-none select-none"
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHover(null)}
        >
          {geometry.yTicks.map((v) => (
            <g key={`y${v}`}>
              <line x1={M.left} x2={M.left + plotW} y1={geometry.y(v)} y2={geometry.y(v)} stroke={theme.grid} />
              <line x1={M.left - TICK} x2={M.left} y1={geometry.y(v)} y2={geometry.y(v)} stroke={theme.axis} />
              <text x={M.left - TICK - 3} y={geometry.y(v)} dy="0.35em" textAnchor="end" fontSize={11} fill={theme.tick}>
                {formatAxisTick(v, unit)}
              </text>
            </g>
          ))}
          <line x1={M.left} x2={M.left} y1={M.top} y2={M.top + plotH} stroke={theme.axis} />
          <line x1={M.left} x2={M.left + plotW} y1={M.top + plotH} y2={M.top + plotH} stroke={theme.axis} />
          {geometry.xTicks.map((t) => (
            <g key={`x${t}`}>
              <line x1={geometry.x(t)} x2={geometry.x(t)} y1={M.top + plotH} y2={M.top + plotH + TICK} stroke={theme.axis} />
              <text x={geometry.x(t)} y={M.top + plotH + TICK + 11} textAnchor="middle" fontSize={11} fill={theme.tick}>
                {formatChartTime(t, range.seconds)}
              </text>
            </g>
          ))}
          {geometry.paths.map((d, i) => (
            <path key={legends[i]} d={d} fill="none" stroke={color(i)} strokeWidth={2} strokeLinejoin="round" />
          ))}
          {hovered && (
            <g pointerEvents="none">
              <line x1={hoverX} x2={hoverX} y1={M.top} y2={M.top + plotH} stroke={theme.axis} />
              {legends.map((legend, i) =>
                Number.isFinite(hovered[legend]) ? (
                  <circle key={legend} cx={hoverX} cy={geometry.y(hovered[legend])} r={3.5} fill={color(i)} stroke={theme.popover} strokeWidth={1.5} />
                ) : null,
              )}
            </g>
          )}
          {/* Transparent hit area over the plot so hover works between lines too. */}
          <rect x={M.left} y={M.top} width={plotW} height={plotH} fill="transparent" />
        </svg>
      )}

      {hovered && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-[8rem] px-2.5 py-1.5"
          style={{
            left: hoverX + 12 + 160 > width ? undefined : hoverX + 12,
            right: hoverX + 12 + 160 > width ? width - hoverX + 12 : undefined,
            background: theme.popover,
            border: `1px solid ${theme.axis}`,
            borderRadius: 3,
            fontSize: 12,
            color: theme.text,
          }}
        >
          <div style={{ color: theme.tick }}>{formatChartTime(hovered.time, range.seconds)}</div>
          {legends.map((legend, i) =>
            Number.isFinite(hovered[legend]) ? (
              <div key={legend} style={{ color: color(i) }}>
                {legend} : <span style={{ color: theme.text }}>{formatMetricValue(hovered[legend], unit)}</span>
              </div>
            ) : null,
          )}
        </div>
      )}

      <div className="flex h-6 flex-wrap items-center justify-center gap-x-4 text-xs" style={{ color: theme.tick }}>
        {legends.map((legend, i) => (
          <span key={legend} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ background: color(i) }} aria-hidden />
            {legend}
          </span>
        ))}
      </div>
    </div>
  )
}

export default MetricLineChart
