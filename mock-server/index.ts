/**
 * Mock capp-backend HTTP server (node:http, no framework), and on a second port the
 * studio mock (studio/), which shares its logins and namespaces.
 * Env: PORT (8080), MOCK_SEED, MOCK_AUTH_MODE, MOCK_TOKEN_TTL, MOCK_LATENCY_MS, MOCK_NAMESPACE_SCOPED,
 * MOCK_CFUNC (see cfunc.ts), MOCK_DESIRED_STATE (see desired.ts),
 * MOCK_STUDIO_PORT (8090; 0 turns the studio mock off), MOCK_FRONTEND_URL (http://localhost:3000).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BoundResourceKind } from '../src/types/bound';
import type { CappRequest, EnvFromSource, MigrateRequest, RolloutActionRequest, RolloutStrategy } from '../src/types/capp';
import { RESERVED_CONTAINER_PORTS } from '../src/types/capp';
import type { ConfigMapRequest, ConfigMapUpdateRequest } from '../src/types/configmap';
import type { SecretRequest, SecretUpdateRequest } from '../src/types/secret';
import type {
  CreateNamespaceRequest,
  PatchNamespaceRequest,
  UpdateNamespaceRequest,
} from '../src/api/namespaces';
import { store, ConflictError, NotFoundError } from './store';
import { ApiError, desiredStateMode, namespaceRef, type Kind, type OnDrift, type Ref, type Tracked } from './desired';
import { listMetrics, queryMetric } from './metrics';
import { streamLogs } from './logs';
import { strategyError } from './rollouts';
import { seedStore } from './seed';
import * as auth from './auth';
import { boundFunctions, deployStudioFunction, registerCfuncRoutes, seedCfunc } from './cfunc';
import { filterOf } from './labels';
import { registerRobotRoutes, seedRobots } from './robots';
import { startStudioMock } from './studio';
import { registerImageBuildRoutes, seedImageBuilds } from './imagebuilds';

const PORT = Number(process.env.PORT) || 8080;
const STUDIO_PORT = process.env.MOCK_STUDIO_PORT === undefined ? 8090 : Number(process.env.MOCK_STUDIO_PORT);
const LATENCY_MS = Number(process.env.MOCK_LATENCY_MS) || 0;
/** Simulates a user with RBAC in only the first SCOPED_NAMESPACES namespaces of each cluster. */
const NAMESPACE_SCOPED = process.env.MOCK_NAMESPACE_SCOPED === '1' || process.env.MOCK_NAMESPACE_SCOPED === 'true';
const SCOPED_NAMESPACES = 2;
const SPEC_PATH = fileURLToPath(new URL('../../capp-backend/api/openapi.yaml', import.meta.url));
const DNS_1123 = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DNS_1123_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

// ── Helpers ──────────────────────────────────────────────────────────────────

type Body = Record<string, unknown>;

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Body;
}

type Handler = (ctx: Ctx) => void;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,Accept,X-Backend-Url',
  'Access-Control-Expose-Headers': 'X-Request-ID',
};

function send(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined || status === 204) {
    res.writeHead(status, CORS).end();
    return;
  }
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function error(res: ServerResponse, status: number, code: string, message: string, details?: Record<string, unknown>): void {
  const requestId = randomUUID();
  res.setHeader('X-Request-ID', requestId);
  send(res, status, { error: { code, message, status, ...(details ? { details } : {}), requestId } });
}

/** Answers a write, with warnings when its desired state was not recorded. */
function sendWritten(res: ServerResponse, status: number, body?: object): void {
  const warnings = store.desired.takeWarnings();
  if (!warnings.length) return send(res, status, body);
  send(res, status === 204 ? 200 : status, { ...body, warnings });
}

const notFound = (res: ServerResponse, what: string, details?: Record<string, unknown>) =>
  error(res, 404, 'NOT_FOUND', `${what} not found`, details);
const badRequest = (res: ServerResponse, message: string) => error(res, 400, 'BAD_REQUEST', message);

function readBody(req: IncomingMessage): Promise<Body> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('error', reject);
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return reject(new Error('body must be a JSON object'));
        resolve(parsed as Body);
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
  });
}

// ── Router ───────────────────────────────────────────────────────────────────

interface Route {
  method: string;
  re: RegExp;
  names: string[];
  handler: Handler;
}

const routes: Route[] = [];

/** `:param` segments match a single path segment. Register specific routes before parameterised siblings. */
function route(method: string, pattern: string, handler: Handler): void {
  const names: string[] = [];
  const src = pattern.replace(/:(\w+)/g, (_, n: string) => {
    names.push(n);
    return '([^/]+)';
  });
  routes.push({ method, re: new RegExp(`^${src}/?$`), names, handler });
}

/** Namespaces the user may access, or undefined when not scoped (access to all). */
function accessibleNamespaces(cluster: string): Set<string> | undefined {
  if (!NAMESPACE_SCOPED) return undefined;
  const items = store.listNamespaces(cluster)?.items ?? [];
  return new Set(items.slice(0, SCOPED_NAMESPACES).map((ns) => ns.name));
}

