import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { backendClient } from '@/api/client'
import { getBackendUrl } from '@/lib/config'
import { NO_AUTO_REFETCH } from '@/lib/query'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/CopyButton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface CliDownloads {
  version: string
  downloads: { os: string; arch: string; url: string; sha256: string }[]
  mockVersions?: { version: string; downloads: CliDownloads['downloads'] }[]
}

const platformName = (os: string) => ({ darwin: 'macOS', linux: 'Linux', windows: 'Windows' }[os] ?? os)
const architectureName = (os: string, arch: string) => {
  if (arch === 'amd64') return 'Intel / AMD (amd64)'
  if (arch === 'arm64') return os === 'darwin' ? 'Apple silicon (arm64)' : 'ARM (arm64)'
  return arch
}

export function CliDownloadsDialog({ open, onOpenChange, onCloseAutoFocus }: { open: boolean; onOpenChange: (open: boolean) => void; onCloseAutoFocus?: () => void }) {
  const [selectedVersion, setSelectedVersion] = useState('')
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['cli-downloads', getBackendUrl()],
    queryFn: () => backendClient<CliDownloads>('/api/v1/cli/downloads'),
    enabled: open,
    retry: false,
    ...NO_AUTO_REFETCH,
  })
  const selected = data?.mockVersions?.find((release) => release.version === selectedVersion) ?? data

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl" onCloseAutoFocus={(event) => {
        if (onCloseAutoFocus) {
          event.preventDefault()
          onCloseAutoFocus()
        }
      }}>
        <DialogHeader>
          <DialogTitle>Download CLI</DialogTitle>
          <DialogDescription>
            Download cappctl for your operating system and architecture.
            {data && data.downloads.length > 0 && !data.mockVersions?.length && <span className="mt-1 block text-xs">Version: {data.version}</span>}
          </DialogDescription>
        </DialogHeader>
        {isLoading && <p className="text-sm text-text-secondary" role="status">Loading downloads…</p>}
        {isError && <div role="alert" className="space-y-3 text-sm text-text-secondary">
          <p>Unable to load CLI downloads. Please try again.</p>
          <Button variant="secondary" size="sm" onClick={() => void refetch()}>Retry</Button>
        </div>}
        {!isError && data && (data.downloads.length === 0 ? (
          <p className="text-sm text-text-secondary">CLI downloads are not available for this backend.</p>
        ) : (
          <div className="space-y-3">
            {!!data.mockVersions?.length && <div className="space-y-1">
              <label htmlFor="cli-version" className="block text-sm font-medium">Version <span className="font-normal text-text-muted">(mock preview)</span></label>
              <select id="cli-version" value={selected?.version ?? data.version} onChange={(event) => setSelectedVersion(event.target.value)} className="rounded-md border border-border-subtle bg-surface px-3 py-2 text-sm">
                {data.mockVersions.map((release) => <option key={release.version} value={release.version}>{release.version}{release.version === data.version ? ' (current version)' : ''}</option>)}
              </select>
            </div>}
            <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle">
              {[...new Set((selected?.downloads ?? []).map((download) => download.os))].map((os) => (
                <li key={os} className="space-y-2 p-3">
                  <h3 className="text-sm font-semibold">{platformName(os)}</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {selected?.downloads.filter((download) => download.os === os).map((download) => (
                      <div key={download.arch} className="min-w-0 space-y-1">
                        <a href={download.url} className="text-sm font-medium text-primary underline underline-offset-4">
                          {architectureName(os, download.arch)}
                        </a>
                        <details className="text-xs text-text-muted">
                          <summary className="w-fit cursor-pointer">Verify download</summary>
                          <div className="mt-2 flex items-start gap-1">
                            <p className="min-w-0 break-all font-mono">SHA-256: {download.sha256}</p>
                            <CopyButton text={download.sha256} className="shrink-0" />
                          </div>
                        </details>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </DialogContent>
    </Dialog>
  )
}
