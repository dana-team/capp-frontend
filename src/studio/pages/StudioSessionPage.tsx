// /studio/sessions/:id: the editor (spec D7), driven by the session's event
// stream. It takes the whole window: the chat rail on the left (drag its edge
// to resize), and the stage on the right, which shows the live app, the code,
// or both side by side. The layout is remembered (lib/layout).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowClockwiseIcon,
  ArrowSquareOutIcon,
  BrowserIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CloudArrowUpIcon,
  CodeIcon,
  ColumnsIcon,
  GitlabLogoIcon,
  SidebarSimpleIcon,
  SignOutIcon,
  TerminalWindowIcon,
} from "@phosphor-icons/react";
import { Sheet } from "@/components/layout/Sheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NO_AUTO_REFETCH } from "@/lib/query";
import { cn } from "@/lib/utils";
import { api } from "../api/client";
import type { StreamStatus, StudioEvent } from "../api/events";
import { studioKeys } from "../api/queries";
import { appPath, type App, type Publish, type Session } from "../api/types";
import { ChatPane } from "../components/ChatPane";
import { FilesPane, writingNow } from "../components/FilesPane";
import { PreviewPane, usePreviewLink } from "../components/PreviewPane";
import { Splitter } from "../components/Splitter";
import { CHAT_WIDTH, SPLIT, useEditorLayout, useMediaQuery, type StageView } from "../lib/layout";
import { useHeartbeat } from "../hooks/useHeartbeat";
import { usePublishes } from "../hooks/usePublishes";
import { useSessionEvents } from "../hooks/useSessionEvents";
import { explain } from "../lib/messages";

/** A toolbar toggle: pressed reads as a pressed key in both themes. */
const toggleCls = "aria-pressed:bg-text/[0.07] aria-pressed:text-text";

const ROUND_END = new Set(["round.committed", "round.failed", "round.cancelled"]);

function endedText(reason: string, lockedBy?: string): string {
  if (lockedBy) return `${lockedBy} took this app over. This editor is read-only now.`;
  if (reason === "taken_over") return "Someone else took this app over. This editor is read-only now.";
  return "This session has ended. Open the editor from the app page to start a new one.";
}

const streamText: Record<StreamStatus, string> = { open: "Connected", reconnecting: "Reconnecting…", ended: "Disconnected" };

const VIEWS: { id: StageView; label: string; icon: ReactNode; wideOnly?: boolean }[] = [
  { id: "preview", label: "Preview", icon: <BrowserIcon /> },
  { id: "code", label: "Code", icon: <CodeIcon /> },
  { id: "both", label: "Both", icon: <ColumnsIcon />, wideOnly: true },
];

