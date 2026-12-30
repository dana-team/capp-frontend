import { BackendApiError, backendClient, clusterBase, isAccessDenied } from '@/api/client'
import type { MetricListResponse, MetricQueryResponse, MetricTarget } from '@/types/metrics'

const COLLECTION: Record<MetricTarget['kind'], string> = {
  Capp: 'capps',
  Function: 'cfunc/functions',
}

function metricsPath({ kind, namespace, name }: MetricTarget): string {
  return `${clusterBase()}/namespaces/${encodeURIComponent(namespace)}/${COLLECTION[kind]}/${encodeURIComponent(name)}/metrics`
}

/**
 * Metrics are unavailable when access is denied, when none are configured (501), or when
 * the backend is older than the route (404).
 */
export function isMetricsUnavailable(error: unknown): boolean {
  return isAccessDenied(error) || (error instanceof BackendApiError && (error.status === 501 || error.status === 404))
}

export function listMetrics(target: MetricTarget): Promise<MetricListResponse> {
  return backendClient<MetricListResponse>(metricsPath(target))
}

/** Range query for one configured metric. start and end are Unix seconds; step is seconds. */
export function queryMetricRange(
  target: MetricTarget,
  metric: string,
  start: number,
  end: number,
  step: number,
): Promise<MetricQueryResponse> {
  const params = new URLSearchParams({
    start: String(start),
    end: String(end),
    step: String(step),
  })
  return backendClient<MetricQueryResponse>(
    `${metricsPath(target)}/${encodeURIComponent(metric)}?${params.toString()}`,
  )
}
