import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Controller, useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { InfoIcon } from '@phosphor-icons/react'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { CopyButton } from '@/components/ui/CopyButton'
import { InfoTip } from '@/components/ui/InfoTip'
import { Button } from '@/components/ui/button'
import { SimpleSelect } from '@/components/ui/select'
import { Accordion } from '@/components/ui/accordion'
import { Sheet } from '@/components/layout/Sheet'
import { AsideFacts } from '@/components/layout/FormLayout'
import { SectionAccordion } from '@/components/capps/sections/SectionAccordion'
import { usePools } from '@/hooks/useCfunc'
import { useSecrets } from '@/hooks/useSecrets'
import { useConfigmaps } from '@/hooks/useConfigmaps'
import { HTTP_METHODS, type FunctionRequest, type FunctionResponse } from '@/types/cfunc'
import { cn } from '@/lib/utils'
import { getGitSystemUser } from '@/lib/config'
import {
  AddButton, DNS_LABEL, DNS_LABEL_MESSAGE, FormShell, ItemCard, Switch, optionalInt, optionalIntMessage,
} from './FormParts'
import { FlavorLabel, FlavorLogo, flavorName } from './FlavorLogo'
import { SourceLogo, TriggerIcon } from './BrandMark'

const MAX_TRIGGERS = 10

/** Short, plain explanations shown by the form's info buttons. */
const FIELD_INFO = {
  entrypoint: 'The function that runs on each request. For example, in Python, the entrypoint main.handler means the handler function in the file main.py. The file is looked up inside the source path, not from the repository root.',
  timeoutSeconds: 'How long one request can run before it is stopped.',
  concurrency: 'The maximum number of pods that can run this function in parallel.',
  requestsPerPod: 'How many requests one pod handles at the same time before another pod from the pool is used.',
  idleTimeoutSeconds: 'How long a function pod can sit unused before it is removed.',
  retainPods: 'How many function pods stay ready after traffic to the function stops, so the next request starts faster.',
  specializationTimeoutSeconds: 'How long to wait for a pod to load your code before giving up.',
  buildCommand: 'The command that builds your source code before it runs.',
  onceOnly: 'Each pod serves one request and is then replaced by a fresh one, similar to a Kubernetes Job.',
} as const
const MAX_OBJECT_NAME = 63

const triggerSchema = z.object({
  name: z.string().min(1, 'Name is required').regex(DNS_LABEL, DNS_LABEL_MESSAGE),
  type: z.enum(['http', 'cron']),
  path: z.string(),
  methods: z.array(z.string()),
  schedule: z.string(),
})

const INT_FIELDS = [
  ['timeoutSeconds', 1, 300],
  ['concurrency', 1, undefined],
  ['requestsPerPod', 1, 1000],
  ['idleTimeoutSeconds', 0, undefined],
  ['retainPods', 0, undefined],
  ['specializationTimeoutSeconds', 1, undefined],
] as const

