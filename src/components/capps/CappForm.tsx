import React, { useState, useEffect } from "react";
import { useForm, Controller, useWatch, Control, Resolver } from "react-hook-form";
import { useLocation } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import yaml from "js-yaml";
import { WarningCircleIcon, FileTextIcon, CodeIcon } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Accordion } from "@/components/ui/accordion";
import { Sheet } from "@/components/layout/Sheet";
import { SectionIndex } from "./SectionIndex";
import { useScrollContainer } from "@/components/layout/ScrollContainer";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScaleSection } from "./sections/ScaleSection";
import { ConfigurationSection } from "./sections/ConfigurationSection";
import { RouteSection } from "./sections/RouteSection";
import { RolloutSection } from "./sections/RolloutSection";
import { LogSection } from "./sections/LogSection";
import { VolumesSection } from "./sections/VolumesSection";
import { buildCappResource, cappToYaml, envFromFormValues, rolloutFormValues, scalesToZero } from "@/utils/cappBuilder";
import { ScaleMetric, CappState, CappSize, ContainerProtocol, EnvFromSource, RolloutStrategy, ROLLOUT_ON_BOUND_CHANGE_ANNOTATION } from "@/types/capp";
import { reservedPortError } from "@/utils/containerPort";
import type { BoundResourceKind } from "@/types/bound";
import { DURATION_RE } from "@/utils/rollout";
import { NFS_VERSIONS, toNfsVersion, type NFSVersion } from "@/utils/nfsVersion";
import { CappYamlEditor } from "./CappYamlEditor";
import { useSizes } from "@/hooks/useCapps";
import { parseResource } from "@/components/layout/NamespaceQuotaBar";

export interface NFSVolumeFormValue {
  name: string;
  server: string;
  path: string;
  capacityValue: string;
  capacityUnit: "Mi" | "Gi" | "Ti";
  nfsVersion: NFSVersion;
}

export type EnvVarSource = 'literal' | 'secretKeyRef' | 'configMapKeyRef';

export interface EnvVarFormEntry {
  name: string;
  source: EnvVarSource;
  value: string;       // used when source === 'literal'
  refName: string;     // secret or configmap name
  refKey: string;      // key within that secret/configmap
}

/** A ConfigMap or Secret whose keys all become env vars. */
export interface EnvFromFormEntry {
  kind: BoundResourceKind;
  name: string;
  prefix: string;
}

export interface SecretVolumeFormValue {
  volumeName: string;
  secretName: string;
  mountPath: string;
}

export interface VolumeMountFormValue {
  volumeName: string;
  mountPath: string;
}

export interface ConfigMapVolumeFormValue {
  volumeName: string;
  configMapName: string;
  mountPath: string;
}

export type LogType = "elastic" | "elastic-datastream";

export type SizingMode = 'preset' | 'custom';

export interface RolloutStageFormValue {
  percent?: number;
  duration: string;
}

export interface CappFormValues {
  name: string;
  scaleMetric: ScaleMetric | "";
  minReplicas?: number;
  maxReplicas?: number;
  activationScale?: number;
  scaleDelaySeconds?: number;
  state: CappState;
  sizingMode: SizingMode;
  size: CappSize | '';
  cpuRequest: string;
  cpuLimit: string;
  memoryRequest: string;
  memoryLimit: string;
  image: string;
  imageMode: 'static' | 'tracked';
  imageRepository: string;
  imageCredentialsSecretRef: string;
  imageTag: string;
  imageSemver: string;
  imageSemverPrefix: string;
  containerName: string;
  /** Unset means Knative's default (8080) on create, and keeps the current port on edit. */
  containerPort?: number;
  containerProtocol: ContainerProtocol;
  imagePullSecrets: string[];
  /** Roll out when a Secret or ConfigMap this Capp uses is updated. */
  reloadOnBoundResourceChange: boolean;
  envVars: EnvVarFormEntry[];
  envFrom: EnvFromFormEntry[];
  hostname: string;
  tlsEnabled?: boolean;
  routeTimeoutSeconds?: number;
  rolloutStages: RolloutStageFormValue[];
  rolloutAutoRollback: boolean;
  rolloutProgressDeadline: string;
  logType: LogType | "";
  logHost: string;
  logTarget: string;
  logUser: string;
  logPasswordSecret: string;
  logPasswordKey: string;
  nfsVolumes: NFSVolumeFormValue[];
  secretVolumes: SecretVolumeFormValue[];
  configMapVolumes: ConfigMapVolumeFormValue[];
  volumeMounts: VolumeMountFormValue[];
}