/** Cluster-wide lists of namespaced resources need cluster-scoped RBAC. */
const CLUSTER_WIDE_LIST = /^\/api\/v1\/clusters\/[^/]+\/(capps|configmaps|secrets|imagebuilds|cfunc\/pools|cfunc\/functions)\/?$/;

/** Returns true (after replying 403) when a namespace-scoped user oversteps, like Kubernetes RBAC would. */
function rbacGuard(res: ServerResponse, method: string, path: string, params: Record<string, string>): boolean {
  const allowed = accessibleNamespaces(params.cluster);
  if (!allowed) return false;
  const wide = method === 'GET' ? CLUSTER_WIDE_LIST.exec(path) : null;
  if (wide) {
    error(res, 403, 'FORBIDDEN', `${wide[1]} is forbidden: user cannot list resource "${wide[1]}" at the cluster scope`);
    return true;
  }
  if (params.namespace && !allowed.has(params.namespace)) {
    error(res, 403, 'FORBIDDEN', `user cannot access namespace "${params.namespace}"`);
    return true;
  }
  return false;
}

// ── Shared checks ────────────────────────────────────────────────────────────

/** Returns true (after replying) when the cluster is unknown or unhealthy. */
function clusterGuard(res: ServerResponse, name: string): boolean {
  const c = store.getCluster(name);
  if (!c) {
    error(res, 404, 'CLUSTER_NOT_FOUND', `cluster "${name}" not found`);
    return true;
  }
  if (!c.healthy) {
    error(res, 503, 'CLUSTER_UNHEALTHY', `cluster "${name}" is currently unhealthy`);
    return true;
  }
  return false;
}

/** Runs `fn`, mapping store errors to 404/409. */
function guarded(res: ServerResponse, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (e instanceof ConflictError) error(res, 409, 'CONFLICT', e.message);
    else if (e instanceof NotFoundError) error(res, 404, 'NOT_FOUND', e.message);
    else if (e instanceof ApiError) error(res, e.status, e.code, e.message, e.details);
    else throw e;
  }
}

function checkName(res: ServerResponse, name: unknown, what: string): name is string {
  if (typeof name !== 'string' || !name) {
    badRequest(res, `${what} name is required`);
    return false;
  }
  if (name.length > 63 || !DNS_1123.test(name)) {
    badRequest(res, `${what} name "${name}" is not a valid DNS-1123 label`);
    return false;
  }
  return true;
}

function checkData(res: ServerResponse, data: unknown): boolean {
  if (data !== undefined && (typeof data !== 'object' || data === null || Array.isArray(data))) {
    badRequest(res, 'data must be an object of string values');
    return false;
  }
  return true;
}

function checkCapp(res: ServerResponse, req: Body, requireName: boolean): boolean {
  if (requireName && !checkName(res, req.name, 'capp')) return false;
  if (typeof req.image !== 'string' || !req.image) {
    badRequest(res, 'image is required');
    return false;
  }
  // Mirrors capp-backend: DNS-1123 subdomain names, no duplicates, existence not checked.
  if (req.imagePullSecrets !== undefined) {
    const names = req.imagePullSecrets;
    if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
      badRequest(res, 'imagePullSecrets must be an array of strings');
      return false;
    }
    const seen = new Set<string>();
    for (const n of names as string[]) {
      if (n.length > 253 || !DNS_1123_SUBDOMAIN.test(n)) {
        badRequest(res, `imagePullSecrets: invalid secret name "${n}"`);
        return false;
      }
      if (seen.has(n)) {
        badRequest(res, `imagePullSecrets: duplicate secret name "${n}"`);
        return false;
      }
      seen.add(n);
    }
  }
  // Mirrors capp-backend's EnvFromToK8s.
  for (const [i, s] of ((req.envFrom ?? []) as EnvFromSource[]).entries()) {
    if (!s.configMapRef === !s.secretRef) {
      badRequest(res, `envFrom[${i}]: must set exactly one of configMapRef or secretRef`);
      return false;
    }
    if (s.prefix && !/^[ -<>-~]+$/.test(s.prefix)) {
      badRequest(res, `envFrom[${i}]: invalid prefix "${s.prefix}"`);
      return false;
    }
    const name = (s.secretRef ?? s.configMapRef)?.name ?? '';
    if (name.length > 253 || !DNS_1123_SUBDOMAIN.test(name)) {
      badRequest(res, `envFrom[${i}]: invalid ${s.secretRef ? 'secretRef' : 'configMapRef'} name "${name}"`);
      return false;
    }
  }
  // Mirrors capp-backend's validateContainerPort.
  if (req.containerPort !== undefined) {
    const port = req.containerPort;
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
      badRequest(res, `containerPort: ${String(port)} is out of range, must be between 1 and 65535`);
      return false;
    }
    if (RESERVED_CONTAINER_PORTS.includes(port)) {
      badRequest(res, `containerPort: ${port} is reserved by Knative`);
      return false;
    }
  }
  if (req.containerProtocol !== undefined && req.containerProtocol !== 'http1' && req.containerProtocol !== 'h2c') {
    badRequest(res, `containerProtocol: "${String(req.containerProtocol)}" is not supported, must be "http1" or "h2c"`);
    return false;
  }
  const strategy = (req.routeSpec as { rolloutStrategy?: RolloutStrategy } | undefined)?.rolloutStrategy;
  const denied = strategy && strategyError(strategy);
  if (denied) {
    // The backend returns the operator webhook's denial message as a 403.
    error(res, 403, 'FORBIDDEN', denied);
    return false;
  }
  return true;
}

