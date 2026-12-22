import { backendClient, backendFetch, clusterBase } from './client'
import type { Drift, DriftMissing } from '@/types/drift'
import type { Warning } from '@/types/capp'

export interface ImageBuild {
  name: string
  namespace: string
  spec: Record<string, unknown>
  status?: Record<string, unknown>
  drift?: Drift
  warnings?: Warning[]
}

export interface ImageBuildList {
  items: ImageBuild[] | null
  missing?: DriftMissing[]
}

export interface MigrateImageBuildRequest {
  targetCluster: string
  targetNamespace: string
  deleteSource: boolean
}

export interface MigrateImageBuildResponse {
  name: string
  sourceCluster: string
  sourceNamespace: string
  targetCluster: string
  targetNamespace: string
  sourceDeleted: boolean
  warnings?: Warning[]
}

function base(cluster: string, namespace?: string) {
  return namespace
    ? `${clusterBase(cluster)}/namespaces/${encodeURIComponent(namespace)}/imagebuilds`
    : `${clusterBase(cluster)}/imagebuilds`
}

export function listImageBuilds(cluster: string, namespace?: string) {
  return backendClient<ImageBuildList>(base(cluster, namespace))
}

export function getImageBuild(cluster: string, namespace: string, name: string) {
  return backendClient<ImageBuild>(`${base(cluster, namespace)}/${encodeURIComponent(name)}`)
}

export function createImageBuild(cluster: string, namespace: string, name: string, spec: Record<string, unknown>) {
  return backendClient<ImageBuild>(base(cluster, namespace), { method: 'POST', body: JSON.stringify({ name, spec }) })
}

export function updateImageBuild(cluster: string, namespace: string, name: string, spec: Record<string, unknown>) {
  return backendClient<ImageBuild>(`${base(cluster, namespace)}/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify({ name, spec }) })
}

export function requestImageBuild(cluster: string, namespace: string, name: string, tag: string) {
  return backendFetch(`${base(cluster, namespace)}/${encodeURIComponent(name)}/rebuild`, { method: 'POST', body: JSON.stringify({ tag }) })
}

export function deleteImageBuild(cluster: string, namespace: string, name: string) {
  return backendClient<{ warnings?: Warning[] } | undefined>(`${base(cluster, namespace)}/${encodeURIComponent(name)}`, { method: 'DELETE' })
}

export function migrateImageBuild(cluster: string, namespace: string, name: string, req: MigrateImageBuildRequest) {
  return backendClient<MigrateImageBuildResponse>(`${base(cluster, namespace)}/${encodeURIComponent(name)}/migrate`, {
    method: 'POST',
    body: JSON.stringify(req),
  })
}
