/** In-memory ImageBuild API used by the frontend mock server. */
import type { ServerResponse } from 'node:http';
import type { ImageBuild } from '../src/api/imagebuilds';

type Body = Record<string, unknown>;
interface Ctx { res: ServerResponse; params: Record<string, string>; body: Body }
export interface ImageBuildDeps {
  route: (method: string, pattern: string, handler: (ctx: Ctx) => void) => void;
  send: (res: ServerResponse, status: number, body?: unknown) => void;
  error: (res: ServerResponse, status: number, code: string, message: string) => void;
  hasNamespace: (cluster: string, namespace: string) => boolean;
}

const builds = new Map<string, ImageBuild>();
const desiredSpecs = new Map<string, { spec: Record<string, unknown>; updatedBy: string; updatedAt: string }>();
const key = (cluster: string, namespace: string, name: string) => `${cluster}/${namespace}/${name}`;
const scoped = (cluster: string, namespace: string) => `${cluster}/${namespace}/`;
const NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function migrationReady(build: ImageBuild): boolean {
  const spec = build.spec
  if (spec.onPush || (spec.rebuild as Record<string, unknown> | undefined)?.mode === 'OnPush') return false
  const pending = build.status?.pendingRebuildRequests
  if (Array.isArray(pending) && pending.length > 0) return false
  const conditions = build.status?.conditions
  if (!Array.isArray(conditions)) return false
  const condition = conditions.find((item) => typeof item === 'object' && item !== null && (item as Record<string, unknown>).type === 'BuildSucceeded') as Record<string, unknown> | undefined
  return condition?.status === 'True' || condition?.status === 'False'
}

function outputRepository(build: ImageBuild): string | undefined {
  const output = build.spec.output
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return undefined
  const image = (output as Record<string, unknown>).image
  if (typeof image !== 'string') return undefined
  const reference = image.split('@', 1)[0]
  const slash = reference.lastIndexOf('/')
  const colon = reference.lastIndexOf(':')
  return colon > slash ? reference.slice(0, colon) : reference
}

function withDrift(build: ImageBuild, id: string): ImageBuild {
  const desired = desiredSpecs.get(id);
  if (!desired) return { ...build, drift: { state: 'unmanaged', generation: 1, liveVersion: JSON.stringify(build.spec) } };
  const fields: NonNullable<ImageBuild['drift']>['fields'] = [];
  const compare = (path: string, wanted: unknown, live: unknown) => {
    if (JSON.stringify(wanted) === JSON.stringify(live)) return;
    if (typeof wanted === 'object' && wanted !== null && !Array.isArray(wanted) && typeof live === 'object' && live !== null && !Array.isArray(live)) {
      for (const key of new Set([...Object.keys(wanted), ...Object.keys(live)])) {
        compare(`${path}/${key}`, (wanted as Record<string, unknown>)[key], (live as Record<string, unknown>)[key]);
      }
      return;
    }
    fields.push({ path, desired: wanted, live });
  };
  compare('/spec', desired.spec, build.spec);
  return fields.length ? { ...build, drift: { state: 'changed', generation: 1, liveVersion: JSON.stringify(build.spec), fields, updatedBy: desired.updatedBy, updatedAt: desired.updatedAt } } : { ...build, drift: { state: 'inSync', updatedBy: desired.updatedBy, updatedAt: desired.updatedAt } };
}