const listOf = <T>(items: T[]) => ({ items, total: items.length });

/** A list with the drift of its items, and the recorded objects that no longer exist. */
function driftListOf<K extends Exclude<Kind, 'Namespace'>>(kind: K, cluster: string, items: Tracked[K][], ns?: string) {
  const missing = store.missing(cluster, kind, ns);
  return driftList(kind, cluster, items, missing);
}

/** A namespaced list, narrowed by ?filter=. With a filter, like the backend, `missing` is left out. */
function selectedListOf<K extends 'Capp' | 'ConfigMap' | 'Secret'>(res: ServerResponse, query: URLSearchParams, kind: K, cluster: string, items: Tracked[K][], ns: string) {
  guarded(res, () => {
    const select = filterOf(query);
    if (!select) return send(res, 200, driftListOf(kind, cluster, items, ns));
    send(res, 200, driftList(kind, cluster, items.filter((o) => select(o.labels)), []));
  });
}

function driftList<K extends Exclude<Kind, 'Namespace'>>(kind: K, cluster: string, items: Tracked[K][], missing: ReturnType<typeof store.missing>) {
  return {
    ...listOf(items.map((o) => store.withDrift({ cluster, kind, namespace: o.namespace, name: o.name }, o))),
    ...(missing.length ? { missing } : {}),
  };
}

/** Details of a 404 for an object that is gone but still has a desired state. */
function missingDetails(ref: Ref): Record<string, unknown> | undefined {
  const drift = store.desired.inspect(ref, undefined);
  return drift?.state === 'missing' ? { drift } : undefined;
}

/** The onDrift decision of an update, and the drift it is about (liveVersion, generation) when given. */
const onDrift = (query: URLSearchParams): OnDrift => {
  const generation = query.get('generation');
  return {
    action: query.get('onDrift') ?? undefined,
    liveVersion: query.get('liveVersion') || undefined,
    generation: generation ? Number(generation) : undefined,
  };
};

// ── Public routes ────────────────────────────────────────────────────────────

route('GET', '/healthz', ({ res }) => send(res, 200, { status: 'ok' }));
route('GET', '/readyz', ({ res }) => {
  if (store.listClusters().some((c) => c.healthy)) send(res, 200, { status: 'ready' });
  else send(res, 503, { status: 'not ready', reason: 'no healthy clusters available' });
});
route('GET', '/openapi.yaml', ({ res }) => {
  if (!existsSync(SPEC_PATH)) return notFound(res, 'openapi.yaml');
  res.writeHead(200, { ...CORS, 'Content-Type': 'application/yaml' }).end(readFileSync(SPEC_PATH));
});

route('GET', '/api/v1/auth/mode', ({ res }) => send(res, 200, { mode: auth.authMode }));
route('GET', '/api/v1/version', ({ res }) => send(res, 200, { version: '0.0.0-mock' }));
const authReply = <T>(res: ServerResponse, r: auth.AuthResult<T>) =>
  r.ok ? send(res, 200, r.data) : error(res, r.status, r.code, r.message);
route('POST', '/api/v1/auth/login', ({ res, body }) => authReply(res, auth.login(body)));
route('POST', '/api/v1/auth/refresh', ({ res, body }) => authReply(res, auth.refresh(body)));
route('GET', '/api/v1/auth/openshift/authorize', ({ res }) => authReply(res, auth.openshiftAuthorize()));
route('POST', '/api/v1/auth/openshift/callback', ({ res, body }) => authReply(res, auth.openshiftCallback(body)));
route('GET', '/api/v1/sizes', ({ res }) => send(res, 200, store.getSizes()));
const mockCliRelease = (version: string) => ({
  version,
  downloads: ['linux', 'darwin', 'windows'].flatMap((os) =>
    ['amd64', 'arm64'].map((arch) => ({
      os,
      arch,
      url: `https://example.com/mock/${version}/cappctl-${os}-${arch}`,
      sha256: createHash('sha256').update(`mock-cappctl-${version}-${os}-${arch}`).digest('hex'),
    })),
  ),
});
const recommendedCliVersion = 'v1.2.3';
route('GET', '/api/v1/cli/downloads', ({ res }) => send(res, 200, {
  ...mockCliRelease(recommendedCliVersion),
  mockVersions: [recommendedCliVersion, 'v1.2.2', 'v1.1.0'].map(mockCliRelease),
}));