const functionSchema = z
  .object({
    name: z.string().min(1, 'Name is required').max(MAX_OBJECT_NAME, 'At most 63 characters').regex(DNS_LABEL, DNS_LABEL_MESSAGE),
    pool: z.string().min(1, 'Pool is required'),
    sourceUrl: z.string().min(1, 'Repository URL is required').regex(/^https:\/\/\S+$/, 'Must be an https URL'),
    sourceRef: z.string(),
    sourcePath: z.string(),
    /** Empty until the user chooses: the Pool decides then. */
    build: z.enum(['', 'true', 'false']),
    entrypoint: z.string(),
    timeoutSeconds: z.string(),
    secretVolumes: z.array(z.object({ secretName: z.string().min(1, 'Select a Secret') })),
    configMapVolumes: z.array(z.object({ configMapName: z.string().min(1, 'Select a ConfigMap') })),
    triggers: z.array(triggerSchema).max(MAX_TRIGGERS, `At most ${MAX_TRIGGERS} triggers`),
    concurrency: z.string(),
    requestsPerPod: z.string(),
    idleTimeoutSeconds: z.string(),
    onceOnly: z.boolean(),
    retainPods: z.string(),
    specializationTimeoutSeconds: z.string(),
    buildCommand: z.string(),
  })
  .superRefine((v, ctx) => {
    for (const [field, min, max] of INT_FIELDS) {
      const message = optionalIntMessage(v[field], min, max)
      if (message) ctx.addIssue({ code: 'custom', path: [field], message })
    }
    const names = new Set<string>()
    const routes = new Set<string>()
    v.triggers.forEach((t, i) => {
      if (names.has(t.name)) ctx.addIssue({ code: 'custom', path: ['triggers', i, 'name'], message: 'Trigger names must be unique' })
      names.add(t.name)
      if (t.name && `${v.name}-${t.name}`.length > MAX_OBJECT_NAME) {
        ctx.addIssue({
          code: 'custom', path: ['triggers', i, 'name'],
          message: `"${v.name}-${t.name}" is longer than ${MAX_OBJECT_NAME} characters`,
        })
      }
      if (t.type === 'cron' && !t.schedule.trim()) {
        ctx.addIssue({ code: 'custom', path: ['triggers', i, 'schedule'], message: 'Schedule is required' })
      }
      if (t.type !== 'http') return
      const path = t.path.trim()
      if (path && !path.startsWith('/')) {
        ctx.addIssue({ code: 'custom', path: ['triggers', i, 'path'], message: 'Must start with /' })
      }
      for (const method of t.methods.length ? t.methods : ['GET']) {
        const route = `${method} ${path}`
        if (routes.has(route)) {
          ctx.addIssue({
            code: 'custom', path: ['triggers', i, 'path'],
            message: `Another trigger already serves ${method} on this path`,
          })
        }
        routes.add(route)
      }
    })
  })

export type FunctionFormValues = z.infer<typeof functionSchema>

/** Handed from the create page to the edit page when a create saved only part of the function. */
export interface PartialSaveNavState {
  partialSave: string
  values: FunctionFormValues
}

const EMPTY: FunctionFormValues = {
  name: '', pool: '', sourceUrl: '', sourceRef: '', sourcePath: '', build: '', entrypoint: '',
  timeoutSeconds: '', secretVolumes: [], configMapVolumes: [], triggers: [],
  concurrency: '', requestsPerPod: '', idleTimeoutSeconds: '', onceOnly: false, retainPods: '',
  specializationTimeoutSeconds: '', buildCommand: '',
}

const text = (n: number | undefined) => (n === undefined ? '' : String(n))

export function functionToFormValues(fn: FunctionResponse): FunctionFormValues {
  const advanced = fn.advanced
  return {
    name: fn.name,
    pool: fn.pool,
    sourceUrl: fn.source.url,
    sourceRef: fn.source.ref ?? '',
    sourcePath: fn.source.path ?? '',
    build: fn.source.build === undefined ? '' : fn.source.build ? 'true' : 'false',
    entrypoint: fn.source.entrypoint ?? '',
    timeoutSeconds: text(fn.timeoutSeconds),
    secretVolumes: (fn.secretVolumes ?? []).map((v) => ({ secretName: v.secretName })),
    configMapVolumes: (fn.configMapVolumes ?? []).map((v) => ({ configMapName: v.configMapName })),
    triggers: (fn.triggers ?? []).map((t) => ({
      name: t.name,
      type: t.type,
      path: t.path ?? '',
      methods: t.methods ?? [],
      schedule: t.schedule ?? '',
    })),
    concurrency: text(advanced?.concurrency),
    requestsPerPod: text(advanced?.requestsPerPod),
    idleTimeoutSeconds: text(advanced?.idleTimeoutSeconds),
    onceOnly: advanced?.onceOnly ?? false,
    retainPods: text(advanced?.retainPods),
    specializationTimeoutSeconds: text(advanced?.specializationTimeoutSeconds),
    buildCommand: advanced?.buildCommand ?? '',
  }
}