const k8sNameRegex = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const logHostRegex = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

const schema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .max(63, "Name must be 63 characters or less")
    .regex(
      k8sNameRegex,
      "Name must consist of lowercase alphanumeric characters or hyphens, and start/end with an alphanumeric",
    ),
  scaleMetric: z.enum(['concurrency', 'cpu', 'memory', 'rps', '']).optional(),
  minReplicas: z.number().int().min(0).optional(),
  maxReplicas: z.number().int().min(1).optional(),
  // Checked below, only while the field is shown. The upper limit is cluster config, so it is left to
  // the operator webhook, whose message is shown on save.
  activationScale: z.number().optional(),
  scaleDelaySeconds: z.number().int().min(0).optional(),
  state: z.enum(["enabled", "disabled"]).default("enabled"),
  sizingMode: z.enum(['preset', 'custom']).default('preset'),
  size: z.enum(['small', 'medium', 'large', '']).optional(),
  cpuRequest: z.string().optional().default(''),
  cpuLimit: z.string().optional().default(''),
  memoryRequest: z.string().optional().default(''),
  memoryLimit: z.string().optional().default(''),
  image: z.string().optional(),
  imageMode: z.enum(['static', 'tracked']),
  imageRepository: z.string(),
  imageCredentialsSecretRef: z.string(),
  imageTag: z.string(),
  imageSemver: z.string(),
  imageSemverPrefix: z.string(),
  containerName: z.string().optional(),
  containerPort: z
    .number()
    .int("Port must be a whole number")
    .min(1, "Port must be between 1 and 65535")
    .max(65535, "Port must be between 1 and 65535")
    .refine((p) => !reservedPortError(p), { error: (issue) => reservedPortError(issue.input as number) })
    .optional(),
  containerProtocol: z.enum(['http1', 'h2c']).default('http1'),
  imagePullSecrets: z.array(z.string()).default([]),
  reloadOnBoundResourceChange: z.boolean().default(false),
  envVars: z.array(z.object({
    name: z.string().min(1, 'Name is required'),
    source: z.enum(['literal', 'secretKeyRef', 'configMapKeyRef']),
    value: z.string(),
    refName: z.string(),
    refKey: z.string(),
  }).superRefine((row, ctx) => {
    if (row.source !== 'literal') {
      if (!row.refName) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Select a resource', path: ['refName'] });
      }
      if (!row.refKey) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Select a key', path: ['refKey'] });
      }
    }
  })).default([]),
  envFrom: z.array(z.object({
    kind: z.enum(['configmap', 'secret']),
    name: z.string().min(1, 'Select a resource'),
    // Kubernetes' relaxed env var name rule, which the backend applies too.
    prefix: z.string().regex(/^[ -<>-~]*$/, 'Use printable ASCII characters except "="'),
  })).default([]),
  hostname: z.string().optional(),
  tlsEnabled: z.boolean().optional(),
  routeTimeoutSeconds: z.number().optional(),
  // Percent order is left to the operator webhook, whose message is shown on save.
  rolloutStages: z.array(z.object({
    percent: z.number().optional(),
    duration: z.string(),
  })).default([]).superRefine((stages, ctx) => {
    stages.forEach(({ percent, duration }, i) => {
      if (percent === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Required', path: [i, 'percent'] });
      } else if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: '0 to 100', path: [i, 'percent'] });
      }
      if (i === stages.length - 1) return;
      if (!duration) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Required', path: [i, 'duration'] });
      } else if (!DURATION_RE.test(duration)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use e.g. 5m or 1h30m', path: [i, 'duration'] });
      }
    });
  }),
  rolloutAutoRollback: z.boolean().default(false),
  rolloutProgressDeadline: z.string().regex(new RegExp(`^$|${DURATION_RE.source}`), 'Use e.g. 10m or 1h30m').default(''),
  logType: z.enum(["", "elastic", "elastic-datastream"]).optional(),
  logHost: z.string().optional(),
  logTarget: z.string().optional(),
  logUser: z.string().optional(),
  logPasswordSecret: z.string().optional(),
  logPasswordKey: z.string().optional(),
  nfsVolumes: z
    .array(
      z.object({
        name: z.string().min(1, "Name is required"),
        server: z.string().min(1, "Server is required"),
        path: z.string().min(1, "Path is required").regex(/^\//, "Path must start with /"),
        capacityValue: z.string().regex(/^\d+$/, "Capacity must be a number"),
        capacityUnit: z.enum(["Mi", "Gi", "Ti"]),
        nfsVersion: z.enum(NFS_VERSIONS, `NFS version must be one of ${NFS_VERSIONS.join(", ")}`),
      }),
    )
    .default([]),
  secretVolumes: z.array(z.object({
    volumeName: z.string().min(1, "Name is required"),
    secretName: z.string().min(1, "Secret is required"),
    mountPath: z.string().min(1, "Mount path is required"),
  })).default([]),
  configMapVolumes: z.array(z.object({
    volumeName: z.string().min(1, "Name is required"),
    configMapName: z.string().min(1, "ConfigMap is required"),
    mountPath: z.string().min(1, "Mount path is required"),
  })).default([]),
  volumeMounts: z.array(z.object({
    volumeName: z.string().min(1, "Name is required"),
    mountPath: z.string().min(1, "Mount path is required"),
  })).default([]),
}).superRefine((values, ctx) => {
  const { activationScale } = values;
  if (scalesToZero(values.minReplicas) && activationScale !== undefined) {
    if (!Number.isInteger(activationScale)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Must be a whole number', path: ['activationScale'] });
    } else if (activationScale < 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Must be at least 1', path: ['activationScale'] });
    }
  }
  if (values.imageMode === 'tracked') {
    if (!values.imageRepository.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Image repository is required', path: ['imageRepository'] });
    }
    if (!values.containerName?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Container name is required for tracked image updates', path: ['containerName'] });
    }
  } else if (!values.image?.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Container image is required', path: ['image'] });
  }
  if (values.sizingMode === 'custom') {
    if (!values.cpuRequest && !values.cpuLimit && !values.memoryRequest && !values.memoryLimit) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'At least one resource field is required', path: ['cpuRequest'] });
    }
  }
  if (values.tlsEnabled && !values.hostname) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Hostname required when TLS enabled', path: ['hostname'] });
  }
  if (values.logType) {
    if (!values.logHost) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Host is required', path: ['logHost'] });
    } else if (values.logHost.length > 253 || !logHostRegex.test(values.logHost)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Host must be a lowercase hostname without scheme, port or path', path: ['logHost'] });
    }
    if (!values.logUser) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'User is required', path: ['logUser'] });
    }
    if (!values.logPasswordSecret) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password secret is required', path: ['logPasswordSecret'] });
    }
    if (!values.logPasswordKey) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password secret key is required', path: ['logPasswordKey'] });
    }
    if (!values.logTarget) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Target is required', path: ['logTarget'] });
    }
  }
  // Operator webhook requires every NFS volume to be mounted by a volumeMount.
  const mountedNames = new Set(values.volumeMounts.map((m) => m.volumeName));
  values.nfsVolumes.forEach((v, i) => {
    if (v.name && !mountedNames.has(v.name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `NFS volume "${v.name}" must be mounted (add a Volume Mount)`,
        path: ['nfsVolumes', i, 'name'],
      });
    }
  });
});

