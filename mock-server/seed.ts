/**
 * Seed data for the mock store, generated with @faker-js/faker.
 * Usage: `const seed = seedStore(store)`; reproducible via MOCK_SEED or the `seed` argument.
 */
import { faker } from '@faker-js/faker/locale/en';
import type {
  BareCappResponse,
  CappResponse,
  CappRevisionResponse,
  CappSize,
  ClusterMeta,
  ConditionResponse,
  EnvVar,
  LogSpec,
  NFSVolume,
  ResourceSpec,
  RouteSpec,
  ScaleSpec,
} from '../src/types/capp';
import type { ConfigMapResponse } from '../src/types/configmap';
import type { SecretResponse } from '../src/types/secret';
import type { NamespaceItem } from '../src/api/namespaces';
import { ANNOTATION_MESSAGE } from '../src/types/capp';
import { buildDockerConfigJson, DOCKER_CONFIG_JSON_KEY, DOCKER_CONFIG_JSON_TYPE } from '../src/utils/dockerConfig';
import { cappConditions, failuresFor, progressing, requiredCapabilities } from './conditions';
import { namespaceRef } from './desired';
import { seedRollout, type RolloutScenario } from './rollouts';
import { REVISION_HISTORY_LIMIT, SIZES, toRevision, type MockStore } from './store';

const dns = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

function uniqueName(used: Set<string>, make: () => string): string {
  let n = dns(make());
  for (let i = 2; used.has(n); i++) n = `${n.replace(/-\d+$/, '')}-${i}`;
  used.add(n);
  return n;
}

