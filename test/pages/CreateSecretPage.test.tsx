// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { CreateSecretPage } from '@/pages/CreateSecretPage'

const scope = vi.hoisted(() => ({ namespace: 'team' }))
vi.mock('@/context/NamespaceContext', () => ({ useNamespaceContext: () => ({ selectedNamespace: scope.namespace }) }))
vi.mock('@/hooks/useSecrets', () => ({ useCreateSecret: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
afterEach(() => { cleanup(); scope.namespace = 'team'; vi.unstubAllGlobals() })

test('keeps drafts when changing resource and template', () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'custom-draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'ImageBuilds' }))
  fireEvent.click(screen.getByRole('button', { name: /Git clone credentials/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'git-draft' } })
  fireEvent.click(screen.getByRole('button', { name: /Registry push credentials/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'registry-draft' } })
  fireEvent.click(screen.getByRole('button', { name: /Git clone credentials/ }))
  expect((screen.getByRole('textbox', { name: /^Secret name/ }) as HTMLInputElement).value).toBe('git-draft')
  fireEvent.click(screen.getByRole('button', { name: 'General' }))
  expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe('custom-draft')
  fireEvent.click(screen.getByRole('button', { name: 'ImageBuilds' }))
  fireEvent.click(screen.getByRole('button', { name: /Registry push credentials/ }))
  expect((screen.getByRole('textbox', { name: /^Secret name/ }) as HTMLInputElement).value).toBe('registry-draft')
})


test('clears template drafts when the namespace changes', () => {
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'ImageBuilds' }))
  fireEvent.click(screen.getByRole('button', { name: /Git clone credentials/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'private-draft' } })
  scope.namespace = 'other'
  view.rerender(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'ImageBuilds' }))
  fireEvent.click(screen.getByRole('button', { name: /Git clone credentials/ }))
  expect((screen.getByRole('textbox', { name: /^Secret name/ }) as HTMLInputElement).value).toBe('')
})

test('prevents switching templates while creation is pending', async () => {
  let resolveRequest!: (value: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveRequest = resolve })))
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CreateSecretPage /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'ImageBuilds' }))
  fireEvent.click(screen.getByRole('button', { name: /Webhook token/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /^Secret name/ }), { target: { value: 'hook' } })
  fireEvent.change(screen.getByLabelText(/^Webhook token/), { target: { value: 'token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  expect((screen.getByRole('button', { name: 'General' }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', { name: /Git clone credentials/ }) as HTMLButtonElement).disabled).toBe(true)
  await act(async () => resolveRequest(Response.json({ name: 'hook', warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] })))
  await waitFor(() => expect(screen.getByText('Backup unavailable')).toBeTruthy())
  expect((screen.getByRole('button', { name: 'General' }) as HTMLButtonElement).disabled).toBe(false)
})
