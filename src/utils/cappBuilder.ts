import yaml from 'js-yaml';
import { CappRequest, CappResponse, LegacyCapp, LegacyCappSpec, ScaleMetric, CappState, CappSize, ResourceSpec, ResourceQuantities, EnvFromSource, RolloutStrategy, ROLLOUT_ON_BOUND_CHANGE_ANNOTATION, DEFAULT_CONTAINER_PORT } from '@/types/capp';
import type { CappFormValues, EnvFromFormEntry } from '@/components/capps/CappForm';
import { shortDuration } from '@/utils/rollout';
import { toNfsVersion } from '@/utils/nfsVersion';

/** Undefined when no stages are set, which keeps any strategy the Capp already has. */
function buildRolloutStrategy(values: CappFormValues): RolloutStrategy | undefined {
  if (values.rolloutStages.length === 0) return undefined;
  return {
    stages: values.rolloutStages.map((s, i) => ({
      percent: s.percent as number,
      ...(i < values.rolloutStages.length - 1 && s.duration ? { duration: s.duration } : {}),
    })),
    ...(values.rolloutAutoRollback ? { autoRollback: true } : {}),
    ...(values.rolloutProgressDeadline ? { progressDeadline: values.rolloutProgressDeadline } : {}),
  };
}

export function rolloutFormValues(
  strategy: RolloutStrategy | undefined,
): Pick<CappFormValues, 'rolloutStages' | 'rolloutAutoRollback' | 'rolloutProgressDeadline'> {
  return {
    rolloutStages: (strategy?.stages ?? []).map((s) => ({ percent: s.percent, duration: shortDuration(s.duration) })),
    rolloutAutoRollback: strategy?.autoRollback ?? false,
    rolloutProgressDeadline: shortDuration(strategy?.progressDeadline),
  };
}

function buildEnvFrom(entries: EnvFromFormEntry[]): EnvFromSource[] {
  return entries.map(({ kind, name, prefix }) => ({
    ...(prefix ? { prefix } : {}),
    ...(kind === 'secret' ? { secretRef: { name } } : { configMapRef: { name } }),
  }));
}

/** Tolerates half-typed sources, because the YAML tab parses on every keystroke. */
export function envFromFormValues(sources: Array<EnvFromSource | null> | null | undefined): EnvFromFormEntry[] {
  return (sources ?? []).map((s) => ({
    kind: s?.secretRef !== undefined ? 'secret' : 'configmap',
    name: (s?.secretRef ?? s?.configMapRef)?.name ?? '',
    prefix: s?.prefix ?? '',
  }));
}

// ── Backend request builder ────────────────────────────────────────────────
// Used by CreateCappPage and EditCappPage to build the CappRequest sent to
// the capp-backend REST API.

/** activationScale only applies to a Capp that can scale to zero. */
export function scalesToZero(minReplicas?: number): boolean {
  return !minReplicas;
}

