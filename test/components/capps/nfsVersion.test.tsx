// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CappForm, type CappFormValues } from '@/components/capps/CappForm';
import { useAuthStore } from '@/store/auth';
import type { CappResponse, NFSVolume } from '@/types/capp';
import { buildCappRequest, buildCappResource, cappToFormValues, cappToYaml, yamlToCappFormValues } from '@/utils/cappBuilder';

const volume = (nfsVersion?: NFSVolume['nfsVersion']): NFSVolume =>
  ({ name: 'data', server: 'nfs.local', path: '/export', capacity: '10Gi', nfsVersion });
const capp = (nfsVolumes: NFSVolume[]): CappResponse => ({
  name: 'web', namespace: 'team', image: 'example.com/web:1', scaleSpec: {}, nfsVolumes,
  volumeMounts: nfsVolumes.map((v) => ({ name: v.name, mountPath: '/data' })),
  status: { conditions: [], stateStatus: {} },
});

beforeEach(() => {
  useAuthStore.getState().setCredentials('c', 'token', 'refresh');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ items: [], total: 0 }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout(); });

function show(nfsVolumes: NFSVolume[]) {
  const onSubmit = vi.fn<(values: CappFormValues) => Promise<void>>().mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CappForm isEdit namespace="team" submitLabel="Save" initialValues={cappToFormValues(capp(nfsVolumes))} onSubmit={onSubmit} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Volumes' }));
  return onSubmit;
}

test('the version survives the request and YAML round trips', () => {
  const values = cappToFormValues(capp([volume('4.1')]));
  expect(buildCappRequest('team', values).nfsVolumes).toEqual([volume('4.1')]);
  const fromYaml = yamlToCappFormValues(cappToYaml(buildCappResource('team', values)));
  expect(buildCappRequest('team', fromYaml).nfsVolumes).toEqual([volume('4.1')]);
});

test('a volume without a version gets v4', () => {
  expect(buildCappRequest('team', cappToFormValues(capp([volume()]))).nfsVolumes).toEqual([volume('4')]);
});

test('an unquoted version in YAML is accepted', () => {
  const text = cappToYaml(buildCappResource('team', cappToFormValues(capp([volume('4.1')])))).replace(/nfsVersion: .*/, 'nfsVersion: 4.1');
  expect(buildCappRequest('team', yamlToCappFormValues(text)).nfsVolumes).toEqual([volume('4.1')]);
});

test('the form shows the version and saves it', async () => {
  const onSubmit = show([volume('3')]);
  expect((await screen.findByRole('combobox', { name: 'NFS Version' })).textContent).toBe('NFSv3');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  expect(buildCappRequest('team', onSubmit.mock.calls[0][0]).nfsVolumes).toEqual([volume('3')]);
});

test('an added volume starts at v4', async () => {
  show([volume('3')]);
  fireEvent.click(await screen.findByRole('button', { name: 'Add NFS Volume' }));
  expect(screen.getAllByRole('combobox', { name: 'NFS Version' }).map((e) => e.textContent)).toEqual(['NFSv3', 'NFSv4']);
});
