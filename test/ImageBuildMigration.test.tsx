import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ImageBuildDetailPage } from '@/pages/ImageBuildPages'
import { useAuthStore } from '@/store/auth'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
})

test('ImageBuild migration sends the selected target and reports success', async () => {
  let finishMigration!: (response: Response) => void
  const migration = new Promise<Response>((resolve) => { finishMigration = resolve })
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    const path = String(url)
    if (path.endsWith('/api/v1/clusters')) return Response.json({ items: [{ name: 'cluster-a', displayName: 'Cluster A', healthy: true }, { name: 'cluster-b', displayName: 'Cluster B', healthy: true }] })
    if (path.endsWith('/api/v1/clusters/cluster-b/namespaces')) return Response.json({ items: [{ name: 'team-b' }] })
    if (path.endsWith('/migrate')) return migration
    return Response.json({ name: 'release', namespace: 'team-a', spec: { output: { image: 'registry.example/release' } } })
  })
  vi.stubGlobal('fetch', fetchMock)
  useAuthStore.getState().setCredentials('cluster-a', 'token', 'refresh')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/imagebuilds/team-a/release']}><Routes><Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} /></Routes></MemoryRouter></QueryClientProvider>)

  fireEvent.click(await screen.findByRole('button', { name: 'Migrate' }))
  const [clusterSelect, namespaceSelect] = screen.getAllByRole('combobox')
  fireEvent.change(clusterSelect, { target: { value: 'cluster-b' } })
  await screen.findByRole('option', { name: 'team-b' })
  fireEvent.change(namespaceSelect, { target: { value: 'team-b' } })
  const migrateButtons = screen.getAllByRole('button').filter((button) => button.textContent === 'Migrate')
  fireEvent.click(migrateButtons.at(-1)!)

  expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('dialog')).toBeTruthy()
  finishMigration(Response.json({ name: 'release', sourceCluster: 'cluster-a', sourceNamespace: 'team-a', targetCluster: 'cluster-b', targetNamespace: 'team-b', sourceDeleted: false }))
  expect((await screen.findByText(/ImageBuild migrated to/)).textContent).toContain('cluster-b/team-b')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/v1/clusters/cluster-a/namespaces/team-a/imagebuilds/release/migrate', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ targetCluster: 'cluster-b', targetNamespace: 'team-b', deleteSource: false }),
  })))
  client.clear()
})
