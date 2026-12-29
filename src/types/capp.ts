import type { NFSVersion } from '@/utils/nfsVersion';
import type { Drift, DriftMissing } from './drift';
import type { K8sResource } from './kubernetes';

// ── Backend DTO types (capp-backend REST API) ─────────────────────────────────
// These mirror the OpenAPI spec in capp-backend/api/openapi.yaml

export type ScaleMetric = 'concurrency' | 'cpu' | 'memory' | 'rps';
export type CappState = 'enabled' | 'disabled';
export type CappSize = 'small' | 'medium' | 'large';

export interface ResourceQuantities {
  cpu?: string;
  memory?: string;
}

export interface ResourceSpec {
  requests?: ResourceQuantities;
  limits?: ResourceQuantities;
}

export interface EnvVar {
  name: string;
  value?: string;
  valueFrom?: {
    secretKeyRef?: { name: string; key: string };
    configMapKeyRef?: { name: string; key: string };
  };
}

/** Injects every key of a ConfigMap or Secret as an env var. Exactly one ref is set. */
export interface EnvFromSource {
  /** Put in front of every key. */
  prefix?: string;
  configMapRef?: { name: string };
  secretRef?: { name: string };
}

export interface VolumeMount {
  name: string;
  mountPath: string;
}

export interface RouteSpec {
  hostname?: string;
  tlsEnabled?: boolean;
  routeTimeoutSeconds?: number | null;
  /** Omitting it on update keeps the current strategy; removal has its own endpoint. */
  rolloutStrategy?: RolloutStrategy;
}

// ── Staged rollouts ────────────────────────────────────────────────────────

export interface RolloutStage {
  /** The candidate revision's share of traffic. 0 is valid (blue-green). */
  percent: number;
  /** Minimum time to hold the stage, e.g. "5m". Unset on the last stage. */
  duration?: string;
}

export interface RolloutStrategy {
  stages: RolloutStage[];
  autoRollback?: boolean;
  progressDeadline?: string;
}

export type RolloutPhase =
  | 'Stable'
  | 'Progressing'
  | 'Holding'
  | 'Promoting'
  | 'Failed'
  | 'RolledBack'
  | 'Aborted';

export interface RevisionTraffic {
  revisionName: string;
  percent: number;
  tag: string;
}

export interface RolloutStatusResponse {
  stableRevision?: string;
  candidateRevision?: string;
  /** Set when the strategy was removed before the candidate was promoted. */
  pinnedRevision?: string;
  phase?: RolloutPhase;
  stageIndex: number;
  /** The candidate's share while a strategy change holds the rollout. */
  heldPercent?: number;
  stageStartTime?: string;
  candidateSince?: string;
  candidateReadyOnce?: boolean;
  traffic?: RevisionTraffic[];
  message?: string;
}

export type RolloutAction = 'promote' | 'abort' | 'retry';

export interface RolloutActionRequest {
  action: RolloutAction;
  /** Must be the current candidate, which binds the action to one rollout. */
  revision: string;
}

export interface LogSpec {
  type: 'elastic' | 'elastic-datastream';
  /** Hostname of the logs destination, without scheme, port or path. */
  host: string;
  /** Index name when type is 'elastic', data stream name when 'elastic-datastream'. */
  target: string;
  user: string;
  passwordSecret: string;
  passwordKey: string;
}

export interface NFSVolume {
  name: string;
  server: string;
  path: string;
  capacity: string; // e.g. "10Gi"
  nfsVersion?: NFSVersion;
}

export interface SecretVolume {
  name: string;
  secretName: string;
  mountPath: string;
}

export interface ConfigMapVolume {
  name: string;
  configMapName: string;
  mountPath: string;
}

export interface ScaleSpec {
  metric?: ScaleMetric | '';
  minReplicas?: number;
  maxReplicas?: number;
  /** Replicas started when scaling up from zero. Applies only while minReplicas is unset or 0. */
  activationScale?: number;
  scaleDelaySeconds?: number;
}

// ── Request body for create / update ──────────────────────────────────────

