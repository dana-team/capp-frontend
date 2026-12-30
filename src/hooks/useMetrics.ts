import { useQuery } from '@tanstack/react-query'
import { isMetricsUnavailable, listMetrics, queryMetricRange } from '@/api/metrics'
import { getBackendUrl } from '@/lib/config'
import { createReadQueryPolicy } from '@/lib/query'
import { useAuthStore } from '@/store/auth'
import type { MetricTarget } from '@/types/metrics'
import { rangeWindow, type MetricRange } from '@/utils/metricSeries'

export function useMetrics(target: MetricTarget) {
  const { kind, namespace, name } = target
  const cluster = useAuthStore((s) => s.cluster)
  return useQuery({
    ...createReadQueryPolicy(isMetricsUnavailable),
    queryKey: ['metrics', getBackendUrl(), cluster, kind, namespace, name],
    queryFn: () => listMetrics(target),
    enabled: Boolean(cluster && namespace && name),
    staleTime: 60_000,
  })
}

export function useMetricRange(target: MetricTarget, metric: string, range: MetricRange) {
  const { kind, namespace, name } = target
  const cluster = useAuthStore((s) => s.cluster)
  return useQuery({
    ...createReadQueryPolicy(isMetricsUnavailable, 30_000),
    queryKey: ['metric-range', getBackendUrl(), cluster, kind, namespace, name, metric, range.id],
    queryFn: () => {
      const { start, end } = rangeWindow(range)
      return queryMetricRange(target, metric, start, end, range.step)
    },
    enabled: Boolean(cluster && namespace && name && metric),
    staleTime: 10_000,
  })
}
