import { useQuery } from '@tanstack/react-query'
import { getImageBuild, listImageBuilds } from '@/api/imagebuilds'
import { BackendApiError } from '@/api/client'
import { getBackendUrl } from '@/lib/config'
import { useAuthStore } from '@/store/auth'
import { DEFAULT_REFETCH_MS } from '@/lib/query'
import { isAccessDenied } from '@/api/client'

export function imageBuildFeatureAvailable(data: unknown, error: unknown): boolean | undefined {
  if (data !== undefined) return true
  if (error instanceof BackendApiError && error.status === 404) return false
  if (error instanceof BackendApiError) return true
  return undefined
}

export function useImageBuilds(namespace: string | undefined, sourceCluster?: string) {
  const selectedCluster = useAuthStore((s) => s.cluster)
  const cluster = sourceCluster ?? selectedCluster
  return useQuery({
    queryKey: ['imagebuilds', getBackendUrl(), cluster, namespace],
    queryFn: () => listImageBuilds(cluster, namespace),
    enabled: Boolean(cluster),
  })
}

export function useImageBuild(namespace: string | undefined, name: string) {
  const cluster = useAuthStore((s) => s.cluster)
  return useQuery({
    queryKey: ['imagebuild', getBackendUrl(), cluster, namespace, name],
    queryFn: () => getImageBuild(cluster, namespace!, name),
    enabled: Boolean(cluster && namespace && name),
    refetchInterval: (query) => isAccessDenied(query.state.error) ? false : DEFAULT_REFETCH_MS,
  })
}