export function buildCappRequest(namespace: string, values: CappFormValues): CappRequest {
  const req: CappRequest = {
    name: values.name,
    namespace,
    ...(values.imageMode === 'tracked'
      ? { imageUpdate: { repository: values.imageRepository, credentialsSecretRef: values.imageCredentialsSecretRef, ...(values.imageTag ? { tag: values.imageTag } : {}), ...(values.imageSemver ? { semver: { range: values.imageSemver, ...(values.imageSemverPrefix ? { prefix: values.imageSemverPrefix } : {}) } } : {}) } }
      : { image: values.image }),
  };

  const hasScaleSpec = values.scaleMetric || values.minReplicas !== undefined || values.maxReplicas !== undefined || values.activationScale !== undefined || values.scaleDelaySeconds !== undefined;
  if (hasScaleSpec) {
    req.scaleSpec = {
      ...(values.scaleMetric ? { metric: values.scaleMetric as ScaleMetric } : {}),
      ...(values.minReplicas !== undefined ? { minReplicas: values.minReplicas } : {}),
      ...(values.maxReplicas !== undefined ? { maxReplicas: values.maxReplicas } : {}),
      ...(values.activationScale !== undefined && scalesToZero(values.minReplicas) ? { activationScale: values.activationScale } : {}),
      ...(values.scaleDelaySeconds !== undefined ? { scaleDelaySeconds: values.scaleDelaySeconds } : {}),
    };
  }

  if (values.state) req.state = values.state;
  if (values.containerName) req.containerName = values.containerName;
  // Omitting it on update keeps the current port, so an empty field never resets it.
  if (values.containerPort !== undefined) req.containerPort = values.containerPort;
  // Always sent: an omitted protocol is kept, so turning h2c off needs http1.
  req.containerProtocol = values.containerProtocol;
  // Omitted when empty: the backend replaces the list on update, so this clears it.
  const pullSecrets = values.imagePullSecrets.filter(Boolean);
  if (pullSecrets.length > 0) req.imagePullSecrets = pullSecrets;
  // Omitting it on update turns it off, so false needs no field.
  if (values.reloadOnBoundResourceChange) req.reloadOnBoundResourceChange = true;

  if (values.sizingMode === 'custom') {
    const customResources = buildCustomResources(values.cpuRequest, values.cpuLimit, values.memoryRequest, values.memoryLimit);
    if (customResources) req.customResources = customResources;
  } else if (values.size) {
    req.size = values.size as CappSize;
  }

  if (values.envVars.length > 0) {
    req.env = values.envVars.map((ev) => {
      if (ev.source === 'secretKeyRef') {
        return { name: ev.name, valueFrom: { secretKeyRef: { name: ev.refName, key: ev.refKey } } };
      }
      if (ev.source === 'configMapKeyRef') {
        return { name: ev.name, valueFrom: { configMapKeyRef: { name: ev.refName, key: ev.refKey } } };
      }
      return { name: ev.name, value: ev.value ?? '' };
    });
  }

  // Always sent: omitting it on update keeps the current sources, so only [] removes the last one.
  req.envFrom = buildEnvFrom(values.envFrom);

  const rolloutStrategy = buildRolloutStrategy(values);
  const hasRoute = values.hostname || values.tlsEnabled !== undefined || values.routeTimeoutSeconds !== undefined || rolloutStrategy;
  if (hasRoute) {
    req.routeSpec = {
      ...(values.hostname ? { hostname: values.hostname } : {}),
      ...(values.tlsEnabled !== undefined ? { tlsEnabled: values.tlsEnabled } : {}),
      ...(values.routeTimeoutSeconds !== undefined ? { routeTimeoutSeconds: Number(values.routeTimeoutSeconds) } : {}),
      ...(rolloutStrategy ? { rolloutStrategy } : {}),
    };
  }

  if (values.logType && values.logHost && values.logTarget && values.logUser && values.logPasswordSecret && values.logPasswordKey) {
    req.logSpec = {
      type: values.logType,
      host: values.logHost,
      target: values.logTarget,
      user: values.logUser,
      passwordSecret: values.logPasswordSecret,
      passwordKey: values.logPasswordKey,
    };
  }

  if (values.nfsVolumes.length > 0) {
    req.nfsVolumes = values.nfsVolumes.map((v) => ({
      name: v.name,
      server: v.server,
      path: v.path,
      capacity: `${v.capacityValue}${v.capacityUnit}`,
      nfsVersion: v.nfsVersion,
    }));
  }

  if (values.secretVolumes.length > 0) {
    req.secretVolumes = values.secretVolumes.map((v) => ({
      name: v.volumeName,
      secretName: v.secretName,
      mountPath: v.mountPath,
    }));
  }

  if (values.configMapVolumes.length > 0) {
    req.configMapVolumes = values.configMapVolumes.map((v) => ({
      name: v.volumeName,
      configMapName: v.configMapName,
      mountPath: v.mountPath,
    }));
  }

  if (values.volumeMounts.length > 0) {
    req.volumeMounts = values.volumeMounts.map((v) => ({
      name: v.volumeName,
      mountPath: v.mountPath,
    }));
  }

  return req;
}

