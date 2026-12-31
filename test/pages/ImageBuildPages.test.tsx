// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { ImageBuildDetailPage, ImageBuildListPage, Observations } from '@/pages/ImageBuildPages'
import { useAuthStore } from '@/store/auth'
import { getBackendUrl } from '@/lib/config'

let selectedNamespace = 'team-a'
vi.mock('@/context/NamespaceContext', () => ({
  useNamespaceContext: () => ({ selectedNamespace, setSelectedNamespace: (namespace: string) => { selectedNamespace = namespace } }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
  selectedNamespace = 'team-a'
})

test('detail links keep their namespace when the selected namespace changes', async () => {
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    const path = String(url)
    const build = { name: 'release', namespace: 'team-a', spec: {} }
    return Response.json(path.endsWith('/imagebuilds') ? { items: [build] } : build)
  })
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const list = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds']}><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)
  const link = await screen.findByRole('link', { name: 'release' })
  expect(link.getAttribute('href')).toBe('/imagebuilds/team-a/release')
  list.unmount()

  selectedNamespace = 'team-b'
  const detail = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/clusters/cluster-a/namespaces/team-a/imagebuilds/release', expect.anything()))
  expect(await screen.findByText('cluster-a / team-a')).toBeTruthy()
  selectedNamespace = 'team-c'
  detail.rerender(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  expect(screen.getByText('cluster-a / team-a')).toBeTruthy()
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/namespaces/team-c/'))).toBe(false)
  detail.unmount()
  client.clear()
})

test('an empty list still shows missing resources and restore actions', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    items: [],
    missing: [{ name: 'removed-build', namespace: 'team-a', drift: { state: 'missing' } }],
  })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  expect(await screen.findByText('No ImageBuilds in this namespace.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Deleted from cluster/ }))
  expect(screen.getByText('removed-build')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Forget' })).toBeTruthy()
  expect(screen.queryByText('Deleted from cluster', { selector: '[title]' })).toBeNull()
  client.clear()
})

test('all namespaces uses the cluster-wide ImageBuild list', async () => {
  selectedNamespace = ''
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    const path = String(url)
    if (path.endsWith('/namespaces')) return Response.json({ items: [{ name: 'team-a' }, { name: 'team-b' }] })
    if (path.includes('/namespaces/team-b/imagebuilds')) return Response.json({ message: 'forbidden' }, { status: 403 })
    return Response.json({ items: [{ name: 'release', namespace: 'team-a', spec: {} }] })
  })
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  expect(await screen.findByRole('link', { name: 'release' })).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/clusters/cluster-a/imagebuilds', expect.anything())
  expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/namespaces/team-b/imagebuilds'), expect.anything())
  client.clear()
})

test('returning to the ImageBuilds route closes the inline create form', () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds?creating=team-a']}><Link to="/imagebuilds">ImageBuilds</Link><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  expect(screen.getByRole('heading', { name: 'Create ImageBuild' })).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'ImageBuilds' }))
  expect(screen.queryByRole('heading', { name: 'Create ImageBuild' })).toBeNull()
  client.clear()
})

test('failed ImageBuild rows show the build condition message', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [{
    name: 'release', namespace: 'team-a', spec: { output: { image: 'registry.example/release' } },
    status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled' }, { type: 'BuildSucceeded', status: 'False', reason: 'BuildRunFailed', message: 'Build failed while executing build steps' }] },
  }] })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  expect(await screen.findByText('Build failed while executing build steps')).toBeTruthy()
  client.clear()
})

test('build outcomes and status sorting use the build condition', async () => {
  const conditions = (status: string, reason: string) => [
    { type: 'Ready', status: 'True', reason: 'Reconciled' },
    { type: 'BuildSucceeded', status, reason },
  ]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [
    { name: 'success', namespace: 'team-a', spec: {}, status: { conditions: conditions('True', 'BuildRunSucceeded') } },
    { name: 'running', namespace: 'team-a', spec: {}, status: { conditions: conditions('Unknown', 'BuildRunRunning') } },
    { name: 'failed', namespace: 'team-a', spec: {}, status: { conditions: conditions('False', 'BuildRunFailed') } },
    { name: 'pending', namespace: 'team-a', spec: {} },
  ] })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  await screen.findByRole('link', { name: 'success' })
  for (const [name, label] of [['success', 'Succeeded'], ['running', 'Running'], ['failed', 'Failed'], ['pending', 'Pending / unknown']]) {
    expect(within(screen.getByRole('link', { name }).closest('tr')!).getByText(label)).toBeTruthy()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Sort by Status' }))
  expect([...document.querySelectorAll('tbody tr a')].map((link) => link.textContent)).toEqual(['failed', 'pending', 'running', 'success'])
  client.clear()
})

