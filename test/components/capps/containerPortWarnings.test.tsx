// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CappForm, type CappFormValues } from '@/components/capps/CappForm';
import { useAuthStore } from '@/store/auth';
import { RESERVED_CONTAINER_PORTS, type CappResponse } from '@/types/capp';
import { cappToFormValues } from '@/utils/cappBuilder';

const LOW_PORT = /not the public port/;
const PLAIN_HTTP = /must serve plain HTTP/;
const RESERVED = /reserved by Knative/;

const capp = (containerPort?: number): CappResponse => ({
  name: 'web', namespace: 'team', image: 'example.com/web:1', scaleSpec: {}, containerPort,
  status: { conditions: [], stateStatus: {} },
});

beforeEach(() => {
  useAuthStore.getState().setCredentials('c', 'token', 'refresh');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ items: [], total: 0 }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout(); });

function show(containerPort?: number) {
  const onSubmit = vi.fn<(values: CappFormValues) => Promise<void>>().mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CappForm isEdit namespace="team" submitLabel="Save" initialValues={cappToFormValues(capp(containerPort))} onSubmit={onSubmit} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onSubmit, port: screen.getByLabelText<HTMLInputElement>('Container Port') };
}
const type = (port: HTMLInputElement, value: string) => fireEvent.change(port, { target: { value } });
const message = (port: HTMLInputElement) =>
  document.getElementById(port.getAttribute('aria-describedby') ?? '')?.textContent ?? '';

test('port 80 warns once the field is left, and still submits', async () => {
  const { onSubmit, port } = show();
  type(port, '80');
  expect(message(port)).not.toMatch(LOW_PORT); // may still become 8080
  fireEvent.blur(port);
  expect(message(port)).toMatch(LOW_PORT);
  expect(message(port)).not.toMatch(PLAIN_HTTP);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(onSubmit.mock.calls[0][0].containerPort).toBe(80);
});

test('port 443 also says the app must serve plain HTTP', () => {
  const { port } = show();
  type(port, '443');
  fireEvent.blur(port);
  expect(message(port)).toMatch(LOW_PORT);
  expect(message(port)).toMatch(PLAIN_HTTP);
});

test('a saved low port warns when the form opens', () => {
  expect(message(show(80).port)).toMatch(LOW_PORT);
});

test.each([1023, 1024])('the warning ends at 1024: %i', (value) => {
  expect(LOW_PORT.test(message(show(value).port))).toBe(value < 1024);
});

test('a reserved port is an error as soon as it is typed, and blocks submit', async () => {
  const { onSubmit, port } = show();
  type(port, '9090');
  expect(message(port)).toMatch(RESERVED);
  for (const reserved of RESERVED_CONTAINER_PORTS) expect(message(port)).toContain(String(reserved));
  expect(port.getAttribute('aria-invalid')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getAllByText(RESERVED).length).toBeGreaterThan(1)); // field and summary
  expect(onSubmit).not.toHaveBeenCalled();
});

test('a normal port shows no message', () => {
  const { port } = show();
  type(port, '3000');
  fireEvent.blur(port);
  expect(message(port)).not.toMatch(LOW_PORT);
  expect(message(port)).not.toMatch(RESERVED);
  expect(port.getAttribute('aria-invalid')).toBeNull();
});