function buildCustomResources(cpuReq: string, cpuLim: string, memReq: string, memLim: string): ResourceSpec | undefined {
  const requests: ResourceQuantities = {};
  const limits: ResourceQuantities = {};
  if (cpuReq) requests.cpu = cpuReq;
  if (memReq) requests.memory = memReq;
  if (cpuLim) limits.cpu = cpuLim;
  if (memLim) limits.memory = memLim;

  const hasRequests = Object.keys(requests).length > 0;
  const hasLimits = Object.keys(limits).length > 0;
  if (!hasRequests && !hasLimits) return undefined;

  return {
    ...(hasRequests ? { requests } : {}),
    ...(hasLimits ? { limits } : {}),
  };
}

// ── Form value converter for CappResponse (flat backend DTO) ──────────────

export function cappToFormValues(capp: CappResponse): CappFormValues {
  const parseCapacity = (storage: string): { value: string; unit: string } => {
    const match = storage.match(/^(\d+)(Mi|Gi|Ti)$/);
    if (match) return { value: match[1], unit: match[2] };
    return { value: storage, unit: 'Gi' };
  };

  const hasPresetSize = Boolean(capp.size);

  return {
    name: capp.name,
    scaleMetric: (capp.scaleSpec?.metric as ScaleMetric) ?? '',
    minReplicas: capp.scaleSpec?.minReplicas,
    maxReplicas: capp.scaleSpec?.maxReplicas,
    activationScale: capp.scaleSpec?.activationScale,
    scaleDelaySeconds: capp.scaleSpec?.scaleDelaySeconds,
    state: capp.state ?? 'enabled',
    image: capp.image ?? '',
    imageMode: capp.imageUpdate ? 'tracked' : 'static',
    imageRepository: capp.imageUpdate?.repository ?? '',
    imageCredentialsSecretRef: capp.imageUpdate?.credentialsSecretRef ?? '',
    imageTag: capp.imageUpdate?.tag ?? '',
    imageSemver: capp.imageUpdate?.semver?.range ?? '',
    imageSemverPrefix: capp.imageUpdate?.semver?.prefix ?? '',
    containerName: capp.containerName ?? capp.name,
    containerPort: capp.containerPort,
    containerProtocol: capp.containerProtocol ?? 'http1',
    imagePullSecrets: capp.imagePullSecrets ?? [],
    reloadOnBoundResourceChange: capp.reloadOnBoundResourceChange ?? false,
    sizingMode: hasPresetSize ? 'preset' : (capp.resources ? 'custom' : 'preset'),
    size: (capp.size ?? '') as CappSize | '',
    cpuRequest: capp.resources?.requests?.cpu ?? '',
    cpuLimit: capp.resources?.limits?.cpu ?? '',
    memoryRequest: capp.resources?.requests?.memory ?? '',
    memoryLimit: capp.resources?.limits?.memory ?? '',
    envVars: (capp.env ?? []).map((e) => {
      if (e.valueFrom?.secretKeyRef) {
        return { name: e.name, source: 'secretKeyRef' as const, value: '', refName: e.valueFrom.secretKeyRef.name, refKey: e.valueFrom.secretKeyRef.key };
      }
      if (e.valueFrom?.configMapKeyRef) {
        return { name: e.name, source: 'configMapKeyRef' as const, value: '', refName: e.valueFrom.configMapKeyRef.name, refKey: e.valueFrom.configMapKeyRef.key };
      }
      return { name: e.name, source: 'literal' as const, value: e.value ?? '', refName: '', refKey: '' };
    }),
    envFrom: envFromFormValues(capp.envFrom),
    hostname: capp.routeSpec?.hostname ?? '',
    tlsEnabled: capp.routeSpec?.tlsEnabled,
    routeTimeoutSeconds: capp.routeSpec?.routeTimeoutSeconds ?? undefined,
    ...rolloutFormValues(capp.routeSpec?.rolloutStrategy),
    logType: capp.logSpec?.type ?? '',
    logHost: capp.logSpec?.host ?? '',
    logTarget: capp.logSpec?.target ?? '',
    logUser: capp.logSpec?.user ?? '',
    logPasswordSecret: capp.logSpec?.passwordSecret ?? '',
    logPasswordKey: capp.logSpec?.passwordKey ?? '',
    nfsVolumes: (capp.nfsVolumes ?? []).map((v) => {
      const { value, unit } = parseCapacity(v.capacity);
      return {
        name: v.name,
        server: v.server,
        path: v.path,
        capacityValue: value,
        capacityUnit: unit as 'Mi' | 'Gi' | 'Ti',
        nfsVersion: toNfsVersion(v.nfsVersion),
      };
    }),
    secretVolumes: (capp.secretVolumes ?? []).map((v) => ({
      volumeName: v.name,
      secretName: v.secretName,
      mountPath: v.mountPath,
    })),
    configMapVolumes: (capp.configMapVolumes ?? []).map((v) => ({
      volumeName: v.name,
      configMapName: v.configMapName,
      mountPath: v.mountPath,
    })),
    // The backend echoes secret/configMap volume mounts back in volumeMounts too;
    // filter those out so only standalone mounts appear (avoids duplicate rows).
    volumeMounts: (() => {
      const ownedNames = new Set([
        ...(capp.secretVolumes ?? []).map((v) => v.name),
        ...(capp.configMapVolumes ?? []).map((v) => v.name),
      ]);
      return (capp.volumeMounts ?? [])
        .filter((v) => !ownedNames.has(v.name))
        .map((v) => ({ volumeName: v.name, mountPath: v.mountPath }));
    })(),
  };
}