/** The whole object: PUT replaces a function, so a field left out goes back to its default. */
export function formValuesToFunctionRequest(v: FunctionFormValues): FunctionRequest {
  const advanced = {
    concurrency: optionalInt(v.concurrency),
    requestsPerPod: optionalInt(v.requestsPerPod),
    idleTimeoutSeconds: optionalInt(v.idleTimeoutSeconds),
    onceOnly: v.onceOnly || undefined,
    retainPods: optionalInt(v.retainPods),
    specializationTimeoutSeconds: optionalInt(v.specializationTimeoutSeconds),
    buildCommand: v.buildCommand.trim() || undefined,
  }
  const hasAdvanced = Object.values(advanced).some((x) => x !== undefined)
  return {
    name: v.name,
    pool: v.pool,
    source: {
      url: v.sourceUrl.trim(),
      ref: v.sourceRef.trim() || undefined,
      path: v.sourcePath.trim() || undefined,
      entrypoint: v.entrypoint.trim() || undefined,
      build: v.build === '' ? undefined : v.build === 'true',
    },
    timeoutSeconds: optionalInt(v.timeoutSeconds),
    secretVolumes: v.secretVolumes.length ? v.secretVolumes : undefined,
    configMapVolumes: v.configMapVolumes.length ? v.configMapVolumes : undefined,
    triggers: v.triggers.map((t) =>
      t.type === 'http'
        ? {
            name: t.name,
            type: t.type,
            path: t.path.trim() || undefined,
            methods: t.methods.length ? t.methods : undefined,
          }
        : { name: t.name, type: t.type, schedule: t.schedule.trim() },
    ),
    advanced: hasAdvanced ? advanced : undefined,
  }
}

const BUILD_OPTIONS = [
  { value: 'true', label: 'Build', hint: 'Installs dependencies and compiles the code before it runs. Choose this if the code needs packages, for example from requirements.txt or package.json.' },
  { value: 'false', label: 'No build', hint: 'Runs the code exactly as it is in Git. Choose this if the code has no dependencies and nothing to compile.' },
] as const

const BUILD_UNAVAILABLE_HINT = 'Not available: the selected Pool cannot build code. To build, choose another Pool.'

const TRIGGER_TYPES = [
  { value: 'http', label: 'HTTP' },
  { value: 'cron', label: 'Cron' },
]

const withCurrent = (names: string[], current: string, missingNote = ' (not found)') => [
  ...names.map((n) => ({ value: n, label: n })),
  ...(current && !names.includes(current) ? [{ value: current, label: `${current}${missingNote}` }] : []),
]

/** Values of the Pool select's extra entries; a Pool name is a DNS label, so they cannot clash. */
const CREATE_POOL = '__create_pool__'
const POOL_SEPARATOR = '__separator__'