export interface CappRequest {
  name: string;
  namespace?: string;
  /** Client labels (studio.rcs.dana.io/ only). Omitted on update: the Capp keeps its labels. */
  labels?: Record<string, string>;
  scaleSpec?: ScaleSpec;
  state?: CappState;
  image?: string;
  imageUpdate?: ImageUpdateSpec;
  containerName?: string;
  /** Port the container listens on (Knative's default is 8080). Omitting it on update keeps the current port. */
  containerPort?: number;
  /** Omitting it on update keeps the current protocol. */
  containerProtocol?: ContainerProtocol;
  size?: CappSize;
  customResources?: ResourceSpec;
  env?: EnvVar[];
  /** Unlike the other lists, omitting it on update keeps the current sources; [] clears them. */
  envFrom?: EnvFromSource[];
  volumeMounts?: VolumeMount[];
  routeSpec?: RouteSpec;
  logSpec?: LogSpec;
  nfsVolumes?: NFSVolume[];
  secretVolumes?: SecretVolume[];
  configMapVolumes?: ConfigMapVolume[];
  /** Names of kubernetes.io/dockerconfigjson Secrets used to pull the image. */
  imagePullSecrets?: string[];
  /** Roll out when a Secret or ConfigMap the Capp uses is updated. Omitting it on update turns it off. */
  reloadOnBoundResourceChange?: boolean;
}

export interface ImageUpdateSpec {
  repository: string;
  credentialsSecretRef: string;
  tag?: string;
  semver?: { range: string; prefix?: string };
}

/** What the container serves on its port. h2c is HTTP/2 without TLS, which gRPC needs. */
export type ContainerProtocol = 'http1' | 'h2c';

/** Knative's default container port, used when containerPort is unset. */
export const DEFAULT_CONTAINER_PORT = 8080;
/** Queue-proxy and profiling ports Knative rejects on the user container; capp-backend answers 400. */
export const RESERVED_CONTAINER_PORTS: readonly number[] = [8008, 8012, 8013, 8022, 9090, 9091];

/** Capp annotation the backend stores reloadOnBoundResourceChange in. */
export const ROLLOUT_ON_BOUND_CHANGE_ANNOTATION = 'rcs.dana.io/rollout-on-bound-resource-change';
/** Informational annotations the backend writes when it rolls a Capp out for a bound resource. */
export const RESTARTED_AT_ANNOTATION = 'capp.dana.io/restarted-at';
/** "<Kind>/<name>" of the Secret or ConfigMap behind the last such rollout. */
export const RESTART_REASON_ANNOTATION = 'capp.dana.io/restart-reason';

// ── Response types ─────────────────────────────────────────────────────────

export interface ConditionResponse {
  type: string;
  status: 'True' | 'False' | 'Unknown';
  lastTransitionTime?: string;
  reason?: string;
  message?: string;
}

export interface StateStatusResponse {
  state?: string;
  lastChange?: string;
}

export interface CappStatusResponse {
  conditions: ConditionResponse[];
  stateStatus: StateStatusResponse;
  /** Absent when the operator reports no rollout. */
  rollout?: RolloutStatusResponse;
  imageUpdate?: {
    selectedTag?: string;
    resolvedDigest?: string;
    lastObservedTime?: string;
    observedSecretResourceVersion?: string;
    conditions?: ConditionResponse[];
  };
}

/** Capp metadata and spec, without status. Shared by CappResponse and CappRevisionResponse. */
export interface BareCappResponse {
  name: string;
  namespace: string;
  createdAt?: string;
  uid?: string;
  resourceVersion?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  scaleSpec: ScaleSpec;
  state?: CappState;
  image?: string;
  imageUpdate?: ImageUpdateSpec;
  containerName?: string;
  /** Absent when never set, which means Knative's default 8080. */
  containerPort?: number;
  containerProtocol?: ContainerProtocol;
  size?: CappSize;
  resources?: ResourceSpec;
  env?: EnvVar[];
  envFrom?: EnvFromSource[];
  volumeMounts?: VolumeMount[];
  routeSpec?: RouteSpec;
  logSpec?: LogSpec;
  nfsVolumes?: NFSVolume[];
  secretVolumes?: SecretVolume[];
  configMapVolumes?: ConfigMapVolume[];
  imagePullSecrets?: string[];
  reloadOnBoundResourceChange?: boolean;
}

export interface CappResponse extends BareCappResponse {
  status: CappStatusResponse;
  /** Side effects that failed while the cluster write itself succeeded. */
  warnings?: Warning[];
  /** Set on reads, unless desired state is disabled. */
  drift?: Drift;
}

/** A non-fatal problem attached to an otherwise successful response. */
export interface Warning {
  code: string;
  message: string;
}