// ── Legacy K8s YAML builder (for the YAML preview tab only) ───────────────
// The output of this function is never sent to the backend; it is only used
// to populate the YAML editor tab so users can see the equivalent K8s YAML.

export function buildCappResource(namespace: string, values: CappFormValues): LegacyCapp {
  const containerResources = values.sizingMode === 'custom'
    ? buildCustomResources(values.cpuRequest, values.cpuLimit, values.memoryRequest, values.memoryLimit)
    : undefined;
  const pullSecrets = values.imagePullSecrets.filter(Boolean);

  const spec: LegacyCappSpec = {
    configurationSpec: {
      template: {
        spec: {
          containers: [
            {
              ...(values.containerName ? { name: values.containerName } : {}),
              image: values.image,
              ...(values.containerProtocol === 'h2c'
                ? { ports: [{ name: 'h2c', containerPort: values.containerPort ?? DEFAULT_CONTAINER_PORT }] }
                : values.containerPort !== undefined ? { ports: [{ containerPort: values.containerPort }] } : {}),
              ...(values.envVars.length > 0
                ? { env: values.envVars.map((ev) => {
                  if (ev.source === 'secretKeyRef') {
                    return { name: ev.name, valueFrom: { secretKeyRef: { name: ev.refName, key: ev.refKey } } };
                  }
                  if (ev.source === 'configMapKeyRef') {
                    return { name: ev.name, valueFrom: { configMapKeyRef: { name: ev.refName, key: ev.refKey } } };
                  }
                  return { name: ev.name, value: ev.value ?? '' };
                }) }
                : {}),
              ...(values.envFrom.length > 0 ? { envFrom: buildEnvFrom(values.envFrom) } : {}),
              ...(values.volumeMounts.length > 0
                ? { volumeMounts: values.volumeMounts.map((v) => ({ name: v.volumeName, mountPath: v.mountPath })) }
                : {}),
              ...(containerResources ? { resources: containerResources } : {}),
            },
          ],
          ...(pullSecrets.length > 0 ? { imagePullSecrets: pullSecrets.map((name) => ({ name })) } : {}),
        },
      },
    },
  };

  const hasScaleSpec = values.scaleMetric || values.minReplicas !== undefined || values.maxReplicas !== undefined || values.activationScale !== undefined || values.scaleDelaySeconds !== undefined;
  if (hasScaleSpec) {
    spec.scaleSpec = {
      ...(values.scaleMetric ? { metric: values.scaleMetric as ScaleMetric } : {}),
      ...(values.minReplicas !== undefined ? { minReplicas: values.minReplicas } : {}),
      ...(values.maxReplicas !== undefined ? { maxReplicas: values.maxReplicas } : {}),
      ...(values.activationScale !== undefined && scalesToZero(values.minReplicas) ? { activationScale: values.activationScale } : {}),
      ...(values.scaleDelaySeconds !== undefined ? { scaleDelaySeconds: values.scaleDelaySeconds } : {}),
    };
  }

  if (values.state) spec.state = values.state as CappState;
  if (values.sizingMode === 'preset' && values.size) spec.size = values.size as CappSize;

  const rolloutStrategy = buildRolloutStrategy(values);
  const hasRoute = values.hostname || values.tlsEnabled !== undefined || values.routeTimeoutSeconds !== undefined || rolloutStrategy;
  if (hasRoute) {
    spec.routeSpec = {
      ...(values.hostname ? { hostname: values.hostname } : {}),
      ...(values.tlsEnabled !== undefined ? { tlsEnabled: values.tlsEnabled } : {}),
      ...(values.routeTimeoutSeconds !== undefined ? { routeTimeoutSeconds: Number(values.routeTimeoutSeconds) } : {}),
      ...(rolloutStrategy ? { rolloutStrategy } : {}),
    };
  }

  if (values.logType && values.logHost && values.logTarget && values.logUser && values.logPasswordSecret && values.logPasswordKey) {
    spec.logSpec = {
      type: values.logType,
      host: values.logHost,
      target: values.logTarget,
      user: values.logUser,
      passwordSecret: values.logPasswordSecret,
      passwordKey: values.logPasswordKey,
    };
  }

  const hasVolumes = values.nfsVolumes.length > 0 || values.secretVolumes.length > 0 || values.configMapVolumes.length > 0;
  if (hasVolumes) {
    spec.volumesSpec = {
      ...(values.nfsVolumes.length > 0 ? {
        nfsVolumes: values.nfsVolumes.map((v) => ({
          name: v.name,
          server: v.server,
          path: v.path,
          capacity: { storage: `${v.capacityValue}${v.capacityUnit}` },
          nfsVersion: v.nfsVersion,
        })),
      } : {}),
      ...(values.secretVolumes.length > 0 ? {
        secretVolumes: values.secretVolumes.map((v) => ({
          name: v.volumeName,
          secretName: v.secretName,
          mountPath: v.mountPath,
        })),
      } : {}),
      ...(values.configMapVolumes.length > 0 ? {
        configMapVolumes: values.configMapVolumes.map((v) => ({
          name: v.volumeName,
          configMapName: v.configMapName,
          mountPath: v.mountPath,
        })),
      } : {}),
    };
  }

  return {
    apiVersion: 'rcs.dana.io/v1alpha1',
    kind: 'Capp',
    metadata: {
      name: values.name,
      namespace,
      ...(values.reloadOnBoundResourceChange
        ? { annotations: { [ROLLOUT_ON_BOUND_CHANGE_ANNOTATION]: 'true' } }
        : {}),
    },
    spec,
  };
}

