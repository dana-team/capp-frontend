// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CappForm, type CappFormValues } from '@/components/capps/CappForm';
import { useAuthStore } from '@/store/auth';
import type { CappResponse } from '@/types/capp';
import { buildCappRequest, buildCappResource, cappToFormValues, cappToYaml, yamlToCappFormValues } from '@/utils/cappBuilder';

const capp = (fields: Partial<CappResponse>): CappResponse => ({
  name: 'web', namespace: 'team', image: 'example.com/web:1', scaleSpec: {},
  status: { conditions: [], stateStatus: {} }, ...fields,
});
const grpc = capp({ containerPort: 50051, containerProtocol: 'h2c' });

beforeEach(() => {
  useAuthStore.getState().setCredentials('c', 'token', 'refresh');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ items: [], total: 0 }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout(); });

function show(existing: CappResponse) {
  const onSubmit = vi.fn<(values: CappFormValues) => Promise<void>>().mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CappForm isEdit namespace="team" submitLabel="Save" initialValues={cappToFormValues(existing)} onSubmit={onSubmit} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onSubmit;
}

test('h2c survives the request and YAML round trips', () => {
  const values = cappToFormValues(grpc);
  expect(buildCappRequest('team', values)).toMatchObject({ containerPort: 50051, containerProtocol: 'h2c' });
  const text = cappToYaml(buildCappResource('team', values));
  expect(text).toContain('name: h2c');
  expect(buildCappRequest('team', yamlToCappFormValues(text))).toMatchObject({ containerPort: 50051, containerProtocol: 'h2c' });
});

test('h2c without a port shows the default port in YAML', () => {
  const resource = buildCappResource('team', cappToFormValues(capp({ containerProtocol: 'h2c' })));
  expect(resource.spec.configurationSpec.template.spec.containers[0].ports).toEqual([{ name: 'h2c', containerPort: 8080 }]);
});

test('an HTTP app names no port in YAML', () => {
  const resource = buildCappResource('team', cappToFormValues(capp({ containerPort: 3000, containerProtocol: 'http1' })));
  expect(resource.spec.configurationSpec.template.spec.containers[0].ports).toEqual([{ containerPort: 3000 }]);
});

test.each([
  ['turns on', capp({ containerPort: 3000 }), false, 'h2c'],
  // An omitted protocol is kept by the backend, so turning it off must be sent.
  ['turns off', grpc, true, 'http1'],
])('the toggle %s gRPC', async (_name, existing, before, sent) => {
  const onSubmit = show(existing);
  const toggle = await screen.findByRole<HTMLInputElement>('checkbox', { name: /gRPC/ });
  expect(toggle.checked).toBe(before);
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(buildCappRequest('team', onSubmit.mock.calls[0][0]).containerProtocol).toBe(sent);
});
