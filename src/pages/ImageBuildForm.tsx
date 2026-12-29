import React, { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { createImageBuild, updateImageBuild, type ImageBuild } from '@/api/imagebuilds'
import { WarningBanner } from '@/components/capps/WarningBanner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SimpleSelect } from '@/components/ui/select'
import { Sheet } from '@/components/layout/Sheet'
import { getBackendUrl } from '@/lib/config'
import { useSecrets } from '@/hooks/useSecrets'
import { SecretTemplateForm, templateLabels, type SecretTemplate } from '@/components/secrets/SecretTemplateForm'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const optionalString = z.string().optional()
const intentSchema = z.strictObject({
  source: z.strictObject({ type: z.literal('Git'), git: z.strictObject({ url: z.string(), revision: optionalString, cloneSecret: optionalString }), contextDir: optionalString }),
  buildFile: z.strictObject({ mode: z.enum(['Present', 'Absent']) }),
  output: z.strictObject({ image: z.string(), pushSecret: optionalString }),
  rebuild: z.strictObject({ mode: z.literal('OnPush') }).optional(),
  onPush: z.strictObject({ webhookSecretName: z.string(), webhookSecretKey: z.string() }).optional(),
  gitWebhook: z.strictObject({ secretName: z.string(), secretKey: z.string() }).optional(),
}).refine((spec) => Boolean(spec.rebuild) === Boolean(spec.onPush))

type Intent = z.infer<typeof intentSchema>
const CREATE_SECRET = '__create_secret__'
const emptyIntent: Intent = { source: { type: 'Git', git: { url: '' } }, buildFile: { mode: 'Present' }, output: { image: '' } }

function secretOptions(names: string[], current: string, noneLabel: string) {
  return [
    { value: '', label: noneLabel },
    { value: CREATE_SECRET, label: '+ Create Secret…' },
    ...names.map((name) => ({ value: name, label: name })),
    ...(current && !names.includes(current) ? [{ value: current, label: `${current} (not found)` }] : []),
  ]
}

export function ImageBuildForm({ cluster, namespace, build, onClose }: { cluster: string; namespace: string; build?: ImageBuild; onClose: () => void }) {
  const parsed = build ? intentSchema.safeParse(build.spec) : undefined
  const [spec, setSpec] = useState<Intent>(parsed?.success ? parsed.data : emptyIntent)
  const [name, setName] = useState(build?.name ?? '')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<ImageBuild>()
  const [saving, setSaving] = useState(false)
  const [secretSaving, setSecretSaving] = useState(false)
  const [template, setTemplate] = useState<SecretTemplate | null>(null)
  const queryClient = useQueryClient()
  const backend = getBackendUrl()
  const { data: secrets = [] } = useSecrets(namespace)
  const sourceSecret = spec.source.git.cloneSecret ?? ''
  const registrySecret = spec.output.pushSecret ?? ''
  const webhookSecret = spec.gitWebhook?.secretName ?? ''
  const secretNames = secrets.map((secret) => secret.name)
  const sourceSecretOptions = secretOptions(secretNames, sourceSecret, 'None (public repository)')
  const registrySecretOptions = secretOptions(secretNames, registrySecret, 'None (public registry)')
  const webhookSecretOptions = secretOptions(secretNames, webhookSecret, 'None (disabled)')

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setSaved(undefined)
    setSaving(true)
    try {
      const result = build
        ? await updateImageBuild(cluster, namespace, name, spec)
        : await createImageBuild(cluster, namespace, name, spec)
      setSaved(result)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['imagebuilds', backend, cluster, namespace] }),
        queryClient.invalidateQueries({ queryKey: ['imagebuild', backend, cluster, namespace, name] }),
      ])
      if (!build) onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setSaving(false)
    }
  }

  if (build && !parsed?.success) return <div role="alert" className="space-y-2"><p>This configuration cannot be safely represented or preserved by this form. Editing is unavailable.</p><Button type="button" variant="ghost" onClick={onClose}>Close</Button></div>

  const disabled = saving || (!!saved && !build)
  return <><form onSubmit={(event) => void submit(event)} onChange={() => { if (build) setSaved(undefined) }} className="flex flex-col gap-5">
    <header className="border-b border-border-subtle pb-4">
      <h2 className="font-display text-2xl font-medium text-text">{build ? 'Edit configuration' : 'Create ImageBuild'}</h2>
      <p className="mt-1 text-sm text-text-muted">Saving configuration does not request a build. Secret fields contain names only.</p>
    </header>
    <fieldset disabled={disabled} className="min-w-0">
      <Sheet as="section" className="grid min-w-0 gap-4 p-5 sm:grid-cols-2">
        <Input label="Name" required placeholder="my-image" className="font-mono" value={name} disabled={!!build || saving} onChange={(event) => setName(event.target.value)} />
        <Input label="Git URL" required placeholder="https://github.com/org/repo.git" value={spec.source.git.url} onChange={(event) => setSpec({ ...spec, source: { ...spec.source, git: { ...spec.source.git, url: event.target.value } } })} />
        <Input label="Git revision" hint="Branch, tag, or commit; defaults to the repository default." value={spec.source.git.revision ?? ''} onChange={(event) => setSpec({ ...spec, source: { ...spec.source, git: { ...spec.source.git, revision: event.target.value || undefined } } })} />
        <Input label="Context directory" hint="Directory containing the build context." placeholder="/" value={spec.source.contextDir ?? ''} onChange={(event) => setSpec({ ...spec, source: { ...spec.source, contextDir: event.target.value || undefined } })} />
        <div className="space-y-2"><SimpleSelect label="Source Secret" hint="Optional Secret used to clone a private repository." options={sourceSecretOptions} value={sourceSecret} onChange={(value) => { if (value === CREATE_SECRET) setTemplate('git'); else setSpec({ ...spec, source: { ...spec.source, git: { ...spec.source.git, cloneSecret: value || undefined } } }) }} /></div>
        <fieldset className="min-w-0 space-y-2 sm:col-span-2">
          <legend className="text-sm font-medium text-text-secondary">Choose how to build the image</legend>
          <div className="grid gap-2">
            {([
              { mode: 'Absent', title: 'Build from source code', description: 'Automatically detects how to build and ignores any build file.' },
              { mode: 'Present', title: 'Use a build file', description: 'Follow the Containerfile or Dockerfile in your repository.' },
            ] as const).map(({ mode, title, description }) => (
              <label key={mode} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors ${spec.buildFile.mode === mode ? 'border-primary bg-primary/10 ring-1 ring-primary/30' : 'border-border-subtle bg-background/40 hover:border-border'}`}>
                <input type="radio" name="imagebuild-build-method" value={mode} checked={spec.buildFile.mode === mode} onChange={() => setSpec({ ...spec, buildFile: { mode } })} className="mt-1 accent-primary" />
                <span className="flex flex-col gap-0.5"><span className="text-sm font-medium text-text">{title}</span><span className="text-xs text-text-muted">{description}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <Input label="Output repository" hint="Image repository to push to, without a tag (for example, registry.example.com/team/image)." required placeholder="registry.example.com/team/image" className="font-mono" value={spec.output.image} onChange={(event) => setSpec({ ...spec, output: { ...spec.output, image: event.target.value } })} />
        <div className="space-y-2"><SimpleSelect label="Registry Secret" hint="Optional Secret used to push to a private registry." options={registrySecretOptions} value={registrySecret} onChange={(value) => { if (value === CREATE_SECRET) setTemplate('registry'); else setSpec({ ...spec, output: { ...spec.output, pushSecret: value || undefined } }) }} /></div>
        {!spec.onPush && <>
          <div className="space-y-2"><SimpleSelect label="Git webhook Secret" hint="Optional Secret used to authenticate Git webhook requests." options={webhookSecretOptions} value={webhookSecret} onChange={(value) => { if (value === CREATE_SECRET) setTemplate('webhook'); else setSpec({ ...spec, gitWebhook: value ? { secretName: value, secretKey: spec.gitWebhook?.secretKey || 'token' } : undefined }) }} /></div>
          {spec.gitWebhook && <Input label="Git webhook Secret key" required value={spec.gitWebhook.secretKey} onChange={(event) => setSpec({ ...spec, gitWebhook: { ...spec.gitWebhook!, secretKey: event.target.value } })} />}
        </>}
        {spec.onPush && <p className="text-sm text-text-muted sm:col-span-2">The Git webhook cannot be configured while the operator OnPush trigger is enabled.</p>}
      </Sheet>
    </fieldset>
    {error && <p role="alert" className="rounded border border-danger/40 p-3 text-sm text-danger">Unable to save configuration: {error}</p>}
    {saved && <div role="status" className="space-y-2"><p className="text-sm text-success">{build ? 'Configuration saved.' : 'ImageBuild created.'}</p><WarningBanner warnings={saved.warnings} /></div>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-4">
      <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
      <Button type="submit" variant="primary" loading={saving} disabled={disabled}>{build ? 'Save configuration' : 'Create ImageBuild'}</Button>
    </div>
  </form>
    <Dialog open={template !== null} onOpenChange={(open) => { if (!open && !secretSaving) setTemplate(null) }}><DialogContent><DialogHeader><DialogTitle>Create {template && templateLabels[template]}</DialogTitle><DialogDescription>Create a Secret in namespace {namespace}.</DialogDescription></DialogHeader>
      {template && <SecretTemplateForm key={template} template={template} cluster={cluster} namespace={namespace} onSavingChange={setSecretSaving} onCancel={() => setTemplate(null)} onCreated={(secretName) => {
        setSpec((current) => template === 'git' ? { ...current, source: { ...current.source, git: { ...current.source.git, cloneSecret: secretName } } } : template === 'registry' ? { ...current, output: { ...current.output, pushSecret: secretName } } : { ...current, gitWebhook: { secretName, secretKey: 'token' } })
        setTemplate(null)
      }} />}
    </DialogContent></Dialog>
  </>
}
