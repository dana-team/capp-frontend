import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Control, Controller, FieldErrors, UseFormWatch, useWatch } from 'react-hook-form';
import { Plus, Trash } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SectionAccordion } from './SectionAccordion';
import { CappFormValues, EnvFromFormEntry, EnvVarFormEntry, EnvVarSource, SizingMode } from '../CappForm';
import { useSecrets } from '@/hooks/useSecrets';
import { useConfigmaps } from '@/hooks/useConfigmaps';
import { useSizes } from '@/hooks/useCapps';
import type { SecretResponse } from '@/types/secret';
import type { ConfigMapResponse } from '@/types/configmap';
import { BOUND_KIND_LABEL, type BoundResourceKind } from '@/types/bound';
import { DOCKER_CONFIG_JSON_TYPE } from '@/utils/dockerConfig';
import { DEFAULT_CONTAINER_PORT } from '@/types/capp';
import { containerPortWarning, reservedPortError } from '@/utils/containerPort';
import { cn } from '@/lib/utils';
import { ImageBuildRepositoryField } from './ImageBuildRepositoryField';

interface ConfigurationSectionProps {
  control: Control<CappFormValues>;
  errors: FieldErrors<CappFormValues>;
  namespace: string;
  isEdit?: boolean;
  watch: UseFormWatch<CappFormValues>;
  setValue: (name: keyof CappFormValues, value: unknown) => void;
}

function sizeDescription(sizes: ReturnType<typeof useSizes>['data'], size: string): string | undefined {
  if (!sizes || !size) return undefined;
  const s = sizes[size as keyof typeof sizes];
  if (!s) return undefined;
  return `CPU: ${s.requests.cpu} / ${s.limits.cpu} — Memory: ${s.requests.memory} / ${s.limits.memory}`;
}

