import React, { useEffect, useRef, useState } from 'react'
import { CircleNotchIcon } from '@phosphor-icons/react'
import { isMetricsUnavailable } from '@/api/metrics'
import { SectionSheet } from '@/components/layout/DetailParts'
import { Button } from '@/components/ui/button'
import { useMetricRange, useMetrics } from '@/hooks/useMetrics'
import MetricLineChart from './MetricLineChart'
import type { MetricInfo, MetricTarget } from '@/types/metrics'
import {
  METRIC_RANGES,
  type MetricRange,
  pointsForChart,
  seriesFromResponse,
} from '@/utils/metricSeries'

const MetricChart: React.FC<{
  target: MetricTarget
  metric: MetricInfo
  range: MetricRange
}> = ({ target, metric, range }) => {
  const result = useMetricRange(target, metric.name, range)
  const unit = metric.unit ?? ''

  const series = result.data ? seriesFromResponse(result.data) : []
  const points = pointsForChart(series)
  const legends = series.map((line) => line.legend)
  const pending = result.isPending
  const error = result.error

  if (isMetricsUnavailable(error)) return null

  return (
    <div className="rounded-lg border border-border-subtle p-4">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="font-display text-base font-medium text-text first-letter:uppercase">{metric.name}</h3>
        {unit && <span className="text-xs text-text-muted">{unit}</span>}
      </div>
      {metric.description && <p className="mb-3 text-xs text-text-muted">{metric.description}</p>}

      {pending && points.length === 0 && (
        <div className="flex h-[220px] items-center justify-center gap-2 text-sm text-text-muted">
          <CircleNotchIcon size={14} className="animate-spin" />
          Loading samples…
        </div>
      )}

      {!pending && points.length === 0 && (
        <div className={`flex h-[220px] items-center justify-center rounded-lg border border-dashed border-border px-4 text-center text-sm break-words ${error instanceof Error ? 'text-danger' : 'text-text-muted'}`}>
          {error instanceof Error ? error.message : 'No samples in this window.'}
        </div>
      )}

      {points.length > 0 && (
        <div className="h-[260px] w-full min-w-0" role="img" aria-label={`${metric.name} chart`}>
          <MetricLineChart points={points} legends={legends} unit={unit} range={range} />
        </div>
      )}

      {error instanceof Error && points.length > 0 && (
        <p className="mt-2 text-xs text-danger">{error.message}</p>
      )}
    </div>
  )
}

/**
 * Mounts a chart (its query, polling and render) only once it comes near the viewport,
 * so opening a page does not fetch or draw charts nobody has scrolled to.
 */
const WhenNearView: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true)
      },
      { rootMargin: '200px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  if (seen) return <>{children}</>
  return <div ref={ref} className="h-[320px] rounded-lg border border-border-subtle" aria-hidden />
}

/** The metric charts of a Capp or Function. Hidden when the backend serves none. */
export const MetricsSection: React.FC<MetricTarget> = (target) => {
  const metrics = useMetrics(target)
  const [rangeId, setRangeId] = useState<MetricRange['id']>('1h')
  const range = METRIC_RANGES.find((item) => item.id === rangeId) ?? METRIC_RANGES[1]

  if (metrics.isPending) return null
  if (isMetricsUnavailable(metrics.error)) return null

  const items = metrics.data?.items ?? []

  return (
    <SectionSheet title="Metrics" defaultOpen={false}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-secondary">Metrics for this {target.kind}.</p>
        <div className="flex gap-1" role="group" aria-label="Time range">
          {METRIC_RANGES.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={item.id === range.id ? 'primary' : 'secondary'}
              onClick={() => setRangeId(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>

      {metrics.isError && (
        <p className="text-sm text-danger">{metrics.error.message}</p>
      )}

      {metrics.data && items.length === 0 && (
        <p className="text-sm text-text-secondary">No metrics are configured for this {target.kind}.</p>
      )}

      {items.length > 0 && (
        <div className="flex flex-col gap-4">
          {items.map((metric) => (
            <WhenNearView key={metric.name}>
              <MetricChart target={target} metric={metric} range={range} />
            </WhenNearView>
          ))}
        </div>
      )}
    </SectionSheet>
  )
}