// ── Clusters ─────────────────────────────────────────────────────────────────

route('GET', '/api/v1/clusters', ({ res }) => send(res, 200, { items: store.listClusters() }));
route('GET', '/api/v1/clusters/:cluster', ({ res, params }) => {
  const c = store.getCluster(params.cluster);
  if (!c) return error(res, 404, 'CLUSTER_NOT_FOUND', `cluster "${params.cluster}" not found`);
  send(res, 200, c);
});

// ── Namespaces ───────────────────────────────────────────────────────────────

const NS = '/api/v1/clusters/:cluster/namespaces';

route('GET', NS, ({ res, params }) => {
  const r = store.listNamespaces(params.cluster);
  if (!r) return notFound(res, 'cluster');
  // Like the backend, list only the namespaces the user has access to.
  const allowed = accessibleNamespaces(params.cluster);
  if (allowed) return send(res, 200, { items: r.items.filter((ns) => allowed.has(ns.name)), canCreate: false });
  const missing = store.missing(params.cluster, 'Namespace');
  send(res, 200, { ...r, ...(missing.length ? { missing } : {}) });
});
route('POST', NS, ({ res, params, body }) => {
  if (!checkName(res, body.name, 'namespace')) return;
  guarded(res, () => {
    const ns = store.createNamespace(params.cluster, body as unknown as CreateNamespaceRequest);
    ns ? sendWritten(res, 201, ns) : notFound(res, 'cluster');
  });
});
route('GET', `${NS}/:namespace`, ({ res, params }) => {
  const ref = namespaceRef(params.cluster, params.namespace);
  const ns = store.getNamespace(params.cluster, params.namespace);
  ns ? send(res, 200, store.withDrift(ref, ns)) : notFound(res, `namespace "${params.namespace}"`, missingDetails(ref));
});
route('PUT', `${NS}/:namespace`, ({ res, params, query, body }) => {
  const ns = store.updateNamespace(params.cluster, params.namespace, body as unknown as UpdateNamespaceRequest, onDrift(query));
  ns ? sendWritten(res, 200, ns) : notFound(res, `namespace "${params.namespace}"`);
});
route('PATCH', `${NS}/:namespace`, ({ res, params, query, body }) => {
  const ns = store.patchNamespace(params.cluster, params.namespace, body as unknown as PatchNamespaceRequest, onDrift(query));
  ns ? sendWritten(res, 200, ns) : notFound(res, `namespace "${params.namespace}"`);
});
route('DELETE', `${NS}/:namespace`, ({ res, params }) => {
  const { cluster, namespace } = params;
  if (!store.getNamespace(cluster, namespace)) return notFound(res, `namespace "${namespace}"`);
  if (store.listCapps(cluster, namespace)?.length) {
    return error(res, 409, 'CONFLICT', `namespace "${namespace}" contains Capps and cannot be deleted`);
  }
  store.deleteNamespace(cluster, namespace);
  sendWritten(res, 204);
});

/** Registers a kind's /bound route. */
function boundRoute(pattern: string, kind: BoundResourceKind): void {
  route('GET', `${pattern}/:name/bound`, ({ res, params }) => {
    const { cluster, namespace, name } = params;
    const exists = kind === 'secret' ? store.getSecret(cluster, namespace, name) : store.getConfigMap(cluster, namespace, name);
    if (!exists) return notFound(res, `${kind} "${name}"`);
    send(res, 200, { ...store.boundCapps(cluster, kind, namespace, name), boundFunctions: boundFunctions(cluster, kind, namespace, name) });
  });
}

/** Returns true (after replying 409) when capps or functions still use the resource. */
function inUse(res: ServerResponse, kind: BoundResourceKind, { cluster, namespace, name }: Record<string, string>): boolean {
  const { boundCapps } = store.boundCapps(cluster, kind, namespace, name);
  if (boundCapps.length) {
    error(res, 409, 'CONFLICT', `${kind} ${name} is still in use by Capps: ${boundCapps.join(', ')}`);
    return true;
  }
  const fns = boundFunctions(cluster, kind, namespace, name);
  if (fns.length) error(res, 409, 'CONFLICT', `${kind} ${name} is still in use by functions: ${fns.join(', ')}`);
  return fns.length > 0;
}

// ── ConfigMaps ───────────────────────────────────────────────────────────────

const CM = `${NS}/:namespace/configmaps`;

