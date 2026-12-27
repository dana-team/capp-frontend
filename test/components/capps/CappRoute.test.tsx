// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { CappRoute } from '@/components/capps/CappRoute';
import type { CappResponse } from '@/types/capp';

afterEach(cleanup);

const status = (defaultUrl?: string): CappResponse['status'] => ({
  conditions: [],
  stateStatus: { state: 'enabled' },
  ...(defaultUrl ? { defaultUrl } : {}),
});

test('links the custom hostname when one is set, even with a default URL', () => {
  render(<CappRoute capp={{ routeSpec: { hostname: 'web.example.com', tlsEnabled: true }, status: status('http://web.team-a.apps.example.com') }} />);
  const link = screen.getByRole('link', { name: 'web.example.com' });
  expect(link.getAttribute('href')).toBe('https://web.example.com');
  expect(screen.getByText('TLS enabled')).toBeTruthy();
  expect(screen.queryByText('Default route')).toBeNull();
});

test('links the default Knative route when no hostname is set', () => {
  render(<CappRoute capp={{ status: status('http://web.team-a.apps.example.com') }} />);
  const link = screen.getByRole('link', { name: 'web.team-a.apps.example.com' });
  expect(link.getAttribute('href')).toBe('http://web.team-a.apps.example.com');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(screen.getByText('Default route')).toBeTruthy();
  expect(screen.queryByText('No hostname')).toBeNull();
});

test('keeps the https scheme of a default route', () => {
  render(<CappRoute capp={{ routeSpec: { routeTimeoutSeconds: 30 }, status: status('https://web.team-a.apps.example.com') }} />);
  expect(screen.getByRole('link', { name: 'web.team-a.apps.example.com' }).getAttribute('href')).toBe('https://web.team-a.apps.example.com');
});

test('says no hostname when the backend sends no default URL', () => {
  render(<CappRoute capp={{ status: status() }} />);
  expect(screen.getByText('No hostname')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});
