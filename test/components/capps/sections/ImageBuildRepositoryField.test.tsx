// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { ImageBuildRepositoryField } from '@/components/capps/sections/ImageBuildRepositoryField';
import { useAuthStore } from '@/store/auth';

const build = (name: string, image: string) => ({ name, spec: { output: { image } } });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); useAuthStore.getState().logout(); });

function show(onSelect = vi.fn(), open = true) {
  useAuthStore.getState().setCredentials('capp-cluster', 'token', 'refresh');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Form() {
    const [repository, setRepository] = useState('');
    return <><label>Repository<input value={repository} onChange={(event) => setRepository(event.target.value)} /></label><ImageBuildRepositoryField repository={repository} onSelect={(value) => { setRepository(value); onSelect(value); }} /></>;
  }
  render(<QueryClientProvider client={client}><Form /></QueryClientProvider>);
  if (open) fireEvent.click(screen.getByRole('button', { name: 'Select from ImageBuild' }));
  return onSelect;
}

test('opens the ImageBuild picker from the Repository field action', () => {
  show(vi.fn(), false);
  expect(screen.getByRole('button', { name: 'Select from ImageBuild' })).toBeTruthy();
  expect(screen.queryByLabelText('Source cluster')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Select from ImageBuild' }));
  expect(screen.getByRole('heading', { name: 'Select an ImageBuild repository' })).toBeTruthy();
  expect(screen.getByLabelText('Source cluster')).toBeTruthy();
});

test('chooses the configured repository from another cluster and ignores a late response', async () => {
  const pending = new Map<string, (response: Response) => void>();
  const fetchMock = vi.fn((url: string | URL | Request) => {
    const path = String(url);
    if (path === '/api/v1/clusters') return Promise.resolve(Response.json({ items: [{ name: 'build-a' }, { name: 'build-b' }] }));
    if (path.endsWith('/namespaces')) return Promise.resolve(Response.json({ items: [{ name: 'team' }] }));
    return new Promise<Response>((resolve) => pending.set(path, resolve));
  });
  vi.stubGlobal('fetch', fetchMock);
  const onSelect = show();
  await screen.findByRole('option', { name: 'build-a' });
  fireEvent.change(screen.getByLabelText('Source cluster'), { target: { value: 'build-a' } });
  await screen.findByRole('option', { name: 'team' });
  fireEvent.change(screen.getByLabelText('Source namespace'), { target: { value: 'team' } });
  const oldPath = '/api/v1/clusters/build-a/namespaces/team/imagebuilds';
  await waitFor(() => expect(pending.has(oldPath)).toBe(true));
  fireEvent.change(screen.getByLabelText('Source cluster'), { target: { value: 'build-b' } });
  await screen.findByRole('option', { name: 'team' });
  fireEvent.change(screen.getByLabelText('Source namespace'), { target: { value: 'team' } });
  const newPath = '/api/v1/clusters/build-b/namespaces/team/imagebuilds';
  await waitFor(() => expect(pending.has(newPath)).toBe(true));
  await act(async () => pending.get(newPath)!(Response.json({ items: [build('release', 'registry/app')] })));
  await screen.findByRole('option', { name: 'release' });
  await act(async () => pending.get(oldPath)!(Response.json({ items: [build('old', 'registry/old')] })));
  expect(screen.queryByRole('option', { name: /registry\/old/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('ImageBuild'), { target: { value: 'release' } });
  expect(onSelect).toHaveBeenCalledWith('registry/app');
  fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'registry/other' } });
  fireEvent.click(screen.getByRole('button', { name: 'Select from ImageBuild' }));
  expect((screen.getByLabelText('ImageBuild') as HTMLSelectElement).value).toBe('');
  fireEvent.change(screen.getByLabelText('ImageBuild'), { target: { value: 'release' } });
  expect((screen.getByLabelText('Repository') as HTMLInputElement).value).toBe('registry/app');
  expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('/capps'))).toBe(true);
});

test('distinguishes an empty scope from a failed read', async () => {
  vi.stubGlobal('fetch', vi.fn((url: string | URL | Request) => {
    const path = String(url);
    if (path === '/api/v1/clusters') return Promise.resolve(Response.json({ items: [{ name: 'build' }] }));
    if (path.endsWith('/namespaces')) return Promise.resolve(Response.json({ items: [{ name: 'empty' }, { name: 'failed' }] }));
    return Promise.resolve(path.includes('/empty/') ? Response.json({ items: [] }) : new Response('error', { status: 500 }));
  }));
  show();
  await screen.findByRole('option', { name: 'build' });
  fireEvent.change(screen.getByLabelText('Source cluster'), { target: { value: 'build' } });
  await screen.findByRole('option', { name: 'empty' });
  fireEvent.change(screen.getByLabelText('Source namespace'), { target: { value: 'empty' } });
  await screen.findByText('No ImageBuild repositories in this namespace.');
  fireEvent.change(screen.getByLabelText('Source namespace'), { target: { value: 'failed' } });
  await screen.findByText('Unable to load ImageBuilds.');
  expect(screen.queryByText('No ImageBuild repositories in this namespace.')).toBeNull();
});

test.each([
  { failedPath: '/api/v1/clusters', message: 'Unable to load source clusters.' },
  { failedPath: '/api/v1/clusters/build/namespaces', message: 'Unable to load source namespaces.' },
])('reports a failed source scope read for $failedPath', async ({ failedPath, message }) => {
  vi.stubGlobal('fetch', vi.fn((url: string | URL | Request) => {
    const path = String(url);
    if (path === failedPath) return Promise.resolve(new Response('error', { status: 500 }));
    if (path === '/api/v1/clusters') return Promise.resolve(Response.json({ items: [{ name: 'build' }] }));
    return Promise.resolve(Response.json({ items: [] }));
  }));
  show();

  if (failedPath !== '/api/v1/clusters') {
    await screen.findByRole('option', { name: 'build' });
    fireEvent.change(screen.getByLabelText('Source cluster'), { target: { value: 'build' } });
  }
  expect(await screen.findByText(message)).toBeTruthy();
});
