// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { ImageBuildForm } from '@/pages/ImageBuildForm'
import type { ImageBuild } from '@/api/imagebuilds'
import { getBackendUrl } from '@/lib/config'
import { useAuthStore } from '@/store/auth'

vi.mock('@/hooks/useSecrets', () => ({
  useSecrets: () => ({ data: [{ name: 'source', namespace: 'team', data: {} }, { name: 'registry', namespace: 'team', data: {} }] }),
}))

const spec = { source: { type: 'Git', git: { url: 'https://example.test/repo', revision: 'main', cloneSecret: 'source' }, contextDir: 'app' }, buildFile: { mode: 'Present' }, output: { image: 'registry.test/app', pushSecret: 'registry' }, rebuild: { mode: 'OnPush' }, onPush: { webhookSecretName: 'hook', webhookSecretKey: 'token' } }
const build = { name: 'build', namespace: 'team', spec }

afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout() })
function show(existing = false, value: ImageBuild = build, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  useAuthStore.getState().setCredentials('cluster', 'token', 'refresh')
  render(<QueryClientProvider client={client}><ImageBuildForm cluster="cluster" namespace="team" build={existing ? value : undefined} onClose={() => {}} /></QueryClientProvider>)
  return client
}

test('creates a build without a Buildfile using names only and reports warnings', async () => {
  const fetchMock = vi.fn(async () => Response.json({ ...build, warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] }))
  vi.stubGlobal('fetch', fetchMock)
  show()
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'build' } })
  fireEvent.change(screen.getByLabelText(/^Git URL/), { target: { value: 'https://example.test/repo' } })
  fireEvent.click(screen.getByRole('radio', { name: /Build from source code/ }))
  fireEvent.change(screen.getByLabelText(/^Output repository/), { target: { value: 'registry.test/app' } })
  fireEvent.change(screen.getByLabelText('Source Secret'), { target: { value: 'source' } })
  fireEvent.change(screen.getByLabelText('Registry Secret'), { target: { value: 'registry' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create ImageBuild' }))
  expect(await screen.findByText('ImageBuild created.')).toBeTruthy()
  expect(screen.getByText('Backup unavailable')).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/v1/clusters/cluster/namespaces/team/imagebuilds')
  expect(options.method).toBe('POST')
  expect(JSON.parse(options.body as string)).toEqual({ name: 'build', spec: { source: { type: 'Git', git: { url: 'https://example.test/repo', cloneSecret: 'source' } }, buildFile: { mode: 'Absent' }, output: { image: 'registry.test/app', pushSecret: 'registry' } } })
})

test('replaces complete intent, clears edited fields, and retains values after an error', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ message: 'conflict' }, { status: 409 })).mockResolvedValueOnce(Response.json(build))
  vi.stubGlobal('fetch', fetchMock)
  show(true)
  fireEvent.change(screen.getByLabelText('Git revision'), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('Registry Secret'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save configuration' }))
  expect((await screen.findByRole('alert')).textContent).toContain('conflict')
  expect((screen.getByLabelText(/^Git URL/) as HTMLInputElement).value).toBe(spec.source.git.url)
  fireEvent.click(screen.getByRole('button', { name: 'Save configuration' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const [url, options] = fetchMock.mock.calls[1] as [string, RequestInit]
  expect(url).toBe('/api/v1/clusters/cluster/namespaces/team/imagebuilds/build')
  expect(options.method).toBe('PUT')
  expect(JSON.parse(options.body as string)).toEqual({ name: 'build', spec: { ...spec, source: { ...spec.source, git: { url: spec.source.git.url, cloneSecret: 'source' } }, output: { image: 'registry.test/app' } } })
})

test('blocks replacement when the returned intent has unsupported fields', () => {
  show(true, { ...build, spec: { ...spec, unknown: true } })
  expect(screen.getByRole('alert').textContent).toContain('cannot be safely represented')
  expect(screen.queryByRole('button', { name: 'Save configuration' })).toBeNull()
})

test('invalidates the scoped ImageBuild list after creating a build', async () => {
  const fetchMock = vi.fn(async () => Response.json(build))
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const listKey = ['imagebuilds', getBackendUrl(), 'cluster', 'team']
  client.setQueryData(listKey, { items: [] })
  show(false, build, client)

  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'build' } })
  fireEvent.change(screen.getByLabelText(/^Git URL/), { target: { value: 'https://example.test/repo' } })
  fireEvent.change(screen.getByLabelText(/^Output repository/), { target: { value: 'registry.test/app' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create ImageBuild' }))

  expect(await screen.findByText('ImageBuild created.')).toBeTruthy()
  expect(client.getQueryCache().find({ queryKey: listKey })?.state.isInvalidated).toBe(true)
  expect(client.getQueryCache().find({ queryKey: ['imagebuilds', getBackendUrl(), 'cluster', 'other'] })?.state.isInvalidated).toBeUndefined()
  client.clear()
})