test('current build observations retain reconciliation errors separately', () => {
  render(<Observations status={{ conditions: [
    { type: 'Ready', status: 'False', reason: 'MissingPolicy', message: 'Policy is missing' },
    { type: 'BuildSucceeded', status: 'True', reason: 'BuildRunSucceeded' },
  ] }} />)

  expect(screen.getByText('Succeeded')).toBeTruthy()
  expect(screen.getByText('Reconciliation error: Policy is missing')).toBeTruthy()
})

test('current build observations show progress and latest run details', () => {
  render(<Observations status={{
    conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled' }, { type: 'BuildSucceeded', status: 'Unknown', reason: 'BuildRunRunning', message: 'Build is running' }],
    lastBuildRunRef: 'release-run-4', buildRunCounter: 4,
  }} />)

  expect(screen.getByText('Running')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Status conditions/ }))
  expect(screen.getByText('BuildRunRunning')).toBeTruthy()
  expect(screen.getByText('Build is running')).toBeTruthy()
  expect(screen.getByText('release-run-4')).toBeTruthy()
  expect(screen.getByText('4')).toBeTruthy()
})

test('ImageBuild columns sort ascending by default and toggle direction on click', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [
    { name: 'zulu', namespace: 'team-a', spec: { output: { image: 'registry.example/zulu' } } },
    { name: 'alpha', namespace: 'team-a', spec: { output: { image: 'registry.example/alpha' } } },
  ] })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter><ImageBuildListPage /></MemoryRouter></QueryClientProvider>)

  await screen.findByRole('link', { name: 'alpha' })
  const names = () => [...document.querySelectorAll('tbody tr a')].map((link) => link.textContent)
  expect(names()).toEqual(['alpha', 'zulu'])
  fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
  expect(names()).toEqual(['zulu', 'alpha'])
  fireEvent.click(screen.getByRole('button', { name: 'Sort by Output repository' }))
  expect(names()).toEqual(['alpha', 'zulu'])
  client.clear()
})

test.each([
  { status: 403, message: 'Access denied: forbidden', bodyMessage: 'forbidden' },
  { status: 404, message: 'ImageBuild not found: missing', bodyMessage: 'missing' },
])('detail reads distinguish HTTP $status errors', async ({ status, message, bodyMessage }) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: bodyMessage }, { status })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  expect((await screen.findByRole('alert')).textContent).toContain(message)
  client.clear()
})

test('deletion requires confirmation and keeps the selected build visible on failure', async () => {
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => options?.method === 'DELETE'
    ? Response.json({ message: 'forbidden' }, { status: 403 })
    : Response.json({ name: 'release', namespace: 'team-a', spec: {} }))
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  fireEvent.click(await screen.findByRole('button', { name: 'Delete build' }))
  expect(screen.getByRole('alertdialog').textContent).toContain('release')
  expect(screen.getByRole('alertdialog').textContent).toContain('cluster-a')
  expect(screen.getByRole('alertdialog').textContent).toContain('team-a')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Delete build' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText(/Access denied: forbidden/)).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/clusters/cluster-a/namespaces/team-a/imagebuilds/release', expect.objectContaining({ method: 'DELETE' }))
  expect(screen.getByText('cluster-a / team-a')).toBeTruthy()
  client.clear()
})

test('successful deletion refreshes the scoped list and displays its warning', async () => {
  const fetchMock = vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
    if (options?.method === 'DELETE') return Response.json({ warnings: [{ code: 'BACKUP', message: 'Backup failed' }] })
    return String(url).endsWith('/imagebuilds') ? Response.json({ items: [] }) : Response.json({ name: 'release', namespace: 'team-a', spec: {} })
  })
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const listKey = ['imagebuilds', getBackendUrl(), 'cluster-a', 'team-a']
  client.setQueryData(listKey, { items: [{ name: 'release', namespace: 'team-a', spec: {} }] })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds" element={<ImageBuildListPage />} /><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  fireEvent.click(await screen.findByRole('button', { name: 'Delete build' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText('Backup failed')).toBeTruthy()
  expect(await screen.findByText('No ImageBuilds in this namespace.')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'release' })).toBeNull()
  expect(client.getQueryData(['imagebuild', getBackendUrl(), 'cluster-a', 'team-a', 'release'])).toBeUndefined()
  client.clear()
})

