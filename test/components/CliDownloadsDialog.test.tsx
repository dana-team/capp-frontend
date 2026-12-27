// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import { CliDownloadsDialog } from '@/components/layout/CliDownloadsDialog'
import { useRef, useState } from 'react'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><CliDownloadsDialog open onOpenChange={() => {}} /></QueryClientProvider>)
}

test('shows the version, download links and checksums from the backend', async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ version: 'v1.2.3', downloads: [
    { os: 'linux', arch: 'amd64', url: 'https://example.com/cappctl', sha256: 'abc123' },
    { os: 'darwin', arch: 'arm64', url: 'https://example.com/mac', sha256: 'def456' },
  ] }))
  vi.stubGlobal('fetch', fetchMock)
  show()
  const link = await screen.findByRole('link', { name: 'Intel / AMD (amd64)' })
  expect(link.getAttribute('href')).toBe('https://example.com/cappctl')
  expect(screen.getByText('Version: v1.2.3')).toBeTruthy()
  expect(screen.getByText('Linux')).toBeTruthy()
  expect(screen.getByText('macOS')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Apple silicon (arm64)' }).getAttribute('href')).toBe('https://example.com/mac')
  const checksum = screen.getByText('SHA-256: abc123')
  expect(checksum.closest('details')?.open).toBe(false)
  fireEvent.click(screen.getAllByText('Verify download')[0])
  expect(checksum.closest('details')?.open).toBe(true)
  expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/cli/downloads')
})

test('shows when downloads are unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ version: 'dev', downloads: [] })))
  show()
  expect(await screen.findByText('CLI downloads are not available for this backend.')).toBeTruthy()
})

test('switches downloads in the mock version preview', async () => {
  const release = (version: string) => ({ version, downloads: [
    { os: 'linux', arch: 'amd64', url: `https://example.com/${version}`, sha256: version },
  ] })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    ...release('v1.2.3'), mockVersions: [release('v1.2.3'), release('v1.1.0')],
  })))
  show()
  const selector = await screen.findByLabelText('Version (mock preview)')
  expect(screen.getByRole('link', { name: 'Intel / AMD (amd64)' }).getAttribute('href')).toBe('https://example.com/v1.2.3')
  fireEvent.change(selector, { target: { value: 'v1.1.0' } })
  expect(screen.getByRole('link', { name: 'Intel / AMD (amd64)' }).getAttribute('href')).toBe('https://example.com/v1.1.0')
  expect(screen.getByText('SHA-256: v1.1.0')).toBeTruthy()
})

test('allows retry after a failed request', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ version: 'dev', downloads: [] })))
  show()
  expect(await screen.findByRole('alert')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('CLI downloads are not available for this backend.')).toBeTruthy()
})

test('restores focus to the persistent button after closing', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ version: 'dev', downloads: [] })))
  function Example() {
    const [open, setOpen] = useState(false)
    const buttonRef = useRef<HTMLButtonElement>(null)
    return <>
      <button ref={buttonRef} onClick={() => setOpen(true)}>More</button>
      <CliDownloadsDialog open={open} onOpenChange={setOpen} onCloseAutoFocus={() => buttonRef.current?.focus()} />
    </>
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><Example /></QueryClientProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'More' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More' })))
})