const defaultValues: CappFormValues = {
  name: "",
  scaleMetric: "",
  minReplicas: undefined,
  maxReplicas: undefined,
  activationScale: undefined,
  scaleDelaySeconds: undefined,
  state: "enabled",
  sizingMode: 'preset',
  size: '',
  cpuRequest: '',
  cpuLimit: '',
  memoryRequest: '',
  memoryLimit: '',
  image: "",
  imageMode: 'static', imageRepository: '', imageCredentialsSecretRef: '', imageTag: '', imageSemver: '', imageSemverPrefix: '',
  containerName: "",
  containerPort: undefined,
  containerProtocol: 'http1',
  imagePullSecrets: [],
  reloadOnBoundResourceChange: false,
  envVars: [],
  envFrom: [],
  hostname: "",
  tlsEnabled: undefined,
  routeTimeoutSeconds: undefined,
  rolloutStages: [],
  rolloutAutoRollback: false,
  rolloutProgressDeadline: "",
  logType: "",
  logHost: "",
  logTarget: "",
  logUser: "",
  logPasswordSecret: "",
  logPasswordKey: "",
  nfsVolumes: [],
  secretVolumes: [],
  configMapVolumes: [],
  volumeMounts: [],
};

interface CappFormProps {
  initialValues?: Partial<CappFormValues>;
  onSubmit: (values: CappFormValues) => Promise<void>;
  isLoading?: boolean;
  error?: string;
  submitLabel?: string;
  isEdit?: boolean;
  namespace?: string;
  onCancel?: () => void;
  quota?: import('@/api/namespaces').QuotaInfo;
  /** Page header renderer; receives the Form | YAML toggle to place. */
  header?: (toggle: React.ReactNode) => React.ReactNode;
}