route('GET', '/api/v1/clusters/:cluster/configmaps', ({ res, params }) => {
  const r = store.listConfigMaps(params.cluster);
  r ? send(res, 200, driftListOf('ConfigMap', params.cluster, r)) : notFound(res, 'cluster');
});
route('GET', CM, ({ res, params, query }) => {
  const r = store.listConfigMaps(params.cluster, params.namespace);
  r ? selectedListOf(res, query, 'ConfigMap', params.cluster, r, params.namespace) : notFound(res, `namespace "${params.namespace}"`);
});
route('GET', `${CM}/names`, ({ res, params }) => {
  const r = store.listConfigMapNames(params.cluster, params.namespace);
  r ? send(res, 200, listOf(r)) : notFound(res, `namespace "${params.namespace}"`);
});
route('POST', CM, ({ res, params, body }) => {
  if (!checkName(res, body.name, 'configmap') || !checkData(res, body.data)) return;
  guarded(res, () => {
    const r = store.createConfigMap(params.cluster, params.namespace, body as unknown as ConfigMapRequest);
    r ? sendWritten(res, 201, r) : notFound(res, 'cluster');
  });
});
route('GET', `${CM}/:name`, ({ res, params }) => {
  const ref: Ref<'ConfigMap'> = { cluster: params.cluster, kind: 'ConfigMap', namespace: params.namespace, name: params.name };
  const r = store.getConfigMap(params.cluster, params.namespace, params.name);
  r ? send(res, 200, store.withDrift(ref, r)) : notFound(res, `configmap "${params.name}"`, missingDetails(ref));
});
route('PUT', `${CM}/:name`, ({ res, params, query, body }) => {
  if (!checkData(res, body.data)) return;
  const r = store.updateConfigMap(params.cluster, params.namespace, params.name, body as unknown as ConfigMapUpdateRequest, onDrift(query));
  r ? sendWritten(res, 200, r) : notFound(res, `configmap "${params.name}"`);
});
route('DELETE', `${CM}/:name`, ({ res, params }) => {
  if (inUse(res, 'configmap', params)) return;
  store.deleteConfigMap(params.cluster, params.namespace, params.name)
    ? sendWritten(res, 204)
    : notFound(res, `configmap "${params.name}"`);
});

boundRoute(CM, 'configmap');

// ── Secrets ──────────────────────────────────────────────────────────────────

const SEC = `${NS}/:namespace/secrets`;

route('GET', '/api/v1/clusters/:cluster/secrets', ({ res, params }) => {
  const r = store.listSecrets(params.cluster);
  r ? send(res, 200, driftListOf('Secret', params.cluster, r)) : notFound(res, 'cluster');
});
route('GET', SEC, ({ res, params, query }) => {
  const r = store.listSecrets(params.cluster, params.namespace);
  r ? selectedListOf(res, query, 'Secret', params.cluster, r, params.namespace) : notFound(res, `namespace "${params.namespace}"`);
});
route('GET', `${SEC}/names`, ({ res, params }) => {
  const r = store.listSecretNames(params.cluster, params.namespace);
  r ? send(res, 200, listOf(r)) : notFound(res, `namespace "${params.namespace}"`);
});
route('POST', SEC, ({ res, params, body }) => {
  if (!checkName(res, body.name, 'secret') || !checkData(res, body.data)) return;
  guarded(res, () => {
    const r = store.createSecret(params.cluster, params.namespace, body as unknown as SecretRequest);
    r ? sendWritten(res, 201, r) : notFound(res, 'cluster');
  });
});
route('GET', `${SEC}/:name`, ({ res, params }) => {
  const ref: Ref<'Secret'> = { cluster: params.cluster, kind: 'Secret', namespace: params.namespace, name: params.name };
  const r = store.getSecret(params.cluster, params.namespace, params.name);
  r ? send(res, 200, store.withDrift(ref, r)) : notFound(res, `secret "${params.name}"`, missingDetails(ref));
});
route('PUT', `${SEC}/:name`, ({ res, params, query, body }) => {
  if (!checkData(res, body.data)) return;
  const r = store.updateSecret(params.cluster, params.namespace, params.name, body as unknown as SecretUpdateRequest, onDrift(query));
  r ? sendWritten(res, 200, r) : notFound(res, `secret "${params.name}"`);
});
route('DELETE', `${SEC}/:name`, ({ res, params }) => {
  if (inUse(res, 'secret', params)) return;
  store.deleteSecret(params.cluster, params.namespace, params.name)
    ? sendWritten(res, 204)
    : notFound(res, `secret "${params.name}"`);
});

boundRoute(SEC, 'secret');

// ── cfunc ────────────────────────────────────────────────────────────────────

registerCfuncRoutes({
  route,
  send,
  error,
  hasNamespace: (cluster, namespace) => Boolean(store.getNamespace(cluster, namespace)),
});

// ── Robots ───────────────────────────────────────────────────────────────────

registerRobotRoutes({
  route,
  send,
  error,
  hasNamespace: (cluster, namespace) => Boolean(store.getNamespace(cluster, namespace)),
});

// ── ImageBuilds ──────────────────────────────────────────────────────────────

registerImageBuildRoutes({
  route,
  send,
  error,
  hasNamespace: (cluster, namespace) => Boolean(store.getNamespace(cluster, namespace)),
});

// ── Capps ────────────────────────────────────────────────────────────────────