export function seedImageBuilds(cluster: string, namespace: string): void {
  const definitions: ImageBuild[] = [
    {
      name: 'api-release', namespace,
      spec: { source: { type: 'Git', git: { url: 'https://github.com/dana-team/api.git', revision: 'main', cloneSecret: 'github-read' }, contextDir: '/' }, buildFile: { mode: 'Present' }, output: { image: 'registry.example.com/team/api', pushSecret: 'registry-push' } },
      status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }, { type: 'BuildSucceeded', status: 'True', reason: 'BuildRunSucceeded', message: 'Image pushed successfully' }], buildRef: 'api-release-build-12', lastBuildRunRef: 'api-release-run-12', buildRunCounter: 12, latestImage: 'registry.example.com/team/api:release-12@sha256:8b5c4d3e2f1a09876543210fedcba9876543210fedcba9876543210fedcba987', onPush: { enabled: false } },
    },
    {
      name: 'worker-image', namespace,
      spec: { source: { type: 'Git', git: { url: 'https://github.com/dana-team/worker.git', revision: 'v2.4.0' }, contextDir: 'build' }, buildFile: { mode: 'Absent' }, output: { image: 'registry.example.com/team/worker' }, rebuild: { mode: 'OnPush' }, onPush: { webhookSecretName: 'worker-webhook', webhookSecretKey: 'token' } },
      status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }, { type: 'BuildSucceeded', status: 'Unknown', reason: 'BuildRunRunning', message: 'Build is running' }], buildRef: 'worker-image-build-4', lastBuildRunRef: 'worker-image-run-4', buildRunCounter: 4, latestImage: 'registry.example.com/team/worker:2.3.1@sha256:1a2b3c4d5e6f78901234567890abcdef1234567890abcdef1234567890abcdef', onPush: { enabled: true, lastWebhookAt: new Date(Date.now() - 60_000).toISOString() } },
    },
    {
      name: 'docs-site', namespace,
      spec: { source: { type: 'Git', git: { url: 'https://github.com/dana-team/docs-site.git', revision: 'main' }, contextDir: '/' }, buildFile: { mode: 'Present' }, output: { image: 'registry.example.com/team/docs-site' } },
      status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }, { type: 'BuildSucceeded', status: 'False', reason: 'BuildRunFailed', message: 'Build failed while executing build steps' }], buildRef: 'docs-site-build-3', lastBuildRunRef: 'docs-site-run-3', buildRunCounter: 3, latestImage: 'registry.example.com/team/docs-site:stable@sha256:abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890', onPush: { enabled: false } },
    },
  ];
  for (const build of definitions) {
    builds.set(key(cluster, namespace, build.name), build);
    desiredSpecs.set(key(cluster, namespace, build.name), { spec: structuredClone(build.spec), updatedBy: 'owner@example.com', updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString() });
  }
  const driftedName = 'drift-changed';
  const drifted: ImageBuild = {
    name: driftedName, namespace,
    spec: { source: { type: 'Git', git: { url: 'https://github.com/dana-team/api.git', revision: 'main' }, contextDir: '/' }, buildFile: { mode: 'Present' }, output: { image: 'registry.example.com/team/api' } },
    status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }, { type: 'BuildSucceeded', status: 'True', reason: 'BuildRunSucceeded', message: 'Image pushed successfully' }], buildRunCounter: 1, latestImage: 'registry.example.com/team/api:stable' },
  };
  desiredSpecs.set(key(cluster, namespace, drifted.name), {
    spec: structuredClone(drifted.spec), updatedBy: 'owner@example.com', updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString(),
  });
  builds.set(key(cluster, namespace, drifted.name), { ...drifted, spec: { ...drifted.spec, output: { image: 'registry.example.com/team/api-hotfix' } } });
  const missing: ImageBuild = { ...drifted, name: 'drift-missing' };
  desiredSpecs.set(key(cluster, namespace, missing.name), { spec: structuredClone(missing.spec), updatedBy: 'owner@example.com', updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60_000).toISOString() });
  const unmanaged: ImageBuild = { ...drifted, name: 'drift-unmanaged', spec: { ...drifted.spec, output: { image: 'registry.example.com/team/unmanaged' } } };
  builds.set(key(cluster, namespace, unmanaged.name), unmanaged);
}