test('successful deletion handles an empty response body', async () => {
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => options?.method === 'DELETE'
    ? new Response(null, { status: 204 })
    : Response.json({ name: 'release', namespace: 'team-a', spec: {} }))
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds" element={<ImageBuildListPage />} /><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  fireEvent.click(await screen.findByRole('button', { name: 'Delete build' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText('No ImageBuilds in this namespace.')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  client.clear()
})

test('a failed refresh marks retained observations stale', async () => {
  let requestCount = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
    if (!String(url).endsWith('/imagebuilds/release')) return Response.json({ items: [] })
    requestCount += 1
    if (requestCount > 1) return Response.json({ message: 'backend unavailable' }, { status: 503 })
    return Response.json({
      name: 'release',
      namespace: 'team-a',
      spec: {},
      status: { latestImage: 'registry.example/release@sha256:abc123' },
    })
  }))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  fireEvent.click(await screen.findByRole('button', { name: 'Last successful image' }))
  expect(screen.getByText('sha256:abc123')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
  await act(async () => { await client.refetchQueries({ queryKey: ['imagebuild', getBackendUrl(), 'cluster-a', 'team-a', 'release'] }) })
  expect(await screen.findByText(/retained observations are stale/)).toBeTruthy()
  expect(screen.getByText('registry.example/release')).toBeTruthy()
  expect(screen.getByText('sha256:abc123')).toBeTruthy()
  client.clear()
})

test('requests an unchanged tag for the selected OnPush build and refreshes observations', async () => {
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => options?.method === 'POST'
    ? Response.json({ accepted: true }, { status: 202 })
    : Response.json({ name: 'release', namespace: 'team-a', spec: { rebuild: { mode: 'OnPush' } } }))
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const listKey = ['imagebuilds', getBackendUrl(), 'cluster-a', 'team-a']
  client.setQueryData(listKey, { items: [] })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  const input = await screen.findByLabelText(/Output tag/) as HTMLInputElement
  expect(input.required).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Request build' }))
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0)
  fireEvent.change(input, { target: { value: ' Release-1 ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Request build' }))
  expect(await screen.findByText(/Build request accepted by the backend/)).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/clusters/cluster-a/namespaces/team-a/imagebuilds/release/rebuild', expect.objectContaining({ method: 'POST', body: JSON.stringify({ tag: ' Release-1 ' }) }))
  await waitFor(() => expect(fetchMock.mock.calls.filter(([, options]) => !options?.method).length).toBeGreaterThan(1))
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true)
  client.clear()
})

test('keeps the submitted tag fixed until the request finishes', async () => {
  let acceptRequest!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { acceptRequest = resolve })
  vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, options?: RequestInit) => options?.method === 'POST'
    ? response
    : Response.json({ name: 'release', namespace: 'team-a', spec: {} })))
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  const input = await screen.findByLabelText(/Output tag/) as HTMLInputElement
  fireEvent.change(input, { target: { value: 'release-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Request build' }))
  expect(input.disabled).toBe(true)
  acceptRequest(Response.json({ accepted: true }, { status: 202 }))
  expect(await screen.findByText(/Build request accepted by the backend/)).toBeTruthy()
  await waitFor(() => expect(input.disabled).toBe(false))
  expect(input.value).toBe('release-1')
  client.clear()
})

test.each([
  [400, 'Invalid build request'], [403, 'Access denied'], [405, 'Build requests are unsupported'],
  [409, 'retry later'],
  [503, 'Build request failed'], [0, 'transport error'],
])('reports request failure %i without acceptance and allows a retry', async (status, label) => {
  const fetchMock = vi.fn(async (_url: string | URL | Request, options?: RequestInit) => {
    if (options?.method !== 'POST') return Response.json({ name: 'release', namespace: 'team-a', spec: {} })
    if (!status) throw new Error('network unavailable')
    return Response.json({ message: 'backend detail' }, { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  const input = await screen.findByLabelText(/Output tag/) as HTMLInputElement
  fireEvent.change(input, { target: { value: 'release-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Request build' }))
  expect((await screen.findByRole('alert')).textContent).toContain(label)
  expect(screen.queryByText(/Build request accepted/)).toBeNull()
  expect(input.value).toBe('release-1')
  expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
  expect((screen.getByRole('button', { name: 'Request build' }) as HTMLButtonElement).disabled).toBe(false)
  client.clear()
})