/** DELETE /capps/:name answers 204 with no body, or 200 with warnings. */
export interface DeleteCappResponse {
  warnings?: Warning[];
}

/** Router state used to carry warnings across a redirect. */
export interface WarningNavState {
  warnings?: Warning[];
}

export interface CappListResponse {
  items: CappResponse[];
  total: number;
  /** Recorded Capps that no longer exist; not counted in total. */
  missing?: DriftMissing[];
}

/**
 * A historical snapshot of a Capp, recorded by the operator as a CappRevision on
 * every spec, label or annotation change. `name`, `namespace`, `createdAt`, `uid`
 * and `resourceVersion` identify the revision object; the rest is the Capp as recorded.
 */
export interface CappRevisionResponse extends BareCappResponse {
  revisionNumber: number;
}

/** GET .../capps/:name/revisions — newest first. */
export interface CappRevisionListResponse {
  items: CappRevisionResponse[];
  total: number;
}

// ── Size definitions (GET /api/v1/sizes) ──────────────────────────────────

export interface ResourceSize {
  requests: ResourceQuantities;
  limits: ResourceQuantities;
}

export interface CappSizesResponse {
  small: ResourceSize;
  medium: ResourceSize;
  large: ResourceSize;
}

// ── Annotations ────────────────────────────────────────────────────────────

/** Free-text message shown as a banner on the Capp page. */
export const ANNOTATION_MESSAGE = 'rcs.dana.io/message';

/** Holds `<action>:<revision>` until the operator consumes the rollout action. */
export const ANNOTATION_ROLLOUT = 'rcs.dana.io/rollout';

// ── Migration ──────────────────────────────────────────────────────────────

export interface MigrateRequest {
  targetCluster: string;
  targetNamespace: string;
  deleteSource: boolean;
  targetHostname?: string;
}

export interface MigrateResponse {
  name: string;
  sourceCluster: string;
  sourceNamespace: string;
  targetCluster: string;
  targetNamespace: string;
  sourceDeleted: boolean;
  /** Bound Secrets this request created on the target. */
  copiedSecrets?: string[];
  /** Bound ConfigMaps this request created on the target. */
  copiedConfigMaps?: string[];
  /** Bound Secrets already on the target, managed and with the same content, used as they are. */
  reusedSecrets?: string[];
  /** Bound ConfigMaps already on the target, managed and with the same content, used as they are. */
  reusedConfigMaps?: string[];
  warnings?: Warning[];
}

// ── Cluster ────────────────────────────────────────────────────────────────

export interface ClusterMeta {
  name: string;
  displayName: string;
  healthy: boolean;
  isOpenShift?: boolean;
  allowedNamespaces?: string[];
}

// ── Legacy K8s types (for YAML preview only) ──────────────────────────────
// cappBuilder.ts uses these to render the K8s YAML in the CappForm editor.
// They are never sent to capp-backend over the network.

export interface LegacyCappSpec {
  scaleSpec?: ScaleSpec;
  state?: CappState;
  size?: CappSize;
  configurationSpec: {
    template: {
      spec: {
        containers: Array<{
          name?: string;
          image: string;
          ports?: Array<{ containerPort: number; name?: string }>;
          env?: EnvVar[];
          envFrom?: EnvFromSource[];
          volumeMounts?: VolumeMount[];
          resources?: ResourceSpec;
        }>;
        imagePullSecrets?: Array<{ name: string }>;
      };
    };
  };
  routeSpec?: {
    hostname?: string;
    tlsEnabled?: boolean;
    routeTimeoutSeconds?: number;
    rolloutStrategy?: RolloutStrategy;
  };
  logSpec?: LogSpec;
  volumesSpec?: {
    nfsVolumes?: Array<{
      name: string;
      server: string;
      path: string;
      capacity: { storage: string };
      nfsVersion?: NFSVersion;
    }>;
    secretVolumes?: Array<{ name: string; secretName: string; mountPath: string }>;
    configMapVolumes?: Array<{ name: string; configMapName: string; mountPath: string }>;
  };
}

export type LegacyCapp = K8sResource<LegacyCappSpec, unknown>;

// FlatCondition is an alias kept for anything that imported it
export type FlatCondition = ConditionResponse;

// Legacy Capp type alias — only used by cappBuilder for YAML preview
export type Capp = LegacyCapp;