const CAPP = `${NS}/:namespace/capps`;
const cappNotFound = (res: ServerResponse, name: string, details?: Record<string, unknown>) =>
  error(res, 404, 'CAPP_NOT_FOUND', `capp "${name}" not found`, details);

route('GET', '/api/v1/clusters/:cluster/capps', ({ res, params }) => {
  const r = store.listCapps(params.cluster);
  r ? send(res, 200, driftListOf('Capp', params.cluster, r)) : notFound(res, 'cluster');
});
route('GET', CAPP, ({ res, params, query }) => {
  const r = store.listCapps(params.cluster, params.namespace);
  r ? selectedListOf(res, query, 'Capp', params.cluster, r, params.namespace) : notFound(res, `namespace "${params.namespace}"`);
});
route('POST', CAPP, ({ res, params, body }) => {
  if (!checkCapp(res, body, true)) return;
  guarded(res, () => {
    const r = store.createCapp(params.cluster, params.namespace, body as unknown as CappRequest);
    r ? sendWritten(res, 201, r) : notFound(res, 'cluster');
  });
});
route('GET', `${CAPP}/:name`, ({ res, params }) => {
  const ref: Ref<'Capp'> = { cluster: params.cluster, kind: 'Capp', namespace: params.namespace, name: params.name };
  const r = store.getCapp(params.cluster, params.namespace, params.name);
  r ? send(res, 200, store.withDrift(ref, r)) : cappNotFound(res, params.name, missingDetails(ref));
});
route('PUT', `${CAPP}/:name`, ({ res, params, query, body }) => {
  if (!checkCapp(res, body, false)) return;
  const r = store.updateCapp(params.cluster, params.namespace, params.name, body as unknown as CappRequest, onDrift(query));
  r ? sendWritten(res, 200, r) : cappNotFound(res, params.name);
});
route('DELETE', `${CAPP}/:name`, ({ res, params }) => {
  store.deleteCapp(params.cluster, params.namespace, params.name) ? sendWritten(res, 204) : cappNotFound(res, params.name);
});
route('POST', `${CAPP}/:name/migrate`, ({ res, params, body }) => {
  const { targetCluster, targetNamespace } = body;
  if (typeof targetCluster !== 'string' || !targetCluster || typeof targetNamespace !== 'string' || !targetNamespace) {
    return badRequest(res, 'targetCluster and targetNamespace are required');
  }
  if (targetCluster === params.cluster && targetNamespace === params.namespace) {
    return badRequest(res, 'target must differ from the source cluster/namespace');
  }
  if (clusterGuard(res, targetCluster)) return;
  const req: MigrateRequest = {
    targetCluster,
    targetNamespace,
    deleteSource: body.deleteSource === true,
    ...(typeof body.targetHostname === 'string' && body.targetHostname ? { targetHostname: body.targetHostname } : {}),
  };
  const r = store.migrateCapp(params.cluster, params.namespace, params.name, req);
  if (r.ok) return sendWritten(res, 200, r.data);
  if (r.error === 'bad_request') return badRequest(res, r.message);
  if (r.error === 'conflict') return error(res, 409, 'CONFLICT', r.message);
  error(res, 404, r.error === 'source_not_found' ? 'CAPP_NOT_FOUND' : r.error === 'target_cluster_not_found' ? 'CLUSTER_NOT_FOUND' : 'NOT_FOUND', r.message);
});

route('POST', `${CAPP}/:name/rollout`, ({ res, params, body }) => {
  const { action, revision } = body;
  if (action !== 'promote' && action !== 'abort' && action !== 'retry') {
    return badRequest(res, 'action must be one of promote, abort, retry');
  }
  if (typeof revision !== 'string' || !revision) return badRequest(res, 'revision is required');
  guarded(res, () => {
    const req: RolloutActionRequest = { action, revision };
    const r = store.rolloutAction(params.cluster, params.namespace, params.name, req);
    r ? send(res, 202, r) : cappNotFound(res, params.name);
  });
});
route('DELETE', `${CAPP}/:name/rollout/strategy`, ({ res, params, query }) => {
  const r = store.removeRolloutStrategy(params.cluster, params.namespace, params.name, onDrift(query));
  r ? sendWritten(res, 200, r) : cappNotFound(res, params.name);
});

// ── Capp revisions ───────────────────────────────────────────────────────────

const REV =`${CAPP}/:name/revisions`;

/** Parses :revision like the backend; replies 400 and returns undefined when invalid. */
function revisionNumber(res: ServerResponse, param: string): number | undefined {
  const n = /^[+-]?\d+$/.test(param) ? Number(param) : NaN;
  if (Number.isSafeInteger(n) && n >= 1) return n;
  badRequest(res, `invalid revision "${param}": must be a positive integer`);
  return undefined;
}
const revisionNotFound = (res: ServerResponse, name: string, n: number) =>
  error(res, 404, 'NOT_FOUND', `CappRevision "${name} revision ${n}" not found`);

