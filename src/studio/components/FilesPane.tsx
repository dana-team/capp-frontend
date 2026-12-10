import { useQuery } from "@tanstack/react-query";
import { NO_AUTO_REFETCH } from "@/lib/query";
import { api, apiText } from "../api/client";
import { studioKeys } from "../api/queries";
import type { Items } from "../api/types";
import type { SessionView } from "../session/reducer";
import { explain } from "../lib/messages";
import { FileTree } from "./FileTree";

export function filePath(sessionId: string, path: string): string {
  return `/api/v1/sessions/${encodeURIComponent(sessionId)}/files/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Files the agent is writing now. */
export function writingNow(files: SessionView["files"]): Set<string> {
  return new Set(Object.keys(files).filter((p) => files[p]?.streaming !== undefined && !files[p]?.written));
}

interface Props {
  sessionId: string;
  files: SessionView["files"];
  selected?: string;
  onSelect(path: string): void;
  showTree: boolean;
  onShowTree(): void;
}

export function FilesPane({ sessionId, files, selected: chosen, onSelect, showTree, onShowTree }: Props) {
  const tree = useQuery({
    queryKey: studioKeys.files(sessionId),
    queryFn: () => api<Items<string>>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/files`).then((r) => r.items),
    ...NO_AUTO_REFETCH,
  });
  const writing = writingNow(files);
  const paths = [...new Set([...(tree.data ?? []), ...writing])].sort();
  // Nothing chosen yet: the app's manifest, else the first file.
  const selected = chosen ?? (paths.includes("rcs-app.yaml") ? "rcs-app.yaml" : paths[0]);
  const current = selected ? files[selected] : undefined;
  const streaming = selected !== undefined && writing.has(selected);
  const content = useQuery({
    queryKey: studioKeys.file(sessionId, selected ?? ""),
    enabled: !!selected && !streaming,
    queryFn: () => apiText(filePath(sessionId, selected!)),
    ...NO_AUTO_REFETCH,
  });
  const text = streaming ? (current?.streaming ?? "") : (content.data ?? "");
  // A last newline ends the last line; it does not start another.
  const lines = text.replace(/\n$/, "").split("\n");

  const slash = selected ? selected.lastIndexOf("/") : -1;

  return (
    <section className="flex min-h-0 min-w-0 flex-1" aria-label="Files">
      {showTree && (
        <nav aria-label="File tree" className="w-52 shrink-0 overflow-y-auto border-r border-border bg-background/30 py-2">
          {tree.error && <p className="px-3 text-xs text-danger">{explain(tree.error)}</p>}
          <FileTree paths={paths} selected={selected} writing={writing} onSelect={onSelect} />
        </nav>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selected ? (
          <>
            <p className="flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle px-4 font-mono text-xs" title={selected}>
              <span className="min-w-0 truncate">
                {slash >= 0 && <span className="text-text-muted">{selected.slice(0, slash + 1)}</span>}
                <span className="text-text">{selected.slice(slash + 1)}</span>
              </span>
              {streaming && (
                <span className="inline-flex shrink-0 items-center gap-1.5 font-sans text-primary">
                  <span className="size-1.5 animate-pulse rounded-full bg-primary" aria-hidden="true" />
                  writing…
                </span>
              )}
            </p>
            {content.error && !streaming ? (
              <p className="p-4 text-sm text-danger">{explain(content.error)}</p>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">
                <div className="flex min-w-max py-3 font-mono text-xs leading-5">
                  {/* Line numbers: a column of their own, so they are not copied or read as the file's text. */}
                  <div aria-hidden="true" className="sticky left-0 shrink-0 select-none bg-card pl-3 pr-4 text-right tabular-nums text-text-muted/70">
                    {lines.map((_, i) => (
                      <div key={i}>{i + 1}</div>
                    ))}
                  </div>
                  <pre className="pr-6 text-text" aria-label="File content">
                    {text}
                    {streaming && <span className="animate-pulse text-primary" aria-hidden="true">▌</span>}
                  </pre>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="m-auto max-w-xs p-6 text-center text-sm text-text-muted">
            <p>{tree.isPending ? "Loading files…" : "No files yet. Files the agent writes open here as it writes them."}</p>
            {!showTree && (
              <button type="button" onClick={onShowTree} className="mt-2 text-primary underline underline-offset-4">
                Show files
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