const iso = (now: number, minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
const semver = () => `${faker.number.int({ min: 0, max: 3 })}.${faker.number.int({ min: 0, max: 20 })}.${faker.number.int({ min: 0, max: 9 })}`;

function genClusters(): ClusterMeta[] {
  // 3 clusters: two healthy (so migration has a target) + one unhealthy
  const count = 3;
  const names = ['prod-east', 'prod-west', 'staging', 'dev', 'dr-site'];
  const picked = faker.helpers.shuffle(names).slice(0, count);
  return picked.map((name, i): ClusterMeta => {
    return {
      name,
      displayName: `${faker.location.city()} (${name})`,
      healthy: !(i === count - 1), // last one is unhealthy
      ...(i === 1 ? { isOpenShift: true } : {}),
    };
  });
}

function genSecret(ns: string, name: string, rv: string, now: number): SecretResponse {
  return {
    name,
    namespace: ns,
    type: 'Opaque',
    data: {
      username: faker.internet.username(),
      password: faker.internet.password({ length: 20 }),
      ...(faker.datatype.boolean() ? { 'api-key': faker.string.alphanumeric(32) } : {}),
    },
    createdAt: iso(now, faker.number.int({ min: 60, max: 60 * 24 * 90 })),
    uid: faker.string.uuid(),
    resourceVersion: rv,
  };
}

const REGISTRIES = ['ghcr.io', 'docker.io', 'quay.io', 'registry.internal.example.com:5000'];

function genPullSecret(ns: string, names: Set<string>, rv: string, now: number): SecretResponse {
  const server = faker.helpers.arrayElement(REGISTRIES);
  const name = uniqueName(names, () => `${server.split(/[.:]/)[0]}-pull-secret`);
  const username = faker.internet.username().toLowerCase();
  return {
    name,
    namespace: ns,
    type: DOCKER_CONFIG_JSON_TYPE,
    data: {
      [DOCKER_CONFIG_JSON_KEY]: buildDockerConfigJson({
        server,
        username,
        password: faker.string.alphanumeric(36),
        ...(faker.datatype.boolean() ? { email: faker.internet.email().toLowerCase() } : {}),
      }),
    },
    createdAt: iso(now, faker.number.int({ min: 60, max: 60 * 24 * 90 })),
    uid: faker.string.uuid(),
    resourceVersion: rv,
  };
}

function genConfigMap(ns: string, name: string, rv: string, now: number): ConfigMapResponse {
  return {
    name,
    namespace: ns,
    data: {
      LOG_LEVEL: faker.helpers.arrayElement(['debug', 'info', 'warn']),
      API_URL: faker.internet.url({ appendSlash: false }),
      'app.properties': `feature.${faker.word.noun()}=${faker.datatype.boolean()}\ntimeout=${faker.number.int({ min: 5, max: 60 })}`,
    },
    createdAt: iso(now, faker.number.int({ min: 60, max: 60 * 24 * 90 })),
    uid: faker.string.uuid(),
    resourceVersion: rv,
  };
}

/** 70% ready, 15% failed on a random capability, 15% rolling out. */
function genConditions(capp: CappResponse, now: number): ConditionResponse[] {
  const t = iso(now, faker.number.int({ min: 1, max: 60 * 48 }));
  const caps = requiredCapabilities(capp);
  const roll = faker.number.float();
  if (roll < 0.7 || caps.length === 0) return cappConditions(capp, t);
  if (roll < 0.85) {
    const cap = faker.helpers.arrayElement(caps.includes('Serving') ? [...caps, 'Serving', 'Serving'] as const : caps);
    return cappConditions(capp, t, faker.helpers.arrayElement(failuresFor(capp, cap)));
  }
  return cappConditions(capp, t, caps.includes('Serving') ? progressing(capp) : undefined);
}

interface NsObjects {
  secrets: SecretResponse[];
  configMaps: ConfigMapResponse[];
  pullSecrets: SecretResponse[];
}

function genCapp(
  name: string,
  ns: string,
  cluster: string,
  objs: NsObjects,
  rv: string,
  now: number,
  usedVolNames: Set<string>,
): CappResponse {
  const org = faker.helpers.arrayElement(['dana-team', 'acme', 'platform', 'payments']);
  const image = `ghcr.io/${org}/${dns(faker.word.noun())}:${semver()}`;
  const created = iso(now, faker.number.int({ min: 30, max: 60 * 24 * 60 }));
  const state = faker.helpers.weightedArrayElement([
    { value: 'enabled' as const, weight: 8 },
    { value: 'disabled' as const, weight: 2 },
  ]);

  const useSize = faker.datatype.boolean();
  const size: CappSize | undefined = useSize ? faker.helpers.arrayElement(['small', 'medium', 'large'] as const) : undefined;
  const resources: ResourceSpec = size
    ? SIZES[size]
    : {
        requests: { cpu: `${faker.helpers.arrayElement([50, 100, 200])}m`, memory: `${faker.helpers.arrayElement([64, 128, 256])}Mi` },
        limits: { cpu: `${faker.helpers.arrayElement([300, 500, 1000])}m`, memory: `${faker.helpers.arrayElement([512, 1024, 2048])}Mi` },
      };

  const minReplicas = faker.number.int({ min: 0, max: 2 });
  const scaleSpec: ScaleSpec = {
    metric: faker.helpers.arrayElement(['concurrency', 'cpu', 'memory', 'rps'] as const),
    minReplicas,
    maxReplicas: minReplicas + faker.number.int({ min: 1, max: 8 }),
    ...(faker.datatype.boolean() ? { scaleDelaySeconds: faker.helpers.arrayElement([30, 60, 120]) } : {}),
  };

  const env: EnvVar[] = [
    { name: 'APP_ENV', value: faker.helpers.arrayElement(['production', 'staging', 'development']) },
    { name: 'PORT', value: '8080' },
  ];
  if (objs.secrets.length && faker.datatype.boolean({ probability: 0.7 })) {
    const s = faker.helpers.arrayElement(objs.secrets);
    env.push({ name: 'DB_PASSWORD', valueFrom: { secretKeyRef: { name: s.name, key: 'password' } } });
  }
  if (objs.configMaps.length && faker.datatype.boolean({ probability: 0.7 })) {
    const m = faker.helpers.arrayElement(objs.configMaps);
    env.push({ name: 'LOG_LEVEL', valueFrom: { configMapKeyRef: { name: m.name, key: 'LOG_LEVEL' } } });
  }

  const capp: CappResponse = {
    name,
    namespace: ns,
    createdAt: created,
    uid: faker.string.uuid(),
    resourceVersion: rv,
    scaleSpec,
    state,
    image,
    containerName: name,
    ...(size ? { size } : {}),
    resources,
    env,
    status: {
      conditions: [],
      stateStatus: { state, lastChange: iso(now, faker.number.int({ min: 1, max: 60 * 24 * 10 })) },
      defaultUrl: `http://${name}.${ns}.knative.${cluster}.example.com`,
    },
  };

  if (faker.datatype.boolean({ probability: 0.25 })) capp.labels = { team: faker.helpers.arrayElement(['payments', 'platform', 'search']) };
  if (faker.datatype.boolean({ probability: 0.2 })) {
    capp.annotations = { 'rcs.dana.io/owner': faker.internet.email().toLowerCase() };
  }
  if (faker.datatype.boolean({ probability: 0.2 })) {
    capp.annotations = {
      ...capp.annotations,
      [ANNOTATION_MESSAGE]: faker.helpers.arrayElement([
        'Scheduled maintenance on Sunday 02:00–04:00 UTC. Expect brief downtime.',
        'This Capp is deprecated and will be removed at the end of the quarter. Migrate to the v2 service.',
        'Owned by the platform team. Contact #platform-support before changing scaling settings.',
        'Image is pinned to a known-good version while an upstream regression is investigated.',
      ]),
    };
  }

  if (faker.datatype.boolean({ probability: 0.6 })) {
    const route: RouteSpec = {
      hostname: `${name}.${ns}.apps.${cluster}.example.com`,
      tlsEnabled: faker.datatype.boolean(),
      routeTimeoutSeconds: faker.datatype.boolean() ? faker.helpers.arrayElement([30, 60, 300]) : null,
    };
    capp.routeSpec = route;
  }

  if (objs.secrets.length && faker.datatype.boolean({ probability: 0.3 })) {
    const s = faker.helpers.arrayElement(objs.secrets);
    const log: LogSpec = {
      type: faker.helpers.arrayElement(['elastic', 'elastic-datastream'] as const),
      host: `elastic.${cluster}.example.com`,
      target: `logs-${ns}`,
      user: faker.internet.username().toLowerCase().replace(/[^a-z0-9]/g, ''),
      passwordSecret: s.name,
      passwordKey: 'password',
    };
    capp.logSpec = log;
  }

  // NFS volumes must be mounted (operator webhook rejects unmounted NFS volumes)
  if (faker.datatype.boolean({ probability: 0.3 })) {
    const nfsVolumes: NFSVolume[] = [];
    capp.volumeMounts = [];
    for (let i = 0; i < faker.number.int({ min: 1, max: 2 }); i++) {
      const vname = uniqueName(usedVolNames, () => `nfs-${faker.word.noun()}`);
      nfsVolumes.push({
        name: vname,
        server: faker.internet.ipv4(),
        path: `/exports/${dns(faker.word.noun())}`,
        capacity: `${faker.helpers.arrayElement([5, 10, 50, 100])}Gi`,
        nfsVersion: '4',
      });
      capp.volumeMounts.push({ name: vname, mountPath: `/mnt/${vname}` });
    }
    capp.nfsVolumes = nfsVolumes;
  }
  if (objs.secrets.length && faker.datatype.boolean({ probability: 0.25 })) {
    const s = faker.helpers.arrayElement(objs.secrets);
    capp.secretVolumes = [{ name: `secret-${s.name}`.slice(0, 50), secretName: s.name, mountPath: `/etc/secrets/${s.name}` }];
  }
  if (objs.configMaps.length && faker.datatype.boolean({ probability: 0.25 })) {
    const m = faker.helpers.arrayElement(objs.configMaps);
    capp.configMapVolumes = [{ name: `config-${m.name}`.slice(0, 50), configMapName: m.name, mountPath: `/etc/config/${m.name}` }];
  }

  if (objs.configMaps.length && faker.datatype.boolean({ probability: 0.4 })) {
    capp.envFrom = [{ configMapRef: { name: faker.helpers.arrayElement(objs.configMaps).name } }];
    if (objs.secrets.length) capp.envFrom.push({ prefix: 'DB_', secretRef: { name: faker.helpers.arrayElement(objs.secrets).name } });
  }

  if (objs.pullSecrets.length && faker.datatype.boolean({ probability: 0.5 })) {
    capp.imagePullSecrets = [faker.helpers.arrayElement(objs.pullSecrets).name];
  }

  capp.status.conditions = genConditions(capp, now);
  return capp;
}

/** One plausible edit, applied in reverse to derive an older version of a capp. */
const EDITS: Array<(c: BareCappResponse) => void> = [
  (c) => {
    c.image = c.image.replace(/:[^:]+$/, `:${semver()}`);
  },
  (c) => {
    const min = c.scaleSpec.minReplicas ?? 0;
    c.scaleSpec = { ...c.scaleSpec, maxReplicas: min + faker.number.int({ min: 1, max: 8 }) };
  },
  (c) => {
    c.env = (c.env ?? []).map((e) =>
      e.name === 'APP_ENV' ? { ...e, value: faker.helpers.arrayElement(['production', 'staging', 'development']) } : e,
    );
  },
  (c) => {
    c.state = c.state === 'disabled' ? 'enabled' : 'disabled';
  },
  (c) => {
    if (!c.size) return;
    c.size = faker.helpers.arrayElement((['small', 'medium', 'large'] as const).filter((s) => s !== c.size));
    c.resources = SIZES[c.size];
  },
  (c) => {
    if (!c.annotations?.[ANNOTATION_MESSAGE]) return;
    const { [ANNOTATION_MESSAGE]: _, ...rest } = c.annotations;
    if (Object.keys(rest).length) c.annotations = rest;
    else delete c.annotations;
  },
];

/**
 * Revision history for a seeded capp, ending with its current state. Older versions are
 * derived by undoing random edits; numbering sometimes starts above 1, as if trimmed.
 */
function genRevisions(capp: CappResponse, now: number): CappRevisionResponse[] {
  const count = faker.number.int({ min: 1, max: 6 });
  const first = faker.datatype.boolean({ probability: 0.2 }) ? faker.number.int({ min: 2, max: REVISION_HISTORY_LIMIT }) : 1;
  const created = capp.createdAt ? Date.parse(capp.createdAt) : now - 60 * 60_000;
  // Ascending timestamps between creation and now; the first revision is at creation.
  const times = [created, ...Array.from({ length: count - 1 }, () => faker.number.int({ min: created, max: now }))].sort((a, b) => a - b);

  const versions: BareCappResponse[] = [structuredClone(capp)];
  for (let i = 1; i < count; i++) {
    const older = structuredClone(versions[0]);
    const before = JSON.stringify(older);
    for (const edit of faker.helpers.arrayElements(EDITS, { min: 1, max: 2 })) edit(older);
    if (JSON.stringify(older) === before) EDITS[0](older); // no-op edits (no size/message): bump the image
    versions.unshift(older);
  }
  return versions.map((v, i) =>
    toRevision(v, first + i, {
      createdAt: new Date(times[i]).toISOString(),
      uid: faker.string.uuid(),
      resourceVersion: String(faker.number.int({ min: 100, max: 999 })),
    }),
  );
}

/** Records everything in the cluster but `unmanagedNs` itself as desired state, so that it starts in sync. */
function recordCluster(store: MockStore, cluster: string, unmanagedNs: string, now: number): void {
  const by = () => faker.internet.email().toLowerCase();
  const at = () => now - faker.number.int({ min: 1, max: 60 * 24 * 7 }) * 60_000;
  for (const ns of store.listNamespaces(cluster)?.items ?? []) {
    if (ns.name !== unmanagedNs) store.desired.seed(namespaceRef(cluster, ns.name), ns, by(), at());
  }
  for (const c of store.listCapps(cluster) ?? []) {
    store.desired.seed({ cluster, kind: 'Capp', namespace: c.namespace, name: c.name }, c, by(), at());
  }
  for (const m of store.listConfigMaps(cluster) ?? []) {
    store.desired.seed({ cluster, kind: 'ConfigMap', namespace: m.namespace, name: m.name }, m, by(), at());
  }
  for (const s of store.listSecrets(cluster) ?? []) {
    store.desired.seed({ cluster, kind: 'Secret', namespace: s.namespace, name: s.name }, s, by(), at());
  }
}

/**
 * Records the cluster, then adds drift in every state, named so it is easy to find: `drift-changed`, `drift-missing` and
 * `drift-unmanaged` of each kind in the first namespace, a changed second and an unmanaged third
 * namespace, and a missing `drift-missing` namespace.
 */
function seedDrift(store: MockStore, cluster: string, namespaces: string[], now: number): void {
  const [ns, changedNs, unmanagedNs] = namespaces;
  recordCluster(store, cluster, unmanagedNs, now);
  const by = 'owner@example.com';
  const at = now - 2 * 24 * 60 * 60_000;
  const ref = <K extends 'Capp' | 'ConfigMap' | 'Secret'>(kind: K, name: string) => ({ cluster, kind, namespace: ns, name });
  const capp = (name: string): CappResponse => {
    const c: CappResponse = {
      ...genCapp(name, ns, cluster, { secrets: [], configMaps: [], pullSecrets: [] }, store.allocResourceVersion(), now, new Set()),
      state: 'enabled',
      labels: { team: 'payments' },
      annotations: { 'rcs.dana.io/owner': by },
      image: 'ghcr.io/dana-team/checkout:1.4.0',
      scaleSpec: { metric: 'concurrency', minReplicas: 1, maxReplicas: 5 },
      size: 'small',
      resources: SIZES.small,
    };
    c.status.stateStatus = { state: 'enabled', lastChange: iso(now, 30) };
    c.status.conditions = cappConditions(c, iso(now, 30));
    return c;
  };

  const recorded = capp('drift-changed');
  store.desired.seed(ref('Capp', recorded.name), recorded, by, at);
  const changed: CappResponse = {
    ...structuredClone(recorded),
    image: 'ghcr.io/dana-team/checkout:1.4.1-hotfix',
    scaleSpec: { ...recorded.scaleSpec, maxReplicas: 10 },
    size: 'medium',
    resources: SIZES.medium,
    env: [...(recorded.env ?? []), { name: 'DEBUG', value: 'true' }],
    labels: undefined,
  };
  store.putCapp(cluster, changed);
  const versions = [recorded, changed].map((c, i) =>
    toRevision(c, i + 1, { createdAt: iso(now, 60 - 30 * i), uid: faker.string.uuid(), resourceVersion: store.allocResourceVersion() }),
  );
  store.putRevisions(cluster, ns, changed.name, versions);

  store.desired.seed(ref('Capp', 'drift-missing'), capp('drift-missing'), by, at);
  const unmanaged = capp('drift-unmanaged');
  store.putCapp(cluster, unmanaged);
  store.putRevisions(cluster, ns, unmanaged.name, genRevisions(unmanaged, now));

  const cm = (name: string) => genConfigMap(ns, name, store.allocResourceVersion(), now);
  const recordedCm = cm('drift-changed');
  store.desired.seed(ref('ConfigMap', recordedCm.name), recordedCm, by, at);
  const { API_URL: _removed, ...cmData } = recordedCm.data;
  store.putConfigMap(cluster, { ...recordedCm, data: { ...cmData, LOG_LEVEL: 'trace', ADDED_BY_HAND: 'true' } });
  store.desired.seed(ref('ConfigMap', 'drift-missing'), cm('drift-missing'), by, at);
  store.putConfigMap(cluster, cm('drift-unmanaged'));

  const secret = (name: string) => genSecret(ns, name, store.allocResourceVersion(), now);
  const recordedSecret = secret('drift-changed');
  store.desired.seed(ref('Secret', recordedSecret.name), recordedSecret, by, at);
  store.putSecret(cluster, { ...recordedSecret, data: { ...recordedSecret.data, password: faker.internet.password({ length: 20 }) } });
  store.desired.seed(ref('Secret', 'drift-missing'), secret('drift-missing'), by, at);
  store.putSecret(cluster, secret('drift-unmanaged'));

  const item = store.getNamespace(cluster, changedNs)!;
  store.putNamespace(cluster, {
    ...item,
    users: [...(item.users ?? []), 'added-by-hand@example.com'],
    quota: { ...item.quota, pods: (item.quota?.pods ?? 0) * 2 },
  });
  store.desired.seed(namespaceRef(cluster, 'drift-missing'), { ...item, name: 'drift-missing' }, by, at);
}

/**
 * Fills `store` with 3 clusters of namespaces, capps, configmaps and secrets.
 * @param seed  defaults to MOCK_SEED (if numeric) else random
 * @param now   reference time in ms (override for byte-identical output across runs)
 * @returns the seed used (log it so a run can be reproduced)
 */
export function seedStore(store: MockStore, seed?: number, now: number = Date.now()): number {
  const envSeed = process.env.MOCK_SEED ? Number.parseInt(process.env.MOCK_SEED, 10) : NaN;
  const used = seed ?? (Number.isFinite(envSeed) ? envSeed : faker.number.int({ min: 1, max: 2 ** 31 - 1 }));
  faker.seed(used);
  store.reset();

  for (const meta of genClusters()) {
    const nsCount = faker.number.int({ min: 3, max: 6 });
    const nsNames = new Set<string>();
    const nsList: string[] = [];
    for (let i = 0; i < nsCount; i++) {
      nsList.push(uniqueName(nsNames, () => `${faker.word.noun()}-${faker.helpers.arrayElement(['dev', 'prod', 'staging', 'team'])}`));
    }
    if (faker.datatype.boolean({ probability: 0.4 })) meta.allowedNamespaces = nsList.slice(0, Math.max(2, nsCount - 1));
    store.addCluster(meta);

    nsList.forEach((ns, nsIndex) => {
      const pods = faker.helpers.arrayElement([20, 50, 100]);
      const item: NamespaceItem = {
        name: ns,
        status: 'Active',
        canEdit: faker.datatype.boolean({ probability: 0.75 }),
        quota: {
          cpu: `${faker.helpers.arrayElement([4, 8, 16])}`,
          memory: `${faker.helpers.arrayElement([8, 16, 32])}Gi`,
          pods,
          used: {
            cpu: `${faker.number.int({ min: 100, max: 3000 })}m`,
            memory: `${faker.number.int({ min: 256, max: 6000 })}Mi`,
            pods: faker.number.int({ min: 0, max: Math.floor(pods / 2) }),
          },
        },
        users: Array.from({ length: faker.number.int({ min: 1, max: 4 }) }, () => faker.internet.email().toLowerCase()),
      };
      store.putNamespace(meta.name, item);

      const secretNames = new Set<string>();
      const secrets = Array.from({ length: faker.number.int({ min: 1, max: 4 }) }, () =>
        genSecret(ns, uniqueName(secretNames, () => `${faker.word.noun()}-${faker.helpers.arrayElement(['credentials', 'tls', 'token'])}`), store.allocResourceVersion(), now),
      );
      const cmNames = new Set<string>();
      const configMaps = Array.from({ length: faker.number.int({ min: 1, max: 4 }) }, () =>
        genConfigMap(ns, uniqueName(cmNames, () => `${faker.word.noun()}-${faker.helpers.arrayElement(['config', 'settings', 'env'])}`), store.allocResourceVersion(), now),
      );
      // Image pull secrets: always in the first namespace, sometimes elsewhere.
      // Kept out of `secrets` so capps never reference them via env/volumes.
      const pullSecrets = nsIndex === 0 || faker.datatype.boolean({ probability: 0.5 })
        ? [genPullSecret(ns, secretNames, store.allocResourceVersion(), now)]
        : [];
      [...secrets, ...pullSecrets].forEach((s) => store.putSecret(meta.name, s));
      configMaps.forEach((m) => store.putConfigMap(meta.name, m));

      const cappNames = new Set<string>();
      const volNames = new Set<string>();
      const cappCount = faker.number.int({ min: 2, max: 8 });
      for (let i = 0; i < cappCount; i++) {
        const name = uniqueName(cappNames, () => `${faker.word.adjective()}-${faker.word.noun()}`);
        const capp = genCapp(name, ns, meta.name, { secrets, configMaps, pullSecrets }, store.allocResourceVersion(), now, volNames);
        store.putCapp(meta.name, capp);
        store.putRevisions(meta.name, ns, name, genRevisions(capp, now));
      }

      // One capp per rollout state in the first namespace, named so they are easy to find.
      if (nsIndex === 0) {
        const scenarios: Array<[string, RolloutScenario]> = [
          ['rollout-canary', 'progressing'],
          ['rollout-holding', 'holding'],
          ['rollout-failed', 'failed'],
          ['rollout-rolled-back', 'rolledBack'],
          ['rollout-stable', 'stable'],
        ];
        for (const [name, scenario] of scenarios) {
          const capp = genCapp(name, ns, meta.name, { secrets, configMaps, pullSecrets }, store.allocResourceVersion(), now, volNames);
          capp.state = 'enabled';
          capp.status.stateStatus = { state: 'enabled', lastChange: iso(now, 30) };
          seedRollout(capp, scenario, now);
          capp.status.conditions = cappConditions(capp, iso(now, 30));
          store.putCapp(meta.name, capp);
          store.putRevisions(meta.name, ns, name, genRevisions(capp, now));
        }
      }
    });
    seedDrift(store, meta.name, nsList, now);
  }
  return used;
}