export type Tab = "form" | "yaml";

// Form sections shown in the section index, and the fields that belong to each.
const SECTION_FIELDS: Record<string, string[]> = {
  name: ["name", "state", "reloadOnBoundResourceChange"],
  configuration: ["image", "imageMode", "imageRepository", "imageCredentialsSecretRef", "imageTag", "imageSemver", "imageSemverPrefix", "imagePullSecrets", "containerName", "containerPort", "containerProtocol", "sizingMode", "size", "cpuRequest", "cpuLimit", "memoryRequest", "memoryLimit", "envVars", "envFrom"],
  scale: ["scaleMetric", "minReplicas", "maxReplicas", "activationScale", "scaleDelaySeconds"],
  route: ["hostname", "tlsEnabled", "routeTimeoutSeconds"],
  rollout: ["rolloutStages", "rolloutAutoRollback", "rolloutProgressDeadline"],
  log: ["logType", "logHost", "logTarget", "logUser", "logPasswordSecret", "logPasswordKey"],
  volumes: ["nfsVolumes", "secretVolumes", "configMapVolumes", "volumeMounts"],
};
const SECTION_LABELS: Array<[string, string]> = [
  ["name", "General"],
  ["configuration", "Configuration"],
  ["scale", "Scale"],
  ["route", "Route"],
  ["rollout", "Rollout"],
  ["log", "Logging"],
  ["volumes", "Volumes"],
];

// ResourceQuota charges requests × pods. Without a max replica count the impact is unbounded.
function computeImpactPct(request: string | undefined, maxReplicas: number | undefined, quotaLimit: string | undefined): number | null {
  const r = parseResource(request);
  const q = parseResource(quotaLimit);
  if (r === null || q === null || q === 0 || !maxReplicas) return null;
  return Math.round(((r * maxReplicas) / q) * 100);
}