// Resource sizing — preset or custom
const ResourcesField: React.FC<{ control: Control<CappFormValues>; cpuRequestError?: string }> = ({ control, cpuRequestError }) => {
  const sizingMode = useWatch({ control, name: 'sizingMode' }) as SizingMode;
  const selectedSize = useWatch({ control, name: 'size' }) as string;
  const { data: sizes } = useSizes();

  return (
    <div className="flex flex-col gap-3">
      <label className="text-sm font-medium text-text-secondary">Resources</label>
      <Controller
        name="sizingMode"
        control={control}
        render={({ field }) => (
          <div className="flex gap-1 rounded-lg bg-surface border border-border p-1 w-fit">
            {([
              { value: 'preset', label: 'Preset size' },
              { value: 'custom', label: 'Custom' },
            ] as const).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => field.onChange(opt.value)}
                className={cn(
                  'rounded-md px-4 py-1.5 text-sm font-medium transition-all',
                  field.value === opt.value
                    ? 'bg-card text-text shadow-sm'
                    : 'text-text-muted hover:text-text',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      />

      {sizingMode === 'preset' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            name="size"
            control={control}
            render={({ field }) => (
              <div className="flex flex-col gap-1.5">
                <Select
                  value={field.value === '' || field.value == null ? '__none__' : field.value as string}
                  onValueChange={(v) => field.onChange(v === '__none__' ? '' : v)}
                >
                  <SelectTrigger className="w-full bg-card border-border">
                    <SelectValue placeholder="None (no preset)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None (no preset)</SelectItem>
                    <SelectItem value="small">Small</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="large">Large</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-text-muted">
                  {sizeDescription(sizes, selectedSize) ?? 'Container resource preset (CPU + memory requests/limits)'}
                </p>
              </div>
            )}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            name="cpuRequest"
            control={control}
            render={({ field }) => (
              <Input label="CPU Request" placeholder="e.g. 100m" hint="Minimum CPU allocation" error={cpuRequestError} {...field} />
            )}
          />
          <Controller
            name="cpuLimit"
            control={control}
            render={({ field }) => (
              <Input label="CPU Limit" placeholder="e.g. 500m" hint="Maximum CPU allocation" {...field} />
            )}
          />
          <Controller
            name="memoryRequest"
            control={control}
            render={({ field }) => (
              <Input label="Memory Request" placeholder="e.g. 128Mi" hint="Minimum memory allocation" {...field} />
            )}
          />
          <Controller
            name="memoryLimit"
            control={control}
            render={({ field }) => (
              <Input label="Memory Limit" placeholder="e.g. 512Mi" hint="Maximum memory allocation" {...field} />
            )}
          />
        </div>
      )}
    </div>
  );
};

const NO_PULL_SECRET = '__none__';

const ImagePullSecretField: React.FC<{
  namespace: string;
  secrets: SecretResponse[];
  secretsLoaded: boolean;
  value: string[];
  onChange: (value: string[]) => void;
}> = ({ namespace, secrets, secretsLoaded, value, onChange }) => {
  const options = useMemo(
    () => secrets.filter((s) => s.type === DOCKER_CONFIG_JSON_TYPE).map((s) => s.name),
    [secrets],
  );
  // The dropdown edits the first entry; extra entries (e.g. set via kubectl) are kept
  // unless "None" is chosen, which clears the list.
  const selected = value[0] ?? '';
  const extra = value.slice(1);
  const missing = Boolean(selected) && secretsLoaded && !options.includes(selected);

  // When the namespace changes (create flow), drop references that don't exist there.
  const prevNamespace = useRef(namespace);
  useEffect(() => {
    if (prevNamespace.current === namespace || !secretsLoaded) return;
    prevNamespace.current = namespace;
    const kept = value.filter((name) => options.includes(name));
    if (kept.length !== value.length) onChange(kept);
  }, [namespace, secretsLoaded, value, options, onChange]);

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-text-secondary">Image Pull Secret</label>
      <Select
        value={selected || NO_PULL_SECRET}
        onValueChange={(v) => onChange(v === NO_PULL_SECRET ? [] : [v, ...extra])}
      >
        <SelectTrigger className={`bg-card border-border${missing ? ' border-danger' : ''}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_PULL_SECRET}>None (public image)</SelectItem>
          {options.map((name) => (
            <SelectItem key={name} value={name}>{name}</SelectItem>
          ))}
          {selected && !options.includes(selected) && (
            <SelectItem value={selected}>{selected}{missing ? ' (not found)' : ''}</SelectItem>
          )}
        </SelectContent>
      </Select>
      {missing ? (
        <p className="text-xs text-danger">
          No image pull secret named "{selected}" in {namespace}. Pods will fail to pull the image.
        </p>
      ) : (
        <p className="text-xs text-text-muted">
          Needed only for private registries.{' '}
          {secretsLoaded && options.length === 0 && <>No image pull secrets in {namespace}. </>}
          <Link to="/secrets/new?type=imagePull" target="_blank" className="text-primary hover:underline">
            Create one
          </Link>
        </p>
      )}
      {extra.length > 0 && (
        <p className="text-xs text-text-muted">Also uses: {extra.join(', ')}</p>
      )}
    </div>
  );
};

const emptyEnvVar = (): EnvVarFormEntry => ({
  name: '',
  source: 'literal',
  value: '',
  refName: '',
  refKey: '',
});

const EnvVarRow: React.FC<{
  index: number;
  control: Control<CappFormValues>;
  secrets: SecretResponse[];
  configMaps: ConfigMapResponse[];
  nameError?: string;
  refNameError?: string;
  refKeyError?: string;
  setValue: (name: keyof CappFormValues, value: unknown) => void;
  onRemove: () => void;
}> = ({ index, control, secrets, configMaps, nameError, refNameError, refKeyError, setValue, onRemove }) => {
  const source = useWatch({ control, name: `envVars.${index}.source` as keyof CappFormValues }) as EnvVarSource;
  const refName = useWatch({ control, name: `envVars.${index}.refName` as keyof CappFormValues }) as string;

  const resourceNames = source === 'secretKeyRef'
    ? secrets.map((s) => s.name)
    : configMaps.map((c) => c.name);

  const resourceKeys = source === 'secretKeyRef'
    ? Object.keys(secrets.find((s) => s.name === refName)?.data ?? {})
    : Object.keys(configMaps.find((c) => c.name === refName)?.data ?? {});

  const handleSourceChange = (newSource: string, onChange: (v: string) => void) => {
    onChange(newSource);
    setValue(`envVars.${index}.refName` as keyof CappFormValues, '');
    setValue(`envVars.${index}.refKey` as keyof CappFormValues, '');
  };

  return (
    <div className="rounded-lg border border-border bg-background/40 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted">Env Var {index + 1}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove env var"
          className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-danger/10 hover:text-danger transition-colors"
        >
          <Trash size={12} />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Controller
          name={`envVars.${index}.name` as keyof CappFormValues}
          control={control}
          render={({ field }) => (
            <Input
              label="Name"
              placeholder="MY_ENV_VAR"
              error={nameError}
              value={field.value as string}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          name={`envVars.${index}.source` as keyof CappFormValues}
          control={control}
          render={({ field }) => (
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-text-secondary">Source</label>
              <Select value={field.value as string} onValueChange={(v) => handleSourceChange(v, field.onChange)}>
                <SelectTrigger className="bg-card border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="literal">Literal</SelectItem>
                  <SelectItem value="secretKeyRef">Secret Key</SelectItem>
                  <SelectItem value="configMapKeyRef">ConfigMap Key</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        />
      </div>

      {source === 'literal' && (
        <Controller
          name={`envVars.${index}.value` as keyof CappFormValues}
          control={control}
          render={({ field }) => (
            <Input
              label="Value"
              placeholder="my-value"
              value={field.value as string}
              onChange={field.onChange}
            />
          )}
        />
      )}

      {(source === 'secretKeyRef' || source === 'configMapKeyRef') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            name={`envVars.${index}.refName` as keyof CappFormValues}
            control={control}
            render={({ field }) => (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-text-secondary">
                  {source === 'secretKeyRef' ? 'Secret' : 'ConfigMap'}
                </label>
                <Select value={field.value as string} onValueChange={field.onChange}>
                  <SelectTrigger className={`bg-card border-border${refNameError ? ' border-danger' : ''}`}>
                    <SelectValue placeholder={`Select ${source === 'secretKeyRef' ? 'secret' : 'configmap'}`} />
                  </SelectTrigger>
                  <SelectContent>
                    {resourceNames.map((name) => (
                      <SelectItem key={name} value={name}>{name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {refNameError && <p className="text-xs text-danger">{refNameError}</p>}
              </div>
            )}
          />
          <Controller
            name={`envVars.${index}.refKey` as keyof CappFormValues}
            control={control}
            render={({ field }) => (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-text-secondary">Key</label>
                <Select value={field.value as string} onValueChange={field.onChange} disabled={!refName}>
                  <SelectTrigger className={`bg-card border-border${refKeyError ? ' border-danger' : ''}`}>
                    <SelectValue placeholder="Select key" />
                  </SelectTrigger>
                  <SelectContent>
                    {resourceKeys.map((key) => (
                      <SelectItem key={key} value={key}>{key}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {refKeyError && <p className="text-xs text-danger">{refKeyError}</p>}
              </div>
            )}
          />
        </div>
      )}
    </div>
  );
};

const EnvFromRow: React.FC<{
  index: number;
  control: Control<CappFormValues>;
  /** Undefined until loaded, so a reference is not called missing too early. */
  secrets?: SecretResponse[];
  configMaps?: ConfigMapResponse[];
  namespace: string;
  nameError?: string;
  prefixError?: string;
  onKindChange: (kind: BoundResourceKind) => void;
  onRemove: () => void;
}> = ({ index, control, secrets, configMaps, namespace, nameError, prefixError, onKindChange, onRemove }) => {
  const { kind, name, prefix } = useWatch({ control, name: `envFrom.${index}` });
  const label = BOUND_KIND_LABEL[kind];
  const resources: Array<SecretResponse | ConfigMapResponse> | undefined = kind === 'secret' ? secrets : configMaps;
  const selected = resources?.find((r) => r.name === name);
  const missing = Boolean(name && resources && !selected);
  const keys = Object.keys(selected?.data ?? {});
  const id = `env-from-${index}`;

  return (
    <div className="rounded-lg border border-border bg-background/40 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted">Source {index + 1}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove source ${index + 1}`}
          className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-danger/10 hover:text-danger transition-colors"
        >
          <Trash size={12} />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-kind`} className="text-sm font-medium text-text-secondary">Kind</label>
          <Select value={kind} onValueChange={(v) => onKindChange(v as BoundResourceKind)}>
            <SelectTrigger id={`${id}-kind`} className="w-full bg-card border-border">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="configmap">{BOUND_KIND_LABEL.configmap}</SelectItem>
              <SelectItem value="secret">{BOUND_KIND_LABEL.secret}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Controller
          name={`envFrom.${index}.name`}
          control={control}
          render={({ field }) => (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-name`} className="text-sm font-medium text-text-secondary">{label}</label>
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={`${id}-name`} className={cn('w-full bg-card border-border', (nameError || missing) && 'border-danger')}>
                  <SelectValue placeholder={`Select ${label}`} />
                </SelectTrigger>
                <SelectContent>
                  {resources?.map((r) => (
                    <SelectItem key={r.name} value={r.name}>{r.name}</SelectItem>
                  ))}
                  {name && !selected && (
                    <SelectItem value={name}>{name}{missing ? ' (not found)' : ''}</SelectItem>
                  )}
                </SelectContent>
              </Select>
              {nameError && <p className="text-xs text-danger">{nameError}</p>}
            </div>
          )}
        />
        <Controller
          name={`envFrom.${index}.prefix`}
          control={control}
          render={({ field }) => (
            <Input id={`${id}-prefix`} label="Prefix (optional)" className="font-mono" placeholder="DB_" error={prefixError} {...field} />
          )}
        />
      </div>

      {missing && (
        <p className="text-xs text-danger">No {label} named "{name}" in {namespace}. Pods may not start without it.</p>
      )}
      {selected && (
        <p className="break-all text-xs text-text-muted">
          {keys.length === 0
            ? `This ${label} has no keys.`
            : <>Adds {keys.length} {keys.length === 1 ? 'variable' : 'variables'}: <span className="font-mono">{keys.map((k) => prefix + k).join(', ')}</span></>}
        </p>
      )}
    </div>
  );
};