export function cappToYaml(capp: LegacyCapp): string {
  return yaml.dump(capp, { indent: 2 });
}

export function yamlToCappFormValues(yamlStr: string): CappFormValues {
  const capp = yaml.load(yamlStr) as LegacyCapp;
  const container = capp.spec.configurationSpec.template.spec.containers[0] ?? { image: '' };
  return {
    name: capp.metadata.name,
    scaleMetric: (capp.spec.scaleSpec?.metric as ScaleMetric) ?? '',
    minReplicas: capp.spec.scaleSpec?.minReplicas,
    maxReplicas: capp.spec.scaleSpec?.maxReplicas,
    activationScale: capp.spec.scaleSpec?.activationScale,
    scaleDelaySeconds: capp.spec.scaleSpec?.scaleDelaySeconds,
    state: capp.spec.state ?? 'enabled',
    image: container.image,
    imageMode: 'static',
    imageRepository: '',
    imageCredentialsSecretRef: '',
    imageTag: '',
    imageSemver: '',
    imageSemverPrefix: '',
    containerName: container.name ?? '',
    containerPort: container.ports?.[0]?.containerPort,
    containerProtocol: container.ports?.[0]?.name === 'h2c' ? 'h2c' : 'http1',
    imagePullSecrets: (capp.spec.configurationSpec.template.spec.imagePullSecrets ?? []).map((s) => s.name),
    reloadOnBoundResourceChange: capp.metadata.annotations?.[ROLLOUT_ON_BOUND_CHANGE_ANNOTATION] === 'true',
    sizingMode: capp.spec.size ? 'preset' : (container.resources ? 'custom' : 'preset'),
    size: (capp.spec.size ?? '') as CappSize | '',
    cpuRequest: container.resources?.requests?.cpu ?? '',
    cpuLimit: container.resources?.limits?.cpu ?? '',
    memoryRequest: container.resources?.requests?.memory ?? '',
    memoryLimit: container.resources?.limits?.memory ?? '',
    envVars: (container.env ?? []).map((e) => {
      if (e.valueFrom?.secretKeyRef) {
        return { name: e.name, source: 'secretKeyRef' as const, value: '', refName: e.valueFrom.secretKeyRef.name, refKey: e.valueFrom.secretKeyRef.key };
      }
      if (e.valueFrom?.configMapKeyRef) {
        return { name: e.name, source: 'configMapKeyRef' as const, value: '', refName: e.valueFrom.configMapKeyRef.name, refKey: e.valueFrom.configMapKeyRef.key };
      }
      return { name: e.name, source: 'literal' as const, value: e.value ?? '', refName: '', refKey: '' };
    }),
    envFrom: envFromFormValues(container.envFrom),
    hostname: capp.spec.routeSpec?.hostname ?? '',
    tlsEnabled: capp.spec.routeSpec?.tlsEnabled,
    routeTimeoutSeconds: capp.spec.routeSpec?.routeTimeoutSeconds,
    ...rolloutFormValues(capp.spec.routeSpec?.rolloutStrategy),
    logType: capp.spec.logSpec?.type ?? '',
    logHost: capp.spec.logSpec?.host ?? '',
    logTarget: capp.spec.logSpec?.target ?? '',
    logUser: capp.spec.logSpec?.user ?? '',
    logPasswordSecret: capp.spec.logSpec?.passwordSecret ?? '',
    logPasswordKey: capp.spec.logSpec?.passwordKey ?? '',
    nfsVolumes: (capp.spec.volumesSpec?.nfsVolumes ?? []).map((v) => {
      const match = v.capacity.storage.match(/^(\d+)(Mi|Gi|Ti)$/);
      return {
        name: v.name,
        server: v.server,
        path: v.path,
        capacityValue: match ? match[1] : '1',
        capacityUnit: (match ? match[2] : 'Gi') as 'Mi' | 'Gi' | 'Ti',
        nfsVersion: toNfsVersion(v.nfsVersion),
      };
    }),
    secretVolumes: (capp.spec.volumesSpec?.secretVolumes ?? []).map((v) => ({
      volumeName: v.name,
      secretName: v.secretName,
      mountPath: v.mountPath,
    })),
    configMapVolumes: (capp.spec.volumesSpec?.configMapVolumes ?? []).map((v) => ({
      volumeName: v.name,
      configMapName: v.configMapName,
      mountPath: v.mountPath,
    })),
    volumeMounts: (container.volumeMounts ?? []).map((v) => ({
      volumeName: v.name,
      mountPath: v.mountPath,
    })),
  };
}