export function registerImageBuildRoutes({ route, send, error, hasNamespace }: ImageBuildDeps): void {
  const clusterBase = '/api/v1/clusters/:cluster/imagebuilds';
  const base = '/api/v1/clusters/:cluster/namespaces/:namespace/imagebuilds';
  const namespaceGuard = (res: ServerResponse, cluster: string, namespace: string) => {
    if (hasNamespace(cluster, namespace)) return true;
    error(res, 404, 'NOT_FOUND', `namespace "${namespace}" not found`);
    return false;
  };
  const valid = (res: ServerResponse, body: Body, name: string) => {
    if (typeof body.spec !== 'object' || body.spec === null || Array.isArray(body.spec)) {
      error(res, 400, 'BAD_REQUEST', 'spec must be an object'); return false;
    }
    if (!name || name.length > 63 || !NAME.test(name)) {
      error(res, 400, 'BAD_REQUEST', `ImageBuild name "${name}" is not a valid DNS-1123 label`); return false;
    }
    return true;
  };
  route('GET', clusterBase, ({ res, params }) => {
    const prefix = `${params.cluster}/`;
    const items = [...builds.entries()]
      .filter(([id]) => id.startsWith(prefix))
      .map(([id, value]) => withDrift(value, id))
      .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
    const missing = [...desiredSpecs.entries()]
      .filter(([id]) => id.startsWith(prefix) && !builds.has(id))
      .map(([id, desired]) => {
        const [, namespace, name] = id.split('/');
        return { namespace, name, drift: { state: 'missing' as const, generation: 1, updatedBy: desired.updatedBy, updatedAt: desired.updatedAt } };
      });
    send(res, 200, { items, total: items.length, missing });
  });
  route('GET', base, ({ res, params }) => {
    const { cluster, namespace } = params;
    if (!namespaceGuard(res, cluster, namespace)) return;
    const items = [...builds.entries()].filter(([k]) => k.startsWith(scoped(cluster, namespace))).map(([id, value]) => withDrift(value, id)).sort((a, b) => a.name.localeCompare(b.name));
    const missing = [...desiredSpecs.entries()].filter(([id]) => id.startsWith(scoped(cluster, namespace)) && !builds.has(id)).map(([id, desired]) => ({ namespace, name: id.slice(scoped(cluster, namespace).length), drift: { state: 'missing' as const, generation: 1, updatedBy: desired.updatedBy, updatedAt: desired.updatedAt } }));
    send(res, 200, { items, total: items.length, missing });
  });
  route('POST', base, ({ res, params, body }) => {
    const { cluster, namespace } = params;
    const name = body.name;
    if (!namespaceGuard(res, cluster, namespace) || typeof name !== 'string' || !valid(res, body, name)) return;
    const id = key(cluster, namespace, name);
    if (builds.has(id)) return error(res, 409, 'CONFLICT', `ImageBuild "${name}" already exists`);
    const build: ImageBuild = { name, namespace, spec: body.spec as Record<string, unknown>, status: { conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }], buildRunCounter: 0 } };
    builds.set(id, build);
    desiredSpecs.set(id, { spec: structuredClone(build.spec), updatedBy: 'owner@example.com', updatedAt: new Date().toISOString() });
    send(res, 201, build);
  });
  route('GET', `${base}/:name`, ({ res, params }) => {
    const { cluster, namespace, name } = params;
    if (!namespaceGuard(res, cluster, namespace)) return;
    const build = builds.get(key(cluster, namespace, name));
    build ? send(res, 200, withDrift(build, key(cluster, namespace, name))) : error(res, 404, 'NOT_FOUND', `ImageBuild "${name}" not found`);
  });
  for (const action of ['revert', 'accept'] as const) {
    route('POST', `${base}/:name/drift/${action}`, ({ res, params, body }) => {
      const { cluster, namespace, name } = params;
      if (!namespaceGuard(res, cluster, namespace)) return;
      const id = key(cluster, namespace, name);
      const current = builds.get(id);
      const desired = desiredSpecs.get(id);
      if (typeof body.generation !== 'number' || (body.liveVersion !== undefined && typeof body.liveVersion !== 'string')) return error(res, 400, 'BAD_REQUEST', 'invalid drift request');
      if (body.generation !== 1 || (current && body.liveVersion !== JSON.stringify(current.spec))) return error(res, 409, 'DRIFT_DETECTED', 'ImageBuild drift changed');
      if (action === 'revert') {
        if (!desired) return error(res, 409, 'DRIFT_DETECTED', 'ImageBuild has no backup');
        const restored = current ? { ...current, spec: structuredClone(desired.spec) } : { name, namespace, spec: structuredClone(desired.spec) };
        builds.set(id, restored);
      } else if (current) {
        desiredSpecs.set(id, { spec: structuredClone(current.spec), updatedBy: 'owner@example.com', updatedAt: new Date().toISOString() });
      } else {
        desiredSpecs.delete(id);
      }
      send(res, 200, {});
    });
  }
  route('PUT', `${base}/:name`, ({ res, params, body }) => {
    const { cluster, namespace, name } = params;
    if (!namespaceGuard(res, cluster, namespace) || !valid(res, body, name)) return;
    if (body.name !== undefined && body.name !== name) return error(res, 400, 'BAD_REQUEST', 'ImageBuild name cannot be changed');
    const id = key(cluster, namespace, name);
    const current = builds.get(id);
    if (!current) return error(res, 404, 'NOT_FOUND', `ImageBuild "${name}" not found`);
    const updated = { ...current, spec: body.spec as Record<string, unknown> };
    builds.set(id, updated);
    desiredSpecs.set(id, { spec: structuredClone(updated.spec), updatedBy: 'owner@example.com', updatedAt: new Date().toISOString() });
    send(res, 200, updated);
  });
  route('POST', `${base}/:name/rebuild`, ({ res, params, body }) => {
    const { cluster, namespace, name } = params;
    if (!namespaceGuard(res, cluster, namespace)) return;
    const current = builds.get(key(cluster, namespace, name));
    if (!current) return error(res, 404, 'NOT_FOUND', `ImageBuild "${name}" not found`);
    if (typeof body.tag !== 'string' || !body.tag.trim()) return error(res, 400, 'BAD_REQUEST', 'tag is required');
    const count = Number(current.status?.buildRunCounter ?? 0) + 1;
    builds.set(key(cluster, namespace, name), { ...current, status: { ...current.status, conditions: [{ type: 'Ready', status: 'True', reason: 'Reconciled', message: 'ImageBuild is reconciled' }, { type: 'BuildSucceeded', status: 'Unknown', reason: 'BuildRunPending', message: `Build requested for tag ${body.tag.trim()}` }], lastBuildRunRef: `${name}-run-${count}`, buildRunCounter: count } });
    send(res, 202);
  });
  route('POST', `${base}/:name/migrate`, ({ res, params, body }) => {
    const { cluster, namespace, name } = params;
    if (!namespaceGuard(res, cluster, namespace)) return;
    const source = builds.get(key(cluster, namespace, name));
    if (!source) return error(res, 404, 'NOT_FOUND', `ImageBuild "${name}" not found`);

    const targetCluster = body.targetCluster;
    const targetNamespace = body.targetNamespace;
    const deleteSource = body.deleteSource ?? false;
    if (typeof targetCluster !== 'string' || !targetCluster || typeof targetNamespace !== 'string' || !targetNamespace || typeof deleteSource !== 'boolean') {
      return error(res, 400, 'BAD_REQUEST', 'targetCluster and targetNamespace are required');
    }
    if (targetCluster === cluster && targetNamespace === namespace) {
      return error(res, 400, 'BAD_REQUEST', 'cannot migrate to the same cluster and namespace');
    }
    if (!namespaceGuard(res, targetCluster, targetNamespace)) return;
    if (!migrationReady(source)) {
      return error(res, 409, 'CONFLICT', 'ImageBuild migration requires a terminal build and no pending request');
    }

    const destinationKey = key(targetCluster, targetNamespace, name);
    if (builds.has(destinationKey)) return error(res, 409, 'CONFLICT', `ImageBuild "${name}" already exists`);
    const repository = outputRepository(source);
    const outputConflict = [...builds.entries()].some(([id, build]) => {
      if (!id.startsWith(`${targetCluster}/`) || (deleteSource && targetCluster === cluster && id === key(cluster, namespace, name))) return false;
      return repository !== undefined && outputRepository(build) === repository;
    });
    if (outputConflict) return error(res, 409, 'CONFLICT', 'another ImageBuild in the target cluster owns the output repository');

    builds.set(destinationKey, { name, namespace: targetNamespace, spec: structuredClone(source.spec) });
    desiredSpecs.set(destinationKey, { spec: structuredClone(source.spec), updatedBy: 'owner@example.com', updatedAt: new Date().toISOString() });
    if (deleteSource) {
      builds.delete(key(cluster, namespace, name));
      desiredSpecs.delete(key(cluster, namespace, name));
    }
    send(res, 200, {
      name,
      sourceCluster: cluster,
      sourceNamespace: namespace,
      targetCluster,
      targetNamespace,
      sourceDeleted: deleteSource,
    });
  });
  route('DELETE', `${base}/:name`, ({ res, params }) => {
    const { cluster, namespace, name } = params;
    if (!namespaceGuard(res, cluster, namespace)) return;
    if (!builds.delete(key(cluster, namespace, name))) return error(res, 404, 'NOT_FOUND', `ImageBuild "${name}" not found`);
    send(res, 204);
  });
}