const QuotaBanner: React.FC<{ quota?: import('@/api/namespaces').QuotaInfo; control: Control<CappFormValues> }> = ({ quota, control }) => {
  const sizingMode = useWatch({ control, name: 'sizingMode' }) as SizingMode;
  const selectedSize = useWatch({ control, name: 'size' }) as string;
  const cpuRequest = useWatch({ control, name: 'cpuRequest' }) as string;
  const cpuLimit = useWatch({ control, name: 'cpuLimit' }) as string;
  const memoryRequest = useWatch({ control, name: 'memoryRequest' }) as string;
  const memoryLimit = useWatch({ control, name: 'memoryLimit' }) as string;
  const maxReplicas = useWatch({ control, name: 'maxReplicas' }) as number | undefined;
  const { data: sizes } = useSizes();

  if (!quota || (!quota.cpu && !quota.memory && quota.pods == null)) return null;

  let cpuPct: number | null = null;
  let memPct: number | null = null;

  if (sizingMode === 'preset' && selectedSize && sizes) {
    const s = sizes[selectedSize as keyof typeof sizes];
    if (s) {
      cpuPct = computeImpactPct(s.requests.cpu, maxReplicas, quota.cpu);
      memPct = computeImpactPct(s.requests.memory, maxReplicas, quota.memory);
    }
  } else if (sizingMode === 'custom') {
    // Kubernetes defaults a missing request to its limit.
    cpuPct = computeImpactPct(cpuRequest || cpuLimit, maxReplicas, quota.cpu);
    memPct = computeImpactPct(memoryRequest || memoryLimit, maxReplicas, quota.memory);
  }

  const hasImpact = cpuPct !== null || memPct !== null;

  return (
    <Sheet className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-3 text-sm text-text-muted" title="Based on resource requests × max pods, not actual runtime usage">
      <span className="font-medium text-text-secondary">Allocated:</span>
      {quota.cpu && (
        <span>
          CPU{' '}
          <span className="font-mono text-text">{quota.used?.cpu ?? '0'}</span>
          <span className="text-text-muted"> / </span>
          <span className="font-mono text-text">{quota.cpu}</span>
        </span>
      )}
      {quota.memory && (
        <span>
          Memory{' '}
          <span className="font-mono text-text">{quota.used?.memory ?? '0'}</span>
          <span className="text-text-muted"> / </span>
          <span className="font-mono text-text">{quota.memory}</span>
        </span>
      )}
      {quota.pods != null && (
        <span>
          Pods{' '}
          <span className="font-mono text-text">{quota.used?.pods ?? 0}</span>
          <span className="text-text-muted"> / </span>
          <span className="font-mono text-text">{quota.pods}</span>
        </span>
      )}
      {hasImpact && (
        <>
          <span className="text-border">|</span>
          <span className="font-medium text-text-secondary">This Capp:</span>
          {cpuPct !== null && (
            <span>
              CPU{' '}
              <span className={cn('font-mono font-medium', cpuPct >= 80 ? 'text-danger' : cpuPct >= 50 ? 'text-warning' : 'text-text')}>
                ~{cpuPct}%
              </span>
            </span>
          )}
          {memPct !== null && (
            <span>
              Memory{' '}
              <span className={cn('font-mono font-medium', memPct >= 80 ? 'text-danger' : memPct >= 50 ? 'text-warning' : 'text-text')}>
                ~{memPct}%
              </span>
            </span>
          )}
        </>
      )}
    </Sheet>
  );
};