const TriggerCard: React.FC<{
  index: number
  control: Control<FunctionFormValues>
  namespace: string
  functionName: string
  onRemove: () => void
}> = ({ index, control, namespace, functionName, onRemove }) => {
  const type = useWatch({ control, name: `triggers.${index}.type` })
  const path = useWatch({ control, name: `triggers.${index}.path` })
  return (
    <ItemCard title={`Trigger ${index + 1}`} icon={<TriggerIcon type={type} size="sm" />} onRemove={onRemove}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Controller
          control={control}
          name={`triggers.${index}.name`}
          render={({ field, fieldState }) => (
            <Input label="Name" className="font-mono" placeholder="api" error={fieldState.error?.message} {...field} />
          )}
        />
        <Controller
          control={control}
          name={`triggers.${index}.type`}
          render={({ field }) => (
            <SimpleSelect label="Type" options={TRIGGER_TYPES} value={field.value} onChange={field.onChange} />
          )}
        />
      </div>
      {type === 'http' ? (
        <>
          <Controller
            control={control}
            name={`triggers.${index}.path`}
            render={({ field, fieldState }) => (
              <Input
                label="Path"
                className="font-mono"
                placeholder="/items"
                error={fieldState.error?.message}
                hint={`Served at /${namespace}/${functionName || '<function>'}${path.trim()}`}
                {...field}
              />
            )}
          />
          <Controller
            control={control}
            name={`triggers.${index}.methods`}
            render={({ field }) => (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-text-secondary">Methods</span>
                <div className="flex flex-wrap gap-1.5">
                  {HTTP_METHODS.map((method) => {
                    const on = field.value.includes(method)
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          field.onChange(on ? field.value.filter((m) => m !== method) : [...field.value, method])
                        }
                        className={cn(
                          'rounded border px-2 py-1 font-mono text-xs transition-colors',
                          on
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-text-muted hover:border-text/40 hover:text-text',
                        )}
                      >
                        {method}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          />
        </>
      ) : (
        <Controller
          control={control}
          name={`triggers.${index}.schedule`}
          render={({ field, fieldState }) => (
            <Input
              label="Schedule"
              className="font-mono"
              placeholder="*/5 * * * *"
              error={fieldState.error?.message}
              hint="Cron line or @every 5m"
              {...field}
            />
          )}
        />
      )}
    </ItemCard>
  )
}

interface FunctionFormProps {
  initialValues?: FunctionFormValues
  onSubmit: (values: FunctionFormValues) => Promise<void>
  isLoading?: boolean
  error?: string
  notice?: string
  submitLabel: string
  isEdit?: boolean
  onCancel: () => void
  namespace: string
}

export const FunctionForm: React.FC<FunctionFormProps> = ({
  initialValues, onSubmit, isLoading, error, notice, submitLabel, isEdit, onCancel, namespace,
}) => {
  const { register, control, handleSubmit, setValue, formState: { errors } } = useForm<FunctionFormValues>({
    resolver: zodResolver(functionSchema),
    defaultValues: initialValues ?? EMPTY,
  })
  const triggers = useFieldArray({ control, name: 'triggers' })
  const secretVolumes = useFieldArray({ control, name: 'secretVolumes' })
  const configMapVolumes = useFieldArray({ control, name: 'configMapVolumes' })
  const name = useWatch({ control, name: 'name' })
  const navigate = useNavigate()
  const pool = useWatch({ control, name: 'pool' })
  const sourceUrl = useWatch({ control, name: 'sourceUrl' })

  const { data: pools, error: poolsError } = usePools(namespace)
  const { data: secrets = [] } = useSecrets(namespace)
  const { data: configMaps = [] } = useConfigmaps(namespace)
  const selectedPool = pools?.find((p) => p.name === pool)
  const chosenBuild = useWatch({ control, name: 'build' })
  // Unknown while the Pools load or when the Pool is gone: the saved choice then stays as it is.
  const canBuild = selectedPool && Boolean(selectedPool.builder)
  const build = canBuild === false ? 'false' : chosenBuild || (canBuild ? 'true' : '')
  const noPools = pools !== undefined && pools.length === 0
  const gitSystemUser = getGitSystemUser()

  const hasAdvanced = Boolean(
    initialValues &&
      (initialValues.timeoutSeconds || initialValues.concurrency || initialValues.requestsPerPod || initialValues.idleTimeoutSeconds ||
        initialValues.onceOnly || initialValues.retainPods || initialValues.specializationTimeoutSeconds ||
        initialValues.buildCommand),
  )
  const [openSections, setOpenSections] = useState<string[]>([
    'source', 'triggers',
    ...(initialValues?.secretVolumes.length || initialValues?.configMapVolumes.length ? ['volumes'] : []),
    ...(hasAdvanced ? ['advanced'] : []),
  ])
  const openInvalid = () =>
    setOpenSections((open) => [...new Set([...open, 'source', 'triggers', 'volumes', 'advanced'])])

  const loadError = poolsError ? `Failed to load Pools: ${(poolsError as Error).message}` : undefined

  return (
    <form onSubmit={handleSubmit((values) => onSubmit({ ...values, build }), openInvalid)}>
      <FormShell
        aside={
          <AsideFacts
            title="Details"
            facts={[
              ['Namespace', namespace || '-'],
              ['Pool', pool || '-'],
              ['Flavor', selectedPool ? <FlavorLabel flavor={selectedPool.flavor} /> : '-'],
              ['Triggers', String(triggers.fields.length)],
            ]}
            note="Save can take one minute"
          />
        }
        error={error ?? loadError}
        notice={notice}
        actions={
          <>
            <Button type="button" variant="outline" onClick={onCancel} disabled={isLoading}>Cancel</Button>
            <Button type="submit" loading={isLoading}>{isLoading ? 'Cloning and saving…' : submitLabel}</Button>
          </>
        }
      >
        <Sheet as="section" className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-2 sm:p-6">
          <Input
            label="Name"
            required
            disabled={isEdit}
            className="font-mono"
            error={errors.name?.message}
            placeholder="hello"
            {...register('name')}
          />
          <Controller
            control={control}
            name="pool"
            render={({ field }) => (
              <div className="flex flex-col gap-1.5">
                <SimpleSelect
                  label="Pool"
                  required
                  placeholder="Select a Pool…"
                  options={[
                    ...withCurrent((pools ?? []).map((p) => p.name), field.value).map((o) => {
                      // A native option cannot show the logo, so it names the flavor.
                      const flavor = pools?.find((p) => p.name === o.value)?.flavor
                      return flavor ? { ...o, label: `${o.label}\u2002·\u2002${flavorName(flavor)}` } : o
                    }),
                    ...(pools?.length ? [{ value: POOL_SEPARATOR, label: '──────────', disabled: true }] : []),
                    { value: CREATE_POOL, label: '+ Create new Pool…' },
                  ]}
                  leading={selectedPool && <FlavorLogo flavor={selectedPool.flavor} size="sm" bare />}
                  value={field.value}
                  onChange={(v) => {
                    if (v === CREATE_POOL) return navigate('/pools/new')
                    field.onChange(v)
                    // A new function starts from the default of its Pool; a saved one keeps its choice.
                    if (!isEdit) setValue('build', '')
                  }}
                  error={errors.pool?.message}
                />
                {noPools && (
                  <p className="text-xs text-warning">
                    No Pool in this namespace.{' '}
                    <Link to="/pools/new" className="text-primary hover:underline">Create one</Link>
                  </p>
                )}
              </div>
            )}
          />
          <Input
            label="Entrypoint"
            labelAddon={<InfoTip label="Entrypoint">{FIELD_INFO.entrypoint}</InfoTip>}
            className="font-mono"
            placeholder="main"
            {...register('entrypoint')}
          />
        </Sheet>

        <Accordion type="multiple" value={openSections} onValueChange={setOpenSections} className="flex flex-col gap-4">
          <SectionAccordion value="source" title="Source" icon={<SourceLogo url={sourceUrl} size="sm" />}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Alert role="note" className="sm:col-span-2">
                <InfoIcon size={16} />
                <AlertTitle>Important: grant read access to your Git repository</AlertTitle>
                <AlertDescription>
                  {gitSystemUser ? (
                    <>
                      Before you save, give our system user{' '}
                      <span className="break-all font-mono font-semibold">{gitSystemUser}</span>
                      <CopyButton text={gitSystemUser} className="mx-1 inline-flex align-middle" />
                      read permissions on the repository.
                    </>
                  ) : (
                    'Before you save, give our system user read permissions on the repository. Ask your platform administrator for the user name.'
                  )}
                </AlertDescription>
              </Alert>
              <div className="sm:col-span-2">
                <Input
                  label="Repository URL"
                  required
                  className="font-mono"
                  placeholder="https://git.example.com/team/functions"
                  error={errors.sourceUrl?.message}
                  {...register('sourceUrl')}
                />
              </div>
              <Input
                label="Ref"
                className="font-mono"
                placeholder="main"
                hint="Branch, tag or commit"
                {...register('sourceRef')}
              />
              <Input
                label="Path"
                className="font-mono"
                placeholder="functions/hello"
                hint="Folder that holds the code, not a file. Empty means the repository root"
                {...register('sourcePath')}
              />
              <Controller
                control={control}
                name="build"
                render={({ field }) => (
                  <fieldset className="min-w-0 sm:col-span-2">
                    <legend className="mb-1.5 text-sm font-medium text-text-secondary">Build</legend>
                    {!pool && <p className="mb-2 text-xs text-text-muted">Select a Pool first.</p>}
                    <div className="grid gap-2">
                      {BUILD_OPTIONS.map(({ value, label, hint }) => {
                        const unavailable = value === 'true' && canBuild === false
                        const disabled = !pool || unavailable
                        return (
                          <label
                            key={value}
                            className={cn(
                              'flex items-start gap-3 rounded-lg border px-3.5 py-2.5 transition-colors',
                              disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                              build === value ? 'border-primary bg-primary-subtle' : 'border-border',
                              !disabled && build !== value && 'hover:border-text/40',
                            )}
                          >
                            <input
                              type="radio"
                              name={field.name}
                              value={value}
                              checked={build === value}
                              disabled={disabled}
                              onChange={() => field.onChange(value)}
                              className="mt-1 accent-primary"
                            />
                            <span className="flex flex-col gap-0.5">
                              <span className={cn('text-sm font-medium', disabled ? 'text-text-muted' : 'text-text')}>{label}</span>
                              <span className="text-xs text-text-muted">{unavailable ? BUILD_UNAVAILABLE_HINT : hint}</span>
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>
                )}
              />
            </div>
          </SectionAccordion>

          <SectionAccordion value="triggers" title="Triggers">
            <div className="flex flex-col gap-3">
              {triggers.fields.map((field, index) => (
                <TriggerCard
                  key={field.id}
                  index={index}
                  control={control}
                  namespace={namespace}
                  functionName={name}
                  onRemove={() => triggers.remove(index)}
                />
              ))}
              {errors.triggers?.root?.message && <p className="text-xs text-danger">{errors.triggers.root.message}</p>}
              <div className="flex flex-wrap gap-2">
                <AddButton
                  disabled={triggers.fields.length >= MAX_TRIGGERS}
                  onClick={() => triggers.append({ name: '', type: 'http', path: '', methods: ['GET'], schedule: '' })}
                >
                  Add HTTP trigger
                </AddButton>
                <AddButton
                  disabled={triggers.fields.length >= MAX_TRIGGERS}
                  onClick={() => triggers.append({ name: '', type: 'cron', path: '', methods: [], schedule: '' })}
                >
                  Add cron trigger
                </AddButton>
              </div>
            </div>
          </SectionAccordion>

          <SectionAccordion value="volumes" title="Secrets and ConfigMaps">
            <div className="flex flex-col gap-6">
              <p className="text-xs text-text-muted">
                Mounted under /secrets and /configs
              </p>
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">Secrets</span>
                {secretVolumes.fields.map((field, index) => (
                  <ItemCard key={field.id} title={`Secret ${index + 1}`} onRemove={() => secretVolumes.remove(index)}>
                    <Controller
                      control={control}
                      name={`secretVolumes.${index}.secretName`}
                      render={({ field: f, fieldState }) => (
                        <SimpleSelect
                          placeholder="Select a Secret…"
                          options={withCurrent(secrets.map((s) => s.name), f.value)}
                          value={f.value}
                          onChange={f.onChange}
                          error={fieldState.error?.message}
                        />
                      )}
                    />
                  </ItemCard>
                ))}
                <AddButton onClick={() => secretVolumes.append({ secretName: '' })}>Add Secret</AddButton>
              </div>
              <div className="flex flex-col gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">ConfigMaps</span>
                {configMapVolumes.fields.map((field, index) => (
                  <ItemCard key={field.id} title={`ConfigMap ${index + 1}`} onRemove={() => configMapVolumes.remove(index)}>
                    <Controller
                      control={control}
                      name={`configMapVolumes.${index}.configMapName`}
                      render={({ field: f, fieldState }) => (
                        <SimpleSelect
                          placeholder="Select a ConfigMap…"
                          options={withCurrent(configMaps.map((c) => c.name), f.value)}
                          value={f.value}
                          onChange={f.onChange}
                          error={fieldState.error?.message}
                        />
                      )}
                    />
                  </ItemCard>
                ))}
                <AddButton onClick={() => configMapVolumes.append({ configMapName: '' })}>Add ConfigMap</AddButton>
              </div>
            </div>
          </SectionAccordion>

          <SectionAccordion value="advanced" title="Advanced">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Timeout (seconds)" type="number" min={1} max={300} placeholder="60"
                labelAddon={<InfoTip label="Timeout">{FIELD_INFO.timeoutSeconds}</InfoTip>}
                error={errors.timeoutSeconds?.message}
                {...register('timeoutSeconds')}
              />
              <Input
                label="Concurrency" type="number" min={1} placeholder="500"
                labelAddon={<InfoTip label="Concurrency">{FIELD_INFO.concurrency}</InfoTip>}
                error={errors.concurrency?.message}
                {...register('concurrency')}
              />
              <Input
                label="Requests per pod" type="number" min={1} placeholder="1"
                labelAddon={<InfoTip label="Requests per pod">{FIELD_INFO.requestsPerPod}</InfoTip>}
                error={errors.requestsPerPod?.message}
                {...register('requestsPerPod')}
              />
              <Input
                label="Idle timeout (seconds)" type="number" min={0} placeholder="120"
                labelAddon={<InfoTip label="Idle timeout">{FIELD_INFO.idleTimeoutSeconds}</InfoTip>}
                error={errors.idleTimeoutSeconds?.message}
                {...register('idleTimeoutSeconds')}
              />
              <Input
                label="Retain pods" type="number" min={0} placeholder="0"
                labelAddon={<InfoTip label="Retain pods">{FIELD_INFO.retainPods}</InfoTip>}
                error={errors.retainPods?.message}
                {...register('retainPods')}
              />
              <Input
                label="Specialization timeout (seconds)" type="number" min={1} placeholder="120"
                labelAddon={<InfoTip label="Specialization timeout">{FIELD_INFO.specializationTimeoutSeconds}</InfoTip>}
                error={errors.specializationTimeoutSeconds?.message}
                {...register('specializationTimeoutSeconds')}
              />
              <Input
                label="Build command"
                labelAddon={<InfoTip label="Build command">{FIELD_INFO.buildCommand}</InfoTip>}
                className="font-mono"
                placeholder="build"
                {...register('buildCommand')}
              />
              <div className="sm:col-span-2">
                <Controller
                  control={control}
                  name="onceOnly"
                  render={({ field }) => (
                    <Switch
                      id="once-only"
                      checked={field.value}
                      onChange={field.onChange}
                      label="One request per pod"
                      hint="One request, then stops"
                      labelAddon={<InfoTip label="One request per pod">{FIELD_INFO.onceOnly}</InfoTip>}
                    />
                  )}
                />
              </div>
            </div>
          </SectionAccordion>
        </Accordion>
      </FormShell>
    </form>
  )
}
