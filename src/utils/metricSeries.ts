import type { MetricQueryResponse, PrometheusMatrixSeries } from '@/types/metrics'

export const METRIC_RANGES = [
  { id: '15m', label: '15m', seconds: 15 * 60, step: 15 },
  { id: '1h', label: '1h', seconds: 60 * 60, step: 30 },
  { id: '6h', label: '6h', seconds: 6 * 60 * 60, step: 60 },
  { id: '24h', label: '24h', seconds: 24 * 60 * 60, step: 120 },
] as const

export type MetricRange = (typeof METRIC_RANGES)[number]

export interface NamedSeries {
  legend: string
  samples: { time: number; value: number }[]
}

export interface ChartPoint {
  time: number
  [series: string]: number
}

export function rangeWindow(range: MetricRange, now = Date.now()): { start: number; end: number } {
  const end = Math.floor(now / 1000)
  return { start: end - range.seconds, end }
}

// Intl formatters are costly to build and charts format hundreds of ticks per render,
// so each one is built once and reused.
const numberFormats = new Map<number, Intl.NumberFormat>()

function trimNumber(value: number, digits: number): string {
  let fmt = numberFormats.get(digits)
  if (!fmt) {
    fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
    numberFormats.set(digits, fmt)
  }
  return fmt.format(value)
}

export function formatMetricValue(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—'
  if (unit === 'seconds') {
    if (value !== 0 && Math.abs(value) < 1) return `${trimNumber(value * 1000, 1)} ms`
    return `${trimNumber(value, 3)} s`
  }
  if (unit === 'pods') return trimNumber(value, 1)
  if (unit === 'requests/s') return `${trimNumber(value, 2)} req/s`
  return unit ? `${trimNumber(value, 2)} ${unit}` : trimNumber(value, 2)
}

export function formatAxisTick(value: number, unit: string): string {
  if (!Number.isFinite(value)) return ''
  if (unit === 'seconds') {
    if (value !== 0 && Math.abs(value) < 1) return `${trimNumber(value * 1000, 0)}ms`
    return `${trimNumber(value, 2)}s`
  }
  if (unit === 'pods') return trimNumber(value, 0)
  return trimNumber(value, 1)
}

const dayTimeFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

export function formatChartTime(unixSeconds: number, spanSeconds: number): string {
  const date = new Date(unixSeconds * 1000)
  if (!Number.isFinite(date.getTime())) return ''
  return (spanSeconds >= 24 * 60 * 60 ? dayTimeFormat : timeFormat).format(date)
}

function seriesLegend(
  legend: string,
  metric: Record<string, string> | undefined,
  index: number,
  total: number,
): string {
  if (total <= 1) return legend
  const extra = Object.entries(metric ?? {})
    .filter(([key]) => key !== '__name__' && key !== 'le')
    .map(([, value]) => value)
    .filter(Boolean)
    .join(', ')
  return extra ? `${legend} (${extra})` : `${legend} ${index + 1}`
}

/** Flattens a range-query response into chart lines, one or more per legend. */
export function seriesFromResponse(body: MetricQueryResponse): NamedSeries[] {
  return (body.series ?? []).flatMap((entry) => {
    if (entry.resultType !== 'matrix' || !Array.isArray(entry.result)) return []
    const result = entry.result as PrometheusMatrixSeries[]
    return result.flatMap((series, index) => {
      const samples = (series.values ?? []).flatMap(([time, raw]) => {
        const value = Number(raw)
        if (!Number.isFinite(time) || !Number.isFinite(value)) return []
        return [{ time, value }]
      })
      if (samples.length === 0) return []
      return [{ legend: seriesLegend(entry.legend, series.metric, index, result.length), samples }]
    })
  })
}

export function pointsForChart(series: NamedSeries[]): ChartPoint[] {
  const byTime = new Map<number, ChartPoint>()
  for (const line of series) {
    for (const sample of line.samples) {
      const row = byTime.get(sample.time) ?? { time: sample.time }
      row[line.legend] = sample.value
      byTime.set(sample.time, row)
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}
