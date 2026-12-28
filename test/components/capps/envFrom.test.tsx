// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CappForm, type CappFormValues } from '@/components/capps/CappForm';
import { useAuthStore } from '@/store/auth';
import type { CappResponse, EnvFromSource } from '@/types/capp';
import { cappBoundResources } from '@/utils/boundResources';
import { buildCappRequest, buildCappResource, cappToFormValues, cappToYaml, yamlToCappFormValues } from '@/utils/cappBuilder';

const sources: EnvFromSource[] = [
  { configMapRef: { name: 'app-env' } },
  { prefix: 'DB_', secretRef: { name: 'db' } },
];
const capp = (envFrom?: EnvFromSource[]): CappResponse => ({
  name: 'web', namespace: 'team', image: 'example.com/web:1', scaleSpec: {}, envFrom,
  status: { conditions: [], stateStatus: {} },
});

beforeEach(() => {
  useAuthStore.getState().setCredentials('c', 'token', 'refresh');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const path = String(url);
    const items = path.includes('/configmaps') ? [{ name: 'app-env', namespace: 'team', data: { LOG_LEVEL: 'info', REGION: 'eu' } }] : [];
    return Promise.resolve(Response.json({ items, total: items.length }));
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout(); });

function show(envFrom: EnvFromSource[]) {
  const onSubmit = vi.fn<(values: CappFormValues) => Promise<void>>().mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CappForm isEdit namespace="team" submitLabel="Save" initialValues={cappToFormValues(capp(envFrom))} onSubmit={onSubmit} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onSubmit;
}

test('envFrom survives the request and YAML round trips', () => {
  const values = cappToFormValues(capp(sources));
  expect(buildCappRequest('team', values).envFrom).toEqual(sources);
  const fromYaml = yamlToCappFormValues(cappToYaml(buildCappResource('team', values)));
  expect(buildCappRequest('team', fromYaml).envFrom).toEqual(sources);
});

test('no sources is sent as an empty list, which clears them on the backend', () => {
  expect(buildCappRequest('team', cappToFormValues(capp())).envFrom).toEqual([]);
});

test('sources count as bound resources', () => {
  expect(cappBoundResources(capp(sources)).map((r) => `${r.kind}/${r.name}`)).toEqual(['configmap/app-env', 'secret/db']);
});

test('the form previews the variables, flags a missing Secret and saves edits', async () => {
  const onSubmit = show(sources);
  expect(await screen.findByText('LOG_LEVEL, REGION')).toBeTruthy();
  expect(await screen.findByText(/No Secret named "db" in team/)).toBeTruthy();

  fireEvent.change(screen.getAllByLabelText('Prefix (optional)')[0], { target: { value: 'APP_' } });
  expect(await screen.findByText('APP_LOG_LEVEL, APP_REGION')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove source 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(buildCappRequest('team', onSubmit.mock.calls[0][0]).envFrom).toEqual([{ prefix: 'APP_', configMapRef: { name: 'app-env' } }]);
});

test('a source without a resource, or with "=" in its prefix, is not saved', async () => {
  const onSubmit = show([]);
  fireEvent.click(screen.getByRole('button', { name: 'Add ConfigMap or Secret' }));
  fireEvent.change(screen.getByLabelText('Prefix (optional)'), { target: { value: 'A=' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect((await screen.findAllByText('Select a resource')).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/printable ASCII/).length).toBeGreaterThan(0);
  expect(onSubmit).not.toHaveBeenCalled();
});