route('GET', REV, ({ res, params }) => {
  const r = store.listRevisions(params.cluster, params.namespace, params.name);
  r ? send(res, 200, listOf(r)) : notFound(res, 'cluster');
});
route('GET', `${REV}/:revision`, ({ res, params }) => {
  const n = revisionNumber(res, params.revision);
  if (n === undefined) return;
  const r = store.getRevision(params.cluster, params.namespace, params.name, n);
  r ? send(res, 200, r) : revisionNotFound(res, params.name, n);
});
route('POST', `${REV}/:revision/rollback`, ({ res, params }) => {
  const n = revisionNumber(res, params.revision);
  if (n === undefined) return;
  const r = store.rollbackCapp(params.cluster, params.namespace, params.name, n);
  r.ok ? sendWritten(res, 200, r.data) : error(res, 404, 'NOT_FOUND', r.message);
});

// ── Drift ────────────────────────────────────────────────────────────────────

/** Registers a kind's revert and accept routes. `ref` may reply itself and return undefined. */
function driftRoutes(pattern: string, ref: (ctx: Ctx, action: 'revert' | 'accept') => Ref | undefined): void {
  for (const action of ['revert', 'accept'] as const) {
    route('POST', `${pattern}/drift/${action}`, (ctx) => {
      store.desired.require();
      const { generation = 0, liveVersion } = ctx.body;
      if (typeof generation !== 'number' || (liveVersion !== undefined && typeof liveVersion !== 'string')) {
        return badRequest(ctx.res, 'invalid request body: generation must be a number and liveVersion a string');
      }
      const target = ref(ctx, action);
      if (!target) return;
      const seen = { generation, liveVersion };
      send(ctx.res, 200, action === 'revert' ? store.revertDrift(target, seen) : store.acceptDrift(target, seen));
    });
  }
}

const objectRef = (kind: Kind) => ({ params }: Ctx): Ref => ({ cluster: params.cluster, kind, namespace: params.namespace, name: params.name });
driftRoutes(`${CAPP}/:name`, objectRef('Capp'));
driftRoutes(`${CM}/:name`, objectRef('ConfigMap'));
driftRoutes(`${SEC}/:name`, objectRef('Secret'));
driftRoutes(`${NS}/:namespace`, ({ res, params }, action) => {
  // Reverting a namespace needs the permission of PUT; accepting one only needs a read.
  if (action === 'revert' && accessibleNamespaces(params.cluster)) {
    error(res, 403, 'FORBIDDEN', 'not allowed to update namespaces');
    return undefined;
  }
  return namespaceRef(params.cluster, params.namespace);
});
route('POST', `${NS}/:namespace/drift/adopt`, ({ res, params }) => {
  send(res, 200, store.adoptDrift(params.cluster, params.namespace));
});

// ── Metrics ──────────────────────────────────────────────────────────────────

route('GET', `${CAPP}/:name/metrics`, ({ res, params }) => {
  if (!store.getCapp(params.cluster, params.namespace, params.name)) return cappNotFound(res, params.name);
  send(res, 200, { items: listMetrics() });
});

route('GET', `${CAPP}/:name/metrics/:metric`, ({ res, params, query }) => {
  if (!store.getCapp(params.cluster, params.namespace, params.name)) return cappNotFound(res, params.name);
  const result = queryMetric(params.metric, query);
  if (result.ok) return send(res, 200, result.body);
  if (result.status === 404) return error(res, 404, 'NOT_FOUND', result.message);
  badRequest(res, result.message);
});

// ── Logs ─────────────────────────────────────────────────────────────────────

route('GET', `${CAPP}/:name/logs`, ({ req, res, params, query }) => {
  if (!store.getCapp(params.cluster, params.namespace, params.name)) return cappNotFound(res, params.name);
  if (!streamLogs(req, res, params.name, 'user-container', query, CORS)) {
    badRequest(res, 'tailLines must be between 0 and 1000');
  }
});

// ── Server ───────────────────────────────────────────────────────────────────

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const method = req.method ?? 'GET';

  if (method === 'OPTIONS') return send(res, 204);
  if (LATENCY_MS > 0) await new Promise((r) => setTimeout(r, LATENCY_MS));

  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(path);
    if (!m) continue;

    // Everything under /clusters needs a Bearer token. /auth/*, /sizes and health
    // checks stay public, matching the real backend (openapi: "No authentication required").
    if (path.startsWith('/api/v1/clusters') && !auth.authenticate(req)) {
      return error(res, 401, 'UNAUTHORIZED', 'missing or invalid credentials');
    }
    const params: Record<string, string> = {};
    for (let i = 0; i < r.names.length; i++) {
      try {
        params[r.names[i]] = decodeURIComponent(m[i + 1]);
      } catch {
        return badRequest(res, 'malformed URL encoding');
      }
    }
    // Resource routes: 404 for unknown cluster, 503 for unhealthy (cluster detail stays readable).
    const isClusterDetail = /^\/api\/v1\/clusters\/[^/]+\/?$/.test(path);
    if (params.cluster && !isClusterDetail && clusterGuard(res, params.cluster)) return;
    if (params.cluster && rbacGuard(res, method, path, params)) return;

    let body: Body = {};
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      try {
        body = await readBody(req);
      } catch (e) {
        return badRequest(res, (e as Error).message);
      }
    }
    store.desired.startRequest(auth.userOf(req));
    return guarded(res, () => r.handler({ req, res, params, query: url.searchParams, body }));
  }

  console.warn(`[mock] no route for ${method} ${path}`);
  error(res, 404, 'NOT_FOUND', `no mock route for ${method} ${path}`);
}

