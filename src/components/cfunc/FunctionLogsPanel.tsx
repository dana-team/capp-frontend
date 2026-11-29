import React, { useState } from 'react'
import { ArrowsClockwiseIcon, CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { SimpleSelect } from '@/components/ui/select'
import { SectionSheet } from '@/components/layout/DetailParts'
import { BackendApiError } from '@/api/client'
import { useFunctionLogs } from '@/hooks/useCfunc'

const HTTP_FORBIDDEN = 403
const LINE_OPTIONS = ['100', '250', '500', '1000'].map((n) => ({ value: n, label: `${n} lines` }))

/** Recent log lines of the pods that serve the function. Loaded on request, not with the page. */
export const FunctionLogsPanel: React.FC<{ namespace: string; name: string }> = ({ namespace, name }) => {
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState('100')
  const { data, error, isFetching, refetch } = useFunctionLogs(namespace, name, Number(lines), open)
  const forbidden = error instanceof BackendApiError && error.status === HTTP_FORBIDDEN
  const pods = data?.pods ?? []
  const [index, setIndex] = useState(0)
  // A refresh can return fewer pods than before, so the shown slide is kept in range.
  const current = Math.min(index, Math.max(pods.length - 1, 0))
  const go = (to: number) => setIndex(Math.min(Math.max(to, 0), pods.length - 1))

  return (
    <SectionSheet title="Logs" aside={data ? `${pods.length} ${pods.length === 1 ? 'pod' : 'pods'}` : undefined}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-36">
            <SimpleSelect options={LINE_OPTIONS} value={lines} onChange={setLines} />
          </div>
          <Button
            type="button"
            variant="secondary"
            loading={isFetching}
            icon={<ArrowsClockwiseIcon size={14} />}
            onClick={() => (open ? refetch() : setOpen(true))}
          >
            {open ? 'Refresh' : 'Load logs'}
          </Button>
        </div>

        {error && (
          <p className="text-sm text-danger">
            {forbidden ? `Logs are not available to you on this backend: ${error.message}` : error.message}
          </p>
        )}

        {data && pods.length === 0 && (
          <p className="text-sm text-text-muted">
            No recent runs. A pod leaves the Function after approximately two minutes without a request.
          </p>
        )}

        {pods.length > 0 && (
          <div
            role="region"
            aria-roledescription="carousel"
            aria-label="Pod logs"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') go(current - 1)
              if (e.key === 'ArrowRight') go(current + 1)
            }}
            className="flex flex-col gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {pods.length > 1 && (
              <div className="flex items-center justify-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Previous pod"
                  disabled={current === 0}
                  onClick={() => go(current - 1)}
                >
                  <CaretLeftIcon />
                </Button>
                <span className="min-w-10 text-center text-xs tabular-nums text-text-secondary" aria-live="polite">
                  {current + 1}/{pods.length}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Next pod"
                  disabled={current === pods.length - 1}
                  onClick={() => go(current + 1)}
                >
                  <CaretRightIcon />
                </Button>
              </div>
            )}
            <p className="truncate font-mono text-xs text-text-muted" title={pods[current].pod}>
              {pods[current].pod}
            </p>
            <div className="overflow-hidden">
              <div
                className="flex transition-transform duration-300 ease-out motion-reduce:transition-none"
                style={{ transform: `translateX(-${current * 100}%)` }}
              >
                {pods.map((pod, i) => (
                  <pre
                    key={pod.pod}
                    aria-hidden={i !== current}
                    aria-label={`Logs of ${pod.pod}`}
                    className="max-h-96 w-full shrink-0 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border-subtle bg-background/40 p-3 font-mono text-xs leading-relaxed text-text"
                  >
                    {pod.lines.length > 0 ? pod.lines.join('\n') : '(no lines)'}
                  </pre>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </SectionSheet>
  )
}
