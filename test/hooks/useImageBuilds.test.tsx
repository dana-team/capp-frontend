// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { imageBuildFeatureAvailable, useImageBuild } from '@/hooks/useImageBuilds'
import { BackendApiError } from '@/api/client'
import { useAuthStore } from '@/store/auth'

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
})

test('a late detail response cannot appear in a different selected scope', async () => {
  const pending = new Map<string, (response: Response) => void>()
  const fetchMock = vi.fn((url: string | URL | Request) => new Promise<Response>((resolve) => {
    pending.set(String(url), resolve)
  }))
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const { result, rerender, unmount } = renderHook(
    ({ namespace, name }) => useImageBuild(namespace, name),
    { wrapper, initialProps: { namespace: 'namespace-a', name: 'build-a' } },
  )
  const oldPath = '/api/v1/clusters/cluster-a/namespaces/namespace-a/imagebuilds/build-a'
  const newPath = '/api/v1/clusters/cluster-b/namespaces/namespace-b/imagebuilds/build-b'
  await waitFor(() => expect(pending.has(oldPath)).toBe(true))

  act(() => useAuthStore.getState().setCredentials('cluster-b', 'token', 'refresh'))
  rerender({ namespace: 'namespace-b', name: 'build-b' })
  await waitFor(() => expect(pending.has(newPath)).toBe(true))
  expect(result.current.data).toBeUndefined()

  await act(async () => {
    pending.get(newPath)!(Response.json({ name: 'build-b', namespace: 'namespace-b', spec: {} }))
  })
  await waitFor(() => expect(result.current.data?.name).toBe('build-b'))
  await act(async () => {
    pending.get(oldPath)!(Response.json({ name: 'build-a', namespace: 'namespace-a', spec: {} }))
  })
  expect(result.current.data?.name).toBe('build-b')
  unmount()
  client.clear()
})

test('ImageBuild route availability is false only for a missing route', () => {
  expect(imageBuildFeatureAvailable(undefined, new BackendApiError('not found', 404))).toBe(false)
  expect(imageBuildFeatureAvailable(undefined, new BackendApiError('forbidden', 403))).toBe(true)
  expect(imageBuildFeatureAvailable({ items: [] }, undefined)).toBe(true)
  expect(imageBuildFeatureAvailable(undefined, new Error('network failure'))).toBeUndefined()
})