const server = createServer((req, res) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.url} ${res.statusCode} ${Date.now() - start}ms`);
  });
  handle(req, res).catch((e: unknown) => {
    console.error('[mock] handler error', e);
    if (!res.headersSent) error(res, 500, 'INTERNAL_ERROR', e instanceof Error ? e.message : 'internal error');
  });
});

/**
 * What studio's publish writes through capp-backend, each object labelled
 * with its app: the Capp, the runtime Secret and a function. Existing ones are kept.
 */
function deployStudioApp(cluster: string, ns: string, app: string): void {
  const labels = { 'studio.rcs.dana.io/app': app };
  const secret = `studio-rt-${app}`;
  try {
    if (!store.getSecret(cluster, ns, secret)) {
      store.createSecret(cluster, ns, { name: secret, namespace: ns, type: 'Opaque', labels, data: {
        RCS_DATA_PROVIDER: 'http', RCS_DATA_URL: `http://${app}.${ns}.svc.cluster.local/_rcs/data`, RCS_DATA_TOKEN: 'mock-token', RCS_APP_ID: `${cluster}/${ns}/${app}`,
      } });
    }
    if (!store.getCapp(cluster, ns, app)) {
      store.createCapp(cluster, ns, {
        name: app, labels, containerName: 'app', containerPort: 3000, scaleSpec: { maxReplicas: 1 },
        imageUpdate: { repository: `registry.example.com/rcs-apps/${cluster}/${ns}/${app}`, tag: 'latest', credentialsSecretRef: 'studio-registry' },
        routeSpec: { hostname: `${app}-${ns}.apps.example.com`, tlsEnabled: true },
      });
    }
    deployStudioFunction(cluster, ns, app, 'report');
  } catch (e) {
    console.log(`[mock] could not deploy studio app ${app}: ${String(e)}`);
  }
}

const seed = seedStore(store);
for (const c of store.listClusters()) {
  const namespaces = (store.listNamespaces(c.name)?.items ?? []).map((ns) => ns.name);
  seedCfunc(c.name, namespaces);
  if (namespaces[0]) seedRobots(c.name, namespaces[0]);
  if (namespaces[0]) seedImageBuilds(c.name, namespaces[0]);
}
if (STUDIO_PORT > 0) {
  startStudioMock(STUDIO_PORT, {
    world: {
      clusters: () => store.listClusters().filter((c) => c.healthy).map((c) => c.name),
      namespaces: (cluster) => {
        const items = store.listNamespaces(cluster)?.items;
        if (!items) return undefined;
        const allowed = accessibleNamespaces(cluster);
        return items.map((ns) => ns.name).filter((name) => !allowed || allowed.has(name));
      },
      deploy: (cluster, ns, app) => deployStudioApp(cluster, ns, app),
    },
    // Studio checks the console's token with capp-backend (whoami).
    whoami: (req) => (auth.authenticate(req) ? { username: auth.userOf(req) || 'mock-user', groups: [] } : undefined),
    consoleUrl: process.env.MOCK_FRONTEND_URL ?? 'http://localhost:3000',
    publicUrl: `http://localhost:${STUDIO_PORT}`,
    log: (line) => console.log(`[studio] ${line}`),
  }).on('listening', () => console.log(`[mock] studio mock listening on http://localhost:${STUDIO_PORT}`));
}

server.listen(PORT, () => {
  console.log(`[mock] capp-backend mock listening on http://localhost:${PORT}`);
  console.log(`[mock] seed=${seed} (MOCK_SEED=${seed} to reproduce)  auth=${auth.authMode}  latency=${LATENCY_MS}ms  desired-state=${desiredStateMode}`);
  for (const c of store.listClusters()) {
    const nss = store.listNamespaces(c.name)?.items.length ?? 0;
    const capps = store.listCapps(c.name)?.length ?? 0;
    const cms = store.listConfigMaps(c.name)?.length ?? 0;
    const secrets = store.listSecrets(c.name)?.length ?? 0;
    console.log(
      `[mock]   ${c.name}${c.healthy ? '' : ' (UNHEALTHY)'}${c.isOpenShift ? ' (openshift)' : ''}: ${nss} namespaces, ${capps} capps, ${cms} configmaps, ${secrets} secrets`,
    );
  }
});
