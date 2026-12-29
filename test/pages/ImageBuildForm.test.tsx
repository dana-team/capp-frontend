// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

test('preserves a configured webhook secret and its custom key on edit', async () => {
  const withWebhook = { ...build, spec: { ...spec, rebuild: undefined, onPush: undefined, gitWebhook: { secretName: 'hook', secretKey: 'custom-key' } } }
  const fetchMock = vi.fn(async () => Response.json(withWebhook))
  vi.stubGlobal('fetch', fetchMock)
  show(true, withWebhook)
  expect((screen.getByLabelText(/^Git webhook Secret key/) as HTMLInputElement).value).toBe('custom-key')
  fireEvent.click(screen.getByRole('button', { name: 'Save configuration' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalled())
  const options = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
  expect(JSON.parse(options.body as string).spec.gitWebhook).toEqual({ secretName: 'hook', secretKey: 'custom-key' })
})

test('creates and selects a Git secret from the source dropdown', async () => {
  const fetchMock = vi.fn(async () => Response.json({ name: 'git-auth' }))
  vi.stubGlobal('fetch', fetchMock)
  show()
  fireEvent.change(screen.getByLabelText('Source Secret'), { target: { value: '__create_secret__' } })
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'git-auth' } })
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText(/^Password or token/), { target: { value: 'token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  await waitFor(() => expect((screen.getByLabelText('Source Secret') as HTMLSelectElement).value).toBe('git-auth'))
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('keeps the secret dialog open while creation is pending', async () => {
  let resolveRequest!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveRequest = resolve })))
  show()
  fireEvent.change(screen.getByLabelText('Source Secret'), { target: { value: '__create_secret__' } })
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'git-auth' } })
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'user' } })
  fireEvent.change(screen.getByLabelText(/^Password or token/), { target: { value: 'token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByRole('dialog')).toBeTruthy()
  await act(async () => resolveRequest(Response.json({ name: 'git-auth', warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] })))
  expect(await screen.findByText('Backup unavailable')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect((screen.getByLabelText('Source Secret') as HTMLSelectElement).value).toBe('git-auth')
})


test('configures and removes the Git webhook reference', async () => {
  const fetchMock = vi.fn(async () => Response.json(build))
  vi.stubGlobal('fetch', fetchMock)
  const withoutTrigger = { ...build, spec: { ...spec, rebuild: undefined, onPush: undefined } }
  show(true, withoutTrigger)
  fireEvent.change(screen.getByLabelText('Git webhook Secret'), { target: { value: 'source' } })
  fireEvent.change(screen.getByLabelText(/^Git webhook Secret key/), { target: { value: 'custom' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save configuration' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).spec.gitWebhook).toEqual({ secretName: 'source', secretKey: 'custom' })
  fireEvent.change(screen.getByLabelText('Git webhook Secret'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save configuration' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  expect(JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string).spec.gitWebhook).toBeUndefined()
})
