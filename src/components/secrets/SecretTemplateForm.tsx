import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createSecret } from '@/api/secrets'
import { buildDockerConfigJson, DOCKER_CONFIG_JSON_KEY, DOCKER_CONFIG_JSON_TYPE } from '@/utils/dockerConfig'
import { useQueryClient } from '@tanstack/react-query'
import { getBackendUrl } from '@/lib/config'
import { WarningBanner } from '@/components/capps/WarningBanner'
import type { Warning } from '@/types/capp'

export type SecretTemplate = 'git' | 'registry' | 'webhook'
export const templateLabels: Record<SecretTemplate, string> = { git: 'Git credentials', registry: 'Registry credentials', webhook: 'Git webhook token' }

export function SecretTemplateForm({ template, cluster, namespace, onCreated, onCancel, onSavingChange }: { template: SecretTemplate; cluster: string; namespace: string; onCreated: (name: string) => void; onCancel: () => void; onSavingChange?: (saving: boolean) => void }) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [server, setServer] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [created, setCreated] = useState<{ name: string; warnings: Warning[] }>()
  const queryClient = useQueryClient()
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    setError('')
    if (template !== 'webhook' && !username.trim()) {
      setError('Username must contain a non-whitespace character')
      return
    }
    setSaving(true)
    onSavingChange?.(true)
    try {
      const type = template === 'git' ? 'kubernetes.io/basic-auth' : template === 'registry' ? DOCKER_CONFIG_JSON_TYPE : 'Opaque'
      const data: Record<string, string> = template === 'git' ? { username, password } : template === 'registry' ? { [DOCKER_CONFIG_JSON_KEY]: buildDockerConfigJson({ server: server.trim(), username, password }) } : { token: password }
      const result = await createSecret(namespace, { name, namespace, type, data }, cluster)
      await queryClient.invalidateQueries({ queryKey: ['secrets', getBackendUrl(), cluster] })
      if (!active.current) return
      if (result.warnings?.length) setCreated({ name, warnings: result.warnings })
      else onCreated(name)
    } catch (err) {
      if (active.current) setError(err instanceof Error ? err.message : 'Request failed')
    } finally { if (active.current) { setSaving(false); onSavingChange?.(false) } }
  }
  if (created) return <div className="space-y-4" role="status">
    <p className="text-sm text-text">Secret {created.name} was created, with warnings.</p>
    <WarningBanner warnings={created.warnings} />
    <div className="flex justify-end"><Button type="button" onClick={() => onCreated(created.name)}>Continue</Button></div>
  </div>
  return <form onSubmit={(event) => void submit(event)} className="space-y-4">
    <fieldset disabled={saving} className="space-y-4">
    <Input id={`${template}-secret-name`} label="Secret name" required pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" value={name} onChange={(event) => setName(event.target.value)} />
    {template === 'registry' && <Input id={`${template}-registry-server`} label="Registry server" required pattern="\S+" value={server} onChange={(event) => setServer(event.target.value)} placeholder="ghcr.io" />}
    {template !== 'webhook' && <Input id={`${template}-username`} label="Username" required pattern="[^:]+" value={username} onChange={(event) => setUsername(event.target.value)} />}
    <Input id={`${template}-password`} label={template === 'webhook' ? 'Webhook token' : 'Password or token'} type="password" required autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
    </fieldset>
    {error && <p role="alert" className="text-sm text-danger">Unable to create Secret: {error}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button><Button type="submit" loading={saving} disabled={saving}>Create Secret</Button></div>
  </form>
}
