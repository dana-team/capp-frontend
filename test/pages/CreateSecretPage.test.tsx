// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { CreateSecretPage } from '@/pages/CreateSecretPage'

const scope = vi.hoisted(() => ({ namespace: 'team', createSecret: vi.fn(), failure: null as null | { error: Error; variables: { req: { type: string } } } }))
vi.mock('@/context/NamespaceContext', () => ({ useNamespaceContext: () => ({ selectedNamespace: scope.namespace }) }))
vi.mock('@/hooks/useSecrets', () => ({ useCreateSecret: () => ({ mutateAsync: scope.createSecret, isPending: false, ...scope.failure }) }))
afterEach(() => { cleanup(); scope.namespace = 'team'; scope.failure = null; scope.createSecret.mockReset(); vi.unstubAllGlobals() })

test('keeps drafts when changing resource and template', () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'custom-draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Git credentials' }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'git-draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Registry credentials' }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'registry-draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Git credentials' }))
  expect((screen.getByRole('textbox', { name: /^Secret name/ }) as HTMLInputElement).value).toBe('git-draft')
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  expect((screen.getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('custom-draft')
  fireEvent.click(screen.getByRole('button', { name: 'Registry credentials' }))
  expect((screen.getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('registry-draft')
})


test('clears template drafts when the namespace changes', () => {
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Git credentials' }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'private-draft' } })
  scope.namespace = 'other'
  view.rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Git credentials' }))
  expect((screen.getByRole('textbox', { name: /^Secret name/ }) as HTMLInputElement).value).toBe('')
})

test('prevents switching templates while creation is pending', async () => {
  let resolveRequest!: (value: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveRequest = resolve })))
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: /Webhook token/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'hook' } })
  fireEvent.change(screen.getByLabelText(/^Webhook token/), { target: { value: 'token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  expect((screen.getByRole('button', { name: 'General' }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', { name: 'Git credentials' }) as HTMLButtonElement).disabled).toBe(true)
  await act(async () => resolveRequest(Response.json({ name: 'hook', warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] })))
  await waitFor(() => expect(screen.getByText('Backup unavailable')).toBeTruthy())
  expect((screen.getByRole('button', { name: 'General' }) as HTMLButtonElement).disabled).toBe(false)
})

test('opens the registry choice from the image pull link', () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/secrets/new?type=imagePull']}><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  expect(screen.getByRole('button', { name: 'Registry credentials' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByLabelText(/^Registry server/)).toBeTruthy()
})

test('shows registry creation warnings until the user continues', async () => {
  scope.createSecret.mockResolvedValue({ warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] })
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/secrets/new?type=imagePull']}><Routes><Route path="/secrets/new" element={<CreateSecretPage />} /><Route path="/secrets/:namespace/:name" element={<p>Secret details</p>} /></Routes></MemoryRouter></QueryClientProvider>)
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'registry' } })
  fireEvent.change(screen.getByLabelText(/^Registry server/), { target: { value: 'ghcr.io' } })
  const registryForm = screen.getByRole('textbox', { name: /^Name/ }).closest('form')!
  fireEvent.change(within(registryForm).getByLabelText(/^Username/), { target: { value: 'user' } })
  fireEvent.change(within(registryForm).getByLabelText(/^Password or token/), { target: { value: 'token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  expect(await screen.findByText('Backup unavailable')).toBeTruthy()
  expect(screen.queryByText('Secret details')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  fireEvent.click(screen.getByRole('button', { name: 'Registry credentials' }))
  expect(screen.getByText('Backup unavailable')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Create Secret' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByText('Secret details')).toBeTruthy()
})

test.each([
  ['Registry credentials', 'General', 'kubernetes.io/dockerconfigjson'],
  ['General', 'Registry credentials', 'Opaque'],
])('keeps a failed %s submission error off the %s form', (failedChoice, otherChoice, type) => {
  scope.failure = { error: new Error('Creation failed'), variables: { req: { type } } }
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: failedChoice }))
  expect(screen.getByRole('alert').textContent).toContain('Creation failed')
  fireEvent.click(screen.getByRole('button', { name: otherChoice }))
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: failedChoice }))
  expect(screen.getByRole('alert').textContent).toContain('Creation failed')
})