export const CappForm: React.FC<CappFormProps> = ({
  initialValues,
  onSubmit,
  isLoading,
  error,
  submitLabel = "Create Capp",
  isEdit = false,
  namespace = "default",
  onCancel,
  quota,
  header,
}) => {
  const [activeTab, setActiveTab] = useState<Tab>("form");
  const [yamlContent, setYamlContent] = useState("");
  const [yamlError, setYamlError] = useState("");

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    reset,
    formState: { errors },
  } = useForm<CappFormValues>({
    resolver: zodResolver(schema) as Resolver<CappFormValues>,
    defaultValues: { ...defaultValues, ...initialValues },
  });

  // Sync form -> yaml when switching to yaml tab
  const handleTabChange = (tab: Tab) => {
    if (tab === "yaml") {
      const values = getValues();
      try {
        const capp = buildCappResource(namespace, values);
        setYamlContent(cappToYaml(capp));
        setYamlError("");
      } catch {
        setYamlContent("");
      }
    }
    setActiveTab(tab);
  };

  // Update yaml preview when form changes (if on yaml tab)
  const formValues = watch();
  useEffect(() => {
    if (activeTab === "yaml") {
      try {
        const capp = buildCappResource(namespace, formValues);
        setYamlContent(cappToYaml(capp));
        setYamlError("");
      } catch {
        // ignore
      }
    }
  }, [activeTab, namespace, JSON.stringify(formValues)]);

  const handleYamlChange = (value: string) => {
    setYamlContent(value);
    try {
      const parsed = yaml.load(value) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        // Extract form values from parsed YAML
        const spec = parsed.spec as Record<string, unknown> | undefined;
        if (spec) {
          const podSpec = (
            (spec.configurationSpec as Record<string, unknown>)
              ?.template as Record<string, unknown>
          )?.spec as Record<string, unknown>;
          const containerList =
            (podSpec?.containers as Array<Record<string, unknown>>) ?? [];
          const container = containerList[0] ?? {};

          const route = spec.routeSpec as Record<string, unknown> | undefined;
          const log = spec.logSpec as Record<string, unknown> | undefined;
          const volumes = spec.volumesSpec as
            | Record<string, unknown>
            | undefined;
          const scaleSpec = spec.scaleSpec as Record<string, unknown> | undefined;

          const meta = parsed.metadata as Record<string, unknown> | undefined;

          reset({
            name: (meta?.name as string) ?? "",
            scaleMetric: (scaleSpec?.metric as ScaleMetric) ?? "",
            minReplicas: scaleSpec?.minReplicas as number | undefined,
            maxReplicas: scaleSpec?.maxReplicas as number | undefined,
            activationScale: scaleSpec?.activationScale as number | undefined,
            scaleDelaySeconds: scaleSpec?.scaleDelaySeconds as number | undefined,
            state: (spec.state as CappState) ?? "enabled",
            image: (container.image as string) ?? "",
            containerName: (container.name as string) ?? "",
            containerPort: (container.ports as Array<{ containerPort?: number }> | undefined)?.[0]?.containerPort,
            containerProtocol: (container.ports as Array<{ name?: string }> | undefined)?.[0]?.name === "h2c" ? "h2c" : "http1",
            imagePullSecrets: (
              (podSpec?.imagePullSecrets as Array<{ name: string }>) ?? []
            ).map((s) => s.name),
            reloadOnBoundResourceChange:
              (meta?.annotations as Record<string, string> | undefined)?.[ROLLOUT_ON_BOUND_CHANGE_ANNOTATION] === "true",
            envVars: (
              (container.env as Array<{
                name: string;
                value?: string;
                valueFrom?: { secretKeyRef?: { name: string; key: string }; configMapKeyRef?: { name: string; key: string } };
              }>) ?? []
            ).map((e): EnvVarFormEntry => {
              if (e.valueFrom?.secretKeyRef) {
                return { name: e.name, source: 'secretKeyRef', value: '', refName: e.valueFrom.secretKeyRef.name, refKey: e.valueFrom.secretKeyRef.key };
              }
              if (e.valueFrom?.configMapKeyRef) {
                return { name: e.name, source: 'configMapKeyRef', value: '', refName: e.valueFrom.configMapKeyRef.name, refKey: e.valueFrom.configMapKeyRef.key };
              }
              return { name: e.name, source: 'literal', value: e.value ?? '', refName: '', refKey: '' };
            }),
            envFrom: envFromFormValues(container.envFrom as EnvFromSource[] | null | undefined),
            hostname: (route?.hostname as string) ?? "",
            tlsEnabled: route?.tlsEnabled as boolean | undefined,
            routeTimeoutSeconds: route?.routeTimeoutSeconds as
              | number
              | undefined,
            ...rolloutFormValues(route?.rolloutStrategy as RolloutStrategy | undefined),
            logType:
              log?.type === "elastic" || log?.type === "elastic-datastream"
                ? log.type
                : "",
            logHost: (log?.host as string) ?? "",
            logTarget: (log?.target as string) ?? "",
            logUser: (log?.user as string) ?? "",
            logPasswordSecret: (log?.passwordSecret as string) ?? "",
            logPasswordKey: (log?.passwordKey as string) ?? "",
            nfsVolumes: (
              (volumes?.nfsVolumes as Array<Record<string, unknown>>) ?? []
            ).map((v) => {
              const storage =
                (v.capacity as Record<string, string>)?.storage ?? "1Gi";
              const match = storage.match(/^(\d+)(Mi|Gi|Ti)$/);
              return {
                name: v.name as string,
                server: v.server as string,
                path: v.path as string,
                capacityValue: match ? match[1] : "1",
                capacityUnit: (match ? match[2] : "Gi") as "Mi" | "Gi" | "Ti",
                nfsVersion: toNfsVersion(v.nfsVersion),
              };
            }),
            secretVolumes: (
              (volumes?.secretVolumes as Array<{ name: string; secretName: string; mountPath: string }>) ?? []
            ).map((v): SecretVolumeFormValue => ({
              volumeName: v.name,
              secretName: v.secretName,
              mountPath: v.mountPath,
            })),
            configMapVolumes: (
              (volumes?.configMapVolumes as Array<{ name: string; configMapName: string; mountPath: string }>) ?? []
            ).map((v): ConfigMapVolumeFormValue => ({
              volumeName: v.name,
              configMapName: v.configMapName,
              mountPath: v.mountPath,
            })),
            volumeMounts: (
              (container.volumeMounts as Array<{ name: string; mountPath: string }>) ?? []
            ).map((v): VolumeMountFormValue => ({
              volumeName: v.name,
              mountPath: v.mountPath,
            })),
            sizingMode: spec.size ? 'preset' : (container.resources ? 'custom' : 'preset'),
            size: (spec.size as CappSize | '') ?? '',
            cpuRequest: ((container.resources as Record<string, Record<string, string>> | undefined)?.requests?.cpu) ?? '',
            cpuLimit: ((container.resources as Record<string, Record<string, string>> | undefined)?.limits?.cpu) ?? '',
            memoryRequest: ((container.resources as Record<string, Record<string, string>> | undefined)?.requests?.memory) ?? '',
            memoryLimit: ((container.resources as Record<string, Record<string, string>> | undefined)?.limits?.memory) ?? '',
          });
        }
        setYamlError("");
      }
    } catch (e) {
      setYamlError((e as Error).message);
    }
  };

  const handleFormSubmit = async () => {
    const values = getValues();
    await onSubmit(values);
  };

  const errorKeys = Object.keys(errors);
  const validationMessages = Object.values(errors).flatMap((fieldError) => {
    if (!fieldError || typeof fieldError !== 'object') return [];
    const messages: string[] = [];
    const collectMessages = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      const errorValue = value as Record<string, unknown>;
      if (typeof errorValue.message === 'string') messages.push(errorValue.message);
      Object.values(errorValue).forEach(collectMessages);
    };
    collectMessages(fieldError);
    return messages;
  });
  const indexItems = SECTION_LABELS.map(([id, label]) => ({
    id,
    label,
    hasError: SECTION_FIELDS[id].some((f) => errorKeys.includes(f)),
  }));

  // Presentation only: which sections are expanded, and which one is in view.
  const { hash } = useLocation();
  const [openSections, setOpenSections] = useState<string[]>(
    hash === "#rollout" ? ["configuration", "rollout"] : ["configuration"],
  );
  const [activeSection, setActiveSection] = useState("name");
  const scrollContainer = useScrollContainer();
  // Arriving from "Edit" on the Capp page's strategy section.
  useEffect(() => {
    if (hash !== "#rollout") return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById("section-rollout")?.scrollIntoView({ block: "start" }),
      ),
    );
  }, [hash]);
  useEffect(() => {
    if (activeTab !== "form") return;
    // The section whose top has most recently crossed ~35% of the viewport.
    const update = () => {
      const line = window.innerHeight * 0.35;
      let current = SECTION_LABELS[0][0];
      SECTION_LABELS.forEach(([id]) => {
        const el = document.getElementById(`section-${id}`);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      });
      setActiveSection(current);
    };
    const scroller: HTMLElement | Window = scrollContainer?.current ?? window;
    scroller.addEventListener("scroll", update, { passive: true });
    update();
    return () => scroller.removeEventListener("scroll", update);
  }, [activeTab, scrollContainer]);

  const handleSelectSection = (id: string) => {
    if (id !== "name" && !openSections.includes(id)) {
      setOpenSections((prev) => [...prev, id]);
    }
    setActiveSection(id);
    // Wait for the expanded section to lay out before scrolling to it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
      ),
    );
  };

  const toggle = (
    <div className="flex w-fit gap-1 rounded-lg border border-border bg-background/60 p-1">
      {(["form", "yaml"] as Tab[]).map((tab) => (
        <button
          key={tab}
          type="button"
          onClick={() => handleTabChange(tab)}
          aria-pressed={activeTab === tab}
          className={cn(
            "flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium transition-all",
            activeTab === tab
              ? "bg-card text-text shadow-sm"
              : "text-text-muted hover:text-text",
          )}
        >
          {tab === "form" ? <FileTextIcon size={14} /> : <CodeIcon size={14} />}
          {tab === "form" ? "Form" : "YAML"}
        </button>
      ))}
    </div>
  );

  const actionBar = (submit: React.ReactNode) => (
    <div className="sticky bottom-4 z-10 mt-2 flex flex-col items-center gap-2">
      {error && (
        <Alert variant="destructive" className="max-w-xl bg-card shadow-[0_18px_50px_-18px_hsl(var(--text)/0.35)]">
          <WarningCircleIcon className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {validationMessages.length > 0 && (
        <Alert variant="destructive" className="max-w-xl bg-card shadow-[0_18px_50px_-18px_hsl(var(--text)/0.35)]">
          <WarningCircleIcon className="h-4 w-4" />
          <AlertDescription>
            <ul className="list-disc pl-4">
              {validationMessages.map((message, index) => <li key={`${message}-${index}`}>{message}</li>)}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 shadow-[0_18px_50px_-18px_hsl(var(--text)/0.45)]">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {submit}
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="flex flex-col gap-5">
      {header ? header(toggle) : toggle}

      <QuotaBanner quota={quota} control={control} />

      {activeTab === "form" ? (
        <>
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[200px_minmax(0,1fr)]">
            <div className="sticky top-24 hidden lg:block">
              <SectionIndex items={indexItems} active={activeSection} onSelect={handleSelectSection} />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              {/* Name field */}
              <Sheet as="section" id="section-name" className="scroll-mt-24 grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                <Controller
                  name="name"
                  control={control}
                  render={({ field }) => (
                    <Input
                      label="Name"
                      required
                      placeholder="my-capp"
                      className="font-mono"
                      error={errors.name?.message}
                      hint="Lowercase alphanumeric and hyphens only, max 63 characters"
                      disabled={isEdit}
                      {...field}
                    />
                  )}
                />
                <Controller
                  name="state"
                  control={control}
                  render={({ field }) => (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-sm font-medium text-text-secondary">State</label>
                      <Select value={field.value as string} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 w-full bg-card border-border">
                          <SelectValue placeholder="Select..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="enabled">Enabled</SelectItem>
                          <SelectItem value="disabled">Disabled</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-text-muted">Enable or disable this Capp</p>
                    </div>
                  )}
                />
                <Controller
                  name="reloadOnBoundResourceChange"
                  control={control}
                  render={({ field }) => (
                    <div className="flex items-start gap-3 rounded-lg border border-border-subtle bg-background/40 px-3.5 py-3 sm:col-span-2">
                      <button
                        type="button"
                        role="switch"
                        id="reload-on-bound-change"
                        aria-checked={field.value}
                        aria-describedby="reload-on-bound-change-hint"
                        onClick={() => field.onChange(!field.value)}
                        className={cn(
                          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          field.value ? "bg-primary" : "bg-border",
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                            field.value ? "translate-x-4" : "translate-x-0",
                          )}
                        />
                      </button>
                      <div className="min-w-0">
                        <label htmlFor="reload-on-bound-change" className="cursor-pointer text-sm font-medium text-text-secondary">
                          Roll out on Secret / ConfigMap change
                        </label>
                        <p id="reload-on-bound-change-hint" className="mt-0.5 text-xs text-text-muted">
                          Start a new revision whenever a Secret or ConfigMap this Capp uses in its
                          environment, volumes or image pull secrets is updated.
                        </p>
                      </div>
                    </div>
                  )}
                />
              </Sheet>

              <Accordion
                type="multiple"
                value={openSections}
                onValueChange={setOpenSections}
                className="flex flex-col gap-4"
              >
                <ConfigurationSection
                  control={control}
                  errors={errors}
                  namespace={namespace}
                  isEdit={isEdit}
                  watch={watch}
                  setValue={setValue as (name: keyof CappFormValues, value: unknown) => void}
                />
                <ScaleSection control={control} />
                <RouteSection
                  control={control}
                  watch={watch as (name: keyof CappFormValues) => unknown}
                />
                <RolloutSection
                  control={control}
                  errors={errors}
                  watch={watch as (name: keyof CappFormValues) => unknown}
                  setValue={setValue as (name: keyof CappFormValues, value: unknown) => void}
                  hasExistingStrategy={isEdit && (initialValues?.rolloutStages?.length ?? 0) > 0}
                />
                <LogSection control={control} />
                <VolumesSection
                  control={control}
                  watch={watch as (name: keyof CappFormValues) => unknown}
                  setValue={setValue as (name: keyof CappFormValues, value: unknown) => void}
                  namespace={namespace}
                />
              </Accordion>
            </div>
          </div>
          {actionBar(
            <Button type="submit" variant="primary" loading={isLoading}>
              {submitLabel}
            </Button>,
          )}
        </>
      ) : (
        <>
          <CappYamlEditor
            handleYamlChange={handleYamlChange}
            yamlContent={yamlContent}
            yamlError={yamlError}
          />
          {actionBar(
            <Button
              type="button"
              variant="primary"
              loading={isLoading}
              onClick={handleSubmit(handleFormSubmit)}
            >
              {submitLabel}
            </Button>,
          )}
        </>
      )}
    </form>
  );
};