export function StudioSessionPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const base = `/api/v1/sessions/${encodeURIComponent(id)}`;
  const [selected, setSelected] = useState<string>();

  const session = useQuery({
    queryKey: studioKeys.session(id),
    queryFn: () => api<{ session: Session }>(base).then((r) => r.session),
    ...NO_AUTO_REFETCH,
  });
  const [cluster = "", namespace = "", appName = ""] = session.data?.appId.split("/") ?? [];
  const app = useQuery({
    queryKey: studioKeys.app(cluster, namespace, appName),
    enabled: !!appName,
    queryFn: () => api<App>(appPath(cluster, namespace, appName)),
    ...NO_AUTO_REFETCH,
  });

  const onEvent = useCallback(
    (e: StudioEvent) => {
      if (e.type === "file.written" || ROUND_END.has(e.type) || e.type === "workspace.restored") {
        void queryClient.invalidateQueries({ queryKey: studioKeys.files(id) });
        const path = typeof e.data?.path === "string" ? e.data.path : undefined;
        void queryClient.invalidateQueries({ queryKey: studioKeys.file(id, path) });
      }
    },
    [queryClient, id],
  );
  const { view, status } = useSessionEvents(id, onEvent);
  const { publishes, refresh: refreshPublishes } = usePublishes(cluster, namespace, appName, !!appName);
  const live = publishes.some((p) => p.phase === "live");
  const ended = view.ended !== undefined || session.data?.status === "ended";
  const { lockedBy, gone } = useHeartbeat(id, !!session.data && !ended);
  const readOnly = ended || gone === true || lockedBy !== undefined;

  const send = useMutation({ mutationFn: (text: string) => api<{ round: number }>(`${base}/messages`, { method: "POST", json: { text } }) });
  const cancel = useMutation({ mutationFn: () => api(`${base}/cancel`, { method: "POST" }) });
  const publish = useMutation({
    mutationFn: () => api<Publish>(`${appPath(cluster, namespace, appName)}/publish`, { method: "POST" }),
    onSettled: () => void refreshPublishes(),
  });
  const appPage = `/studio/apps/${encodeURIComponent(namespace)}/${encodeURIComponent(appName)}`;
  const end = useMutation({
    mutationFn: () => api(base, { method: "DELETE" }),
    onSuccess: () => navigate(appPage),
  });

  const last = view.rounds[view.rounds.length - 1];
  const running = last?.status === "running";
  // Sent but the stream has not shown the round yet: still busy.
  const waiting = send.isSuccess && send.data !== undefined && (!last || last.n < send.data.round);
  const busy = send.isPending || running || waiting;
  const headerError = publish.error ?? end.error ?? session.error;

  const [layout, setLayout] = useEditorLayout();
  const wide = useMediaQuery("(min-width: 1024px)");
  // Wide enough that code beside the preview still has room after the chat and the file tree.
  const roomy = useMediaQuery("(min-width: 1680px)");
  const chosen = layout.view ?? (roomy ? "both" : "preview");
  // "Both" needs a wide window; on a narrow one it shows the preview.
  const stageView: StageView = chosen === "both" && !wide ? "preview" : chosen;
  const showCode = stageView !== "preview";
  const showPreview = stageView !== "code";
  const [dragging, setDragging] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const link = usePreviewLink(id, !!session.data && !ended);
  const agentWriting = writingNow(view.files).size > 0;

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-8.5rem)] lg:min-h-[34rem]">
      <Sheet className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5 text-sm">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
          <Link to="/studio" className="text-text-secondary transition-colors hover:text-text">
            Studio
          </Link>
          <CaretRightIcon size={13} className="shrink-0 text-text-muted" aria-hidden="true" />
          {appName ? (
            <Link to={appPage} className="truncate font-display text-xl font-medium tracking-tight text-text transition-colors hover:text-primary">
              {appName}
            </Link>
          ) : (
            <span className="text-text-muted">…</span>
          )}
          {namespace && (
            <Badge variant="namespace" className="ml-1.5 shrink-0">
              {namespace}
            </Badge>
          )}
        </nav>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-xs",
            status === "open" ? "text-text-secondary" : status === "reconnecting" ? "text-warning" : "text-text-muted",
          )}
          role="status"
          aria-label={`Editor ${streamText[status].toLowerCase()}`}
          title="Whether this page is receiving the session's updates"
        >
          <span className={cn("size-1.5 rounded-full", status === "open" ? "bg-success" : status === "reconnecting" ? "animate-pulse bg-warning" : "bg-text-muted")} />
          {streamText[status]}
        </span>
        <span className="flex items-center gap-4 max-sm:basis-full">
          {app.data && (
            <a href={app.data.webUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-text-secondary transition-colors hover:text-text">
              <GitlabLogoIcon aria-hidden="true" /> GitLab project
            </a>
          )}
          {app.data && live && (
            <a href={app.data.appUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary">
              Open the app <ArrowSquareOutIcon aria-hidden="true" />
            </a>
          )}
        </span>
        <span className="ml-auto flex items-center gap-2 max-sm:ml-0 max-sm:basis-full">
          {publish.isSuccess && (
            <Link to={appPage} className="mr-1 inline-flex items-center gap-1.5 text-success underline decoration-success/40 underline-offset-4 hover:decoration-success">
              <CheckCircleIcon weight="fill" aria-hidden="true" /> Publishing started
            </Link>
          )}
          <Button size="sm" variant="outline" icon={<CloudArrowUpIcon />} disabled={!appName || busy || publish.isPending} loading={publish.isPending} onClick={() => publish.mutate()}>
            Publish
          </Button>
          <Button size="sm" variant="ghost" icon={<SignOutIcon />} disabled={readOnly || end.isPending} onClick={() => end.mutate()}>
            End session
          </Button>
        </span>
      </Sheet>
      {readOnly && (
        <Alert role="status" className="border-l-warning py-2.5">
          <AlertDescription>{gone && !ended && !lockedBy ? "This session is no longer available. Open the editor from the app page." : endedText(view.ended ?? "", lockedBy)}</AlertDescription>
        </Alert>
      )}
      {view.conflicts.length > 0 && (
        <Alert role="status" className="border-l-warning py-2.5">
          <AlertDescription>
            The draft and <code className="font-mono text-xs">main</code> both changed {view.conflicts.join(", ")}. Ask the agent to resolve the conflicts before you publish.
          </AlertDescription>
        </Alert>
      )}
      {headerError && (
        <Alert variant="destructive" className="py-2.5">
          <AlertDescription>{explain(headerError)}</AlertDescription>
        </Alert>
      )}
      <div className={cn("flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:gap-0", dragging && "cursor-col-resize select-none")}>
        <Sheet
          className="flex h-[30rem] min-h-0 shrink-0 flex-col overflow-hidden lg:h-auto"
          style={wide ? { width: layout.chatWidth } : undefined}
        >
          <ChatPane
            rounds={view.rounds}
            checks={view.checks}
            busy={busy}
            readOnly={readOnly}
            error={send.error ? explain(send.error) : cancel.error ? explain(cancel.error) : undefined}
            onSend={(text) => send.mutateAsync(text)}
            onCancel={() => cancel.mutate()}
          />
        </Sheet>
        {wide && (
          <Splitter
            label="Chat width"
            value={layout.chatWidth}
            min={CHAT_WIDTH.min}
            max={Math.max(CHAT_WIDTH.min, Math.min(CHAT_WIDTH.max, window.innerWidth - 640))}
            step={24}
            initial={CHAT_WIDTH.initial}
            perPixel={() => 1}
            onChange={(chatWidth) => setLayout({ chatWidth })}
            onDrag={setDragging}
          />
        )}
        <Sheet className="flex h-[40rem] min-h-0 min-w-0 flex-1 flex-col overflow-hidden lg:h-auto">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
            <div role="group" aria-label="Show" className="inline-flex rounded border border-border bg-background/60 p-0.5">
              {VIEWS.filter((v) => wide || !v.wideOnly).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={stageView === v.id}
                  onClick={() => setLayout({ view: v.id })}
                  className={cn(
                    "relative inline-flex h-7 items-center gap-1.5 rounded-[3px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5",
                    stageView === v.id ? "bg-card text-text shadow-sm" : "text-text-muted hover:text-text",
                  )}
                >
                  {v.icon}
                  <span className="max-sm:sr-only">{v.label}</span>
                  {v.id === "code" && !showCode && agentWriting && (
                    <span className="absolute right-1 top-1 size-1.5 animate-pulse rounded-full bg-primary">
                      <span className="sr-only">(the agent is writing a file)</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
            {showCode && (
              <Button
                size="sm"
                variant="ghost"
                icon={<SidebarSimpleIcon />}
                aria-pressed={layout.tree}
                onClick={() => setLayout({ tree: !layout.tree })}
                className={toggleCls}
              >
                <span className="max-sm:sr-only">Files</span>
              </Button>
            )}
            {showPreview && (
              <>
                <span className="ml-auto" />
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<TerminalWindowIcon />}
                  aria-pressed={showLogs}
                  aria-label={`Logs (${view.logs.length})`}
                  onClick={() => setShowLogs(!showLogs)}
                  className={toggleCls}
                >
                  <span className="hidden sm:inline">Logs</span>
                  {view.logs.length > 0 && (
                    <span className="rounded-sm bg-text/[0.08] px-1 text-[11px] tabular-nums text-text-secondary">{view.logs.length}</span>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<ArrowClockwiseIcon />}
                  aria-label="New link"
                  title="A new login link for the preview"
                  disabled={!session.data || ended}
                  loading={link.isFetching}
                  onClick={() => void link.refetch()}
                >
                  <span className="hidden sm:inline">New link</span>
                </Button>
              </>
            )}
          </div>
          <div ref={stage} className="flex min-h-0 flex-1">
            {showCode && (
              <div className={cn("flex min-h-0 min-w-0", showPreview ? "shrink-0" : "flex-1")} style={showPreview ? { width: `${layout.split}%` } : undefined}>
                <FilesPane
                  sessionId={id}
                  files={view.files}
                  selected={selected ?? view.selected}
                  onSelect={setSelected}
                  showTree={layout.tree}
                  onShowTree={() => setLayout({ tree: true })}
                />
              </div>
            )}
            {showCode && showPreview && (
              <Splitter
                label="Code width"
                value={layout.split}
                min={SPLIT.min}
                max={SPLIT.max}
                step={5}
                initial={SPLIT.initial}
                perPixel={() => 100 / (stage.current?.clientWidth || 1)}
                onChange={(split) => setLayout({ split })}
                onDrag={setDragging}
                line
              />
            )}
            <PreviewPane
              url={link.data}
              error={link.error}
              loading={link.isFetching}
              logs={view.logs}
              showLogs={showLogs}
              inert={dragging}
              hidden={!showPreview}
            />
          </div>
        </Sheet>
      </div>
    </div>
  );
}
