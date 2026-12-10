import { useQuery } from "@tanstack/react-query";
import { CircleNotchIcon } from "@phosphor-icons/react";
import { NO_AUTO_REFETCH } from "@/lib/query";
import { cn } from "@/lib/utils";
import { api } from "../api/client";
import { studioKeys } from "../api/queries";
import { explain } from "../lib/messages";

/**
 * A one-time login link to the session's workspace. A link works once, so it
 * is never fetched again on its own: refetch() is "New link".
 */
export function usePreviewLink(sessionId: string, enabled: boolean) {
  return useQuery({
    queryKey: studioKeys.previewLink(sessionId),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    ...NO_AUTO_REFETCH,
    queryFn: () => api<{ url: string }>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/preview-link`, { method: "POST" }).then((r) => r.url),
  });
}

interface Props {
  url?: string;
  error: unknown;
  /** Waiting for the first link. */
  loading: boolean;
  logs: string[];
  showLogs: boolean;
  /** A divider is being dragged: the iframe must not take the pointer. */
  inert?: boolean;
  hidden?: boolean;
}

/**
 * The draft app running in the workspace, with its logs in a drawer below.
 * Kept mounted while hidden, so switching views does not spend the link.
 */
export function PreviewPane({ url, error, loading, logs, showLogs, inert, hidden }: Props) {
  return (
    <section className={cn("min-h-0 min-w-0 flex-1 flex-col", hidden ? "hidden" : "flex")} aria-label="Live app">
      {error ? <p className="border-b border-border bg-danger/5 px-3 py-2 text-sm text-danger">{explain(error)}</p> : null}
      <div className="relative min-h-0 flex-1 bg-white">
        {!url && !error && (
          <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-neutral-500">
            {loading && <CircleNotchIcon className="size-4 animate-spin" aria-hidden="true" />}
            {loading ? "Starting the preview…" : "No preview."}
          </p>
        )}
        <iframe
          title="Live app"
          src={url}
          className={cn("relative h-full w-full", !url && "invisible", inert && "pointer-events-none")}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
        />
      </div>
      {showLogs && (
        <div className="flex h-[38%] min-h-32 flex-col border-t border-border bg-background/70">
          <p className="flex h-8 shrink-0 items-center gap-2 border-b border-border-subtle px-3 text-xs font-medium text-text-secondary">
            Logs
            <span className="font-normal tabular-nums text-text-muted">
              {logs.length} {logs.length === 1 ? "line" : "lines"}
            </span>
          </p>
          <section aria-label="Logs" className="min-h-0 flex-1 overflow-auto">
            <pre className={cn("p-3 font-mono text-xs leading-5", logs.length ? "text-text" : "text-text-muted")}>
              {logs.length ? logs.join("\n") : "Nothing logged yet."}
            </pre>
          </section>
        </div>
      )}
    </section>
  );
}
