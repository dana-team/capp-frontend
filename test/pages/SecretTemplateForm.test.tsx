// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { SecretTemplateForm, type SecretTemplate } from '@/components/secrets/SecretTemplateForm'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('rejects a whitespace-only username', () => {
  const template = 'git'
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template={template} cluster="build-cluster" namespace="team" onCreated={() => {}} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: '   ' } })
  fireEvent.submit(screen.getByLabelText(/^Username/).closest('form')!)
  expect(screen.getByRole('alert').textContent).toContain('Username must contain a non-whitespace character')
  expect(fetchMock).not.toHaveBeenCalled()
})

test.each(['git', 'registry'] as const)('preserves whitespace in %s usernames', async (template) => {
  const fetchMock = vi.fn(async () => Response.json({ name: 'credentials' }))
  const onCreated = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template={template} cluster="build-cluster" namespace="team" onCreated={onCreated} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'credentials' } })
  if (template === 'registry') fireEvent.change(screen.getByLabelText(/^Registry server/), { target: { value: 'registry.example.com' } })
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: ' alice ' } })
  fireEvent.change(screen.getByLabelText(/^Password or token/), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalled())
  const [, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  const data = JSON.parse(options.body as string).data
  if (template === 'git') expect(data.username).toBe(' alice ')
  else {
    const auth = JSON.parse(data['.dockerconfigjson']).auths['registry.example.com']
    expect(auth.username).toBe(' alice ')
    expect(atob(auth.auth)).toBe(' alice :secret')
  }
})

test.each([
  ['git', 'kubernetes.io/basic-auth', { username: 'alice', password: 'secret' }],
  ['webhook', 'Opaque', { token: 'secret' }],
] as const)('creates the %s template in the selected cluster', async (template, type, data) => {
  const fetchMock = vi.fn(async () => Response.json({ name: 'credentials' }))
  const onCreated = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template={template as SecretTemplate} cluster="build-cluster" namespace="team" onCreated={onCreated} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'credentials' } })
  if (template === 'git') fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'alice' } })
  fireEvent.change(screen.getByLabelText(template === 'git' ? /^Password or token/ : /^Webhook token/), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith('credentials'))
  const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toContain('/clusters/build-cluster/namespaces/team/secrets')
  expect(JSON.parse(options.body as string)).toEqual({ name: 'credentials', namespace: 'team', type, data })
})

test('shows creation warnings before continuing', async () => {
  const onCreated = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ name: 'hook', warnings: [{ code: 'BACKUP', message: 'Backup unavailable' }] })))
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template="webhook" cluster="build-cluster" namespace="team" onCreated={onCreated} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'hook' } })
  fireEvent.change(screen.getByLabelText(/^Webhook token/), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  expect(await screen.findByText('Backup unavailable')).toBeTruthy()
  expect(onCreated).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(onCreated).toHaveBeenCalledWith('hook')
})

test('disables credential fields until creation finishes', async () => {
  let resolveRequest!: (value: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveRequest = resolve })))
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template="registry" cluster="build-cluster" namespace="team" onCreated={() => {}} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'credentials' } })
  fireEvent.change(screen.getByLabelText(/^Registry server/), { target: { value: 'registry.example.com' } })
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'alice' } })
  fireEvent.change(screen.getByLabelText(/^Password or token/), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  for (const label of [/^Secret name/, /^Registry server/, /^Username/, /^Password or token/]) {
    expect(screen.getByLabelText(label).matches(':disabled')).toBe(true)
  }
  await act(async () => resolveRequest(Response.json({ message: 'Failed' }, { status: 500 })))
  expect(screen.getByLabelText(/^Password or token/).matches(':disabled')).toBe(false)
})

test('validates the Secret name using a browser-compatible pattern', () => {
  render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template="webhook" cluster="build-cluster" namespace="team" onCreated={() => {}} onCancel={() => {}} /></QueryClientProvider>)
  const input = screen.getByLabelText(/^Secret name/) as HTMLInputElement
  const pattern = new RegExp(`^(?:${input.pattern})$`, 'v')
  expect(pattern.test('git-credentials')).toBe(true)
  expect(pattern.test('Invalid_name')).toBe(false)
})

test('does not complete a flow after the form is unmounted', async () => {
  let resolveRequest!: (value: Response) => void
  const onCreated = vi.fn()
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveRequest = resolve })))
  const view = render(<QueryClientProvider client={new QueryClient()}><SecretTemplateForm template="webhook" cluster="build-cluster" namespace="team" onCreated={onCreated} onCancel={() => {}} /></QueryClientProvider>)
  fireEvent.change(screen.getByLabelText(/^Secret name/), { target: { value: 'hook' } })
  fireEvent.change(screen.getByLabelText(/^Webhook token/), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create Secret' }))
  view.unmount()
  await act(async () => { resolveRequest(Response.json({ name: 'hook' })); await Promise.resolve() })
  expect(onCreated).not.toHaveBeenCalled()
})
