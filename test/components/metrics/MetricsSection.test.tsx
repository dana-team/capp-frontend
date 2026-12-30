// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MetricsSection } from '@/components/metrics/MetricsSection'
import { useAuthStore } from '@/store/auth'
import type { MetricTarget } from '@/types/metrics'

const latency = { name: 'latency', description: 'Response time', type: 'histogram', unit: 'seconds', legends: ['p50'] }
let requests: string[]

function stubBackend(list: () => Response) {
  requests = []
  vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    requests.push(url.pathname)
    if (url.pathname.endsWith('/metrics')) return Promise.resolve(list())
    return Promise.resolve(Response.json({
      ...latency,
      series: [{ legend: 'p50', resultType: 'matrix', result: [{ metric: {}, values: [[1000, '0.1'], [1030, '0.2']] }] }],
    }))
  }))
}

beforeEach(() => {
  useAuthStore.getState().setCredentials('c', 'token', 'refresh')
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAuthStore.getState().logout()
})

function show(target: MetricTarget) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MetricsSection {...target} />
    </QueryClientProvider>,
  )
}

test.each([
  ['Capp', '/api/v1/clusters/c/namespaces/team/capps/shop/metrics'],
  ['Function', '/api/v1/clusters/c/namespaces/team/cfunc/functions/shop/metrics'],
] as const)('a %s shows the charts of its own route', async (kind, path) => {
  stubBackend(() => Response.json({ items: [latency] }))
  show({ kind, namespace: 'team', name: 'shop' })

  fireEvent.click(await screen.findByRole('button', { name: 'Metrics' }))
  expect(await screen.findByRole('img', { name: 'latency chart' })).toBeTruthy()
  expect(screen.getByText(`Metrics for this ${kind}.`)).toBeTruthy()
  expect(requests).toEqual([path, `${path}/latency`])
})

test.each([403, 404, 501])('the section is hidden on a %i', async (status) => {
  stubBackend(() => Response.json({ error: { code: 'X', message: 'unavailable', status } }, { status }))
  const { container } = show({ kind: 'Function', namespace: 'team', name: 'shop' })

  await waitFor(() => expect(requests).toHaveLength(1))
  // Give React Query time to settle, so a retry or an error message would show up.
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(container.textContent).toBe('')
  expect(requests).toHaveLength(1)
})

test('another failure is shown', async () => {
  stubBackend(() => Response.json({ error: { code: 'INTERNAL_ERROR', message: 'boom', status: 500 } }, { status: 500 }))
  show({ kind: 'Function', namespace: 'team', name: 'shop' })

  fireEvent.click(await screen.findByRole('button', { name: 'Metrics' }, { timeout: 4000 }))
  expect(await screen.findByText(/boom/)).toBeTruthy()
})