export const ConfigurationSection: React.FC<ConfigurationSectionProps> = ({
  control,
  errors,
  namespace,
  isEdit = false,
  watch,
  setValue,
}) => {
  const envVars = watch('envVars') as EnvVarFormEntry[];
  const envFrom = watch('envFrom');
  // 8080 passes through 80, so the port warning waits until typing ends.
  const [typingPort, setTypingPort] = useState(false);

  const { data: secrets = [], isSuccess: secretsLoaded } = useSecrets(namespace);
  const { data: configMaps = [], isSuccess: configMapsLoaded } = useConfigmaps(namespace);

  const addEnvVar = () => setValue('envVars', [...envVars, emptyEnvVar()]);
  const removeEnvVar = (i: number) => setValue('envVars', envVars.filter((_, idx) => idx !== i));

  const setEnvFrom = (entries: EnvFromFormEntry[]) => setValue('envFrom', entries);

  return (
    <SectionAccordion value="configuration" title="Configuration">
      <div className="flex flex-col gap-4">
        <Controller name="imageMode" control={control} render={({ field }) => (
          <div className="flex gap-1 rounded-lg bg-surface border border-border p-1 w-fit">
            {(['static', 'tracked'] as const).map((mode) => (
              <button key={mode} type="button" onClick={() => field.onChange(mode)} className={cn('rounded-md px-4 py-1.5 text-sm font-medium', field.value === mode ? 'bg-card text-text shadow-sm' : 'text-text-muted')}>
                {mode === 'static' ? 'Explicit image' : 'Track registry image'}
              </button>
            ))}
          </div>
        )} />
        {watch('imageMode') === 'tracked' ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller name="imageRepository" control={control} render={({ field }) => <Input label="Repository" labelAddon={<ImageBuildRepositoryField repository={field.value} onSelect={field.onChange} />} required placeholder="registry.example.com/org/image" error={errors.imageRepository?.message} {...field} />} />
          <Controller name="imageCredentialsSecretRef" control={control} render={({ field }) => <Input label="Registry credentials Secret" required placeholder="registry-credentials" hint="Secret name in this namespace" {...field} />} />
          <Controller name="imageTag" control={control} render={({ field }) => <Input label="Exact tag" placeholder="stable" hint="Use this or SemVer, not both" {...field} />} />
          <Controller name="imageSemver" control={control} render={({ field }) => <Input label="SemVer range" placeholder=">=1.2.0 <2.0.0" hint="Use this or an exact tag, not both" {...field} />} />
          <Controller name="imageSemverPrefix" control={control} render={({ field }) => <Input label="SemVer tag prefix" placeholder="v" {...field} />} />
        </div> : <Controller name="image" control={control} render={({ field }) => <Input label="Container Image" className="font-mono" required placeholder="registry.example.com/org/image:tag" error={errors.image?.message} {...field} />} />}
        <Controller
          name="imagePullSecrets"
          control={control}
          render={({ field }) => (
            <ImagePullSecretField
              namespace={namespace}
              secrets={secrets}
              secretsLoaded={secretsLoaded}
              value={(field.value as string[]) ?? []}
              onChange={field.onChange}
            />
          )}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            name="containerName"
            control={control}
            render={({ field }) => (
              <Input
                label="Container Name"
                required={watch('imageMode') === 'tracked'}
                className="font-mono"
                placeholder="my-container"
                hint={watch('imageMode') === 'tracked' ? undefined : "Optional. Defaults to the Capp name."}
                error={errors.containerName?.message}
                {...field}
              />
            )}
          />
          <Controller
            name="containerPort"
            control={control}
            render={({ field }) => (
              <Input
                label="Container Port"
                type="number"
                min={1}
                max={65535}
                className="font-mono"
                placeholder={String(DEFAULT_CONTAINER_PORT)}
                error={errors.containerPort?.message ?? reservedPortError(field.value)}
                warning={typingPort ? undefined : containerPortWarning(field.value)}
                // The backend keeps the current port when the field is omitted, so clearing it can't reset it.
                hint={isEdit
                  ? `The port your app listens on. Leave empty to keep the current port; enter ${DEFAULT_CONTAINER_PORT} for the default.`
                  : `Optional. The port your app listens on. Defaults to ${DEFAULT_CONTAINER_PORT}.`}
                value={field.value ?? ''}
                onChange={(e) => { setTypingPort(true); const n = Number(e.target.value); field.onChange(e.target.value === '' || isNaN(n) ? undefined : n); }}
                onBlur={() => { setTypingPort(false); field.onBlur(); }}
                name={field.name}
                ref={field.ref}
              />
            )}
          />
        </div>
        <Controller
          name="containerProtocol"
          control={control}
          render={({ field }) => (
            <label className="flex items-start gap-2 text-sm text-text-secondary">
              <input
                type="checkbox"
                className="mt-0.5 accent-[hsl(var(--primary))]"
                checked={field.value === 'h2c'}
                onChange={(e) => field.onChange(e.target.checked ? 'h2c' : 'http1')}
              />
              <span>
                App serves gRPC / HTTP/2
                <span className="block text-xs text-text-muted">Sends traffic to the container as HTTP/2 without TLS (h2c). Leave off for regular HTTP apps.</span>
              </span>
            </label>
          )}
        />

        <ResourcesField control={control} cpuRequestError={errors.cpuRequest?.message} />

        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-text-secondary">Environment Variables</label>
          {envVars.map((_, index) => (
            <EnvVarRow
              key={index}
              index={index}
              control={control}
              secrets={secrets}
              configMaps={configMaps}
              nameError={(errors.envVars as Array<{ name?: { message?: string }; refName?: { message?: string }; refKey?: { message?: string } }> | undefined)?.[index]?.name?.message}
              refNameError={(errors.envVars as Array<{ name?: { message?: string }; refName?: { message?: string }; refKey?: { message?: string } }> | undefined)?.[index]?.refName?.message}
              refKeyError={(errors.envVars as Array<{ name?: { message?: string }; refName?: { message?: string }; refKey?: { message?: string } }> | undefined)?.[index]?.refKey?.message}
              setValue={setValue}
              onRemove={() => removeEnvVar(index)}
            />
          ))}
          <button
            type="button"
            onClick={addEnvVar}
            className="flex items-center gap-2 text-sm text-text-muted hover:text-text transition-colors w-fit"
          >
            <Plus size={14} />
            Add env var
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-text-secondary">Environment from ConfigMaps and Secrets</span>
          <p className="text-xs text-text-muted">
            Adds every key as an environment variable. If a name repeats, the last source wins, and the variables above win over all sources.
          </p>
          {envFrom.map((_, index) => (
            <EnvFromRow
              key={index}
              index={index}
              control={control}
              secrets={secretsLoaded ? secrets : undefined}
              configMaps={configMapsLoaded ? configMaps : undefined}
              namespace={namespace}
              nameError={errors.envFrom?.[index]?.name?.message}
              prefixError={errors.envFrom?.[index]?.prefix?.message}
              onKindChange={(kind) => setEnvFrom(envFrom.map((e, i) => (i === index ? { ...e, kind, name: '' } : e)))}
              onRemove={() => setEnvFrom(envFrom.filter((_, i) => i !== index))}
            />
          ))}
          <button
            type="button"
            onClick={() => setEnvFrom([...envFrom, { kind: 'configmap', name: '', prefix: '' }])}
            className="flex items-center gap-2 text-sm text-text-muted hover:text-text transition-colors w-fit"
          >
            <Plus size={14} />
            Add ConfigMap or Secret
          </button>
        </div>
      </div>
    </SectionAccordion>
  );
};
