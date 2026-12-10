import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import {
  ChatCircleTextIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  DatabaseIcon,
  FileTextIcon,
  FlaskIcon,
  FolderOpenIcon,
  FunctionIcon,
  PaperPlaneRightIcon,
  PencilSimpleLineIcon,
  StopIcon,
  TrashIcon,
  WarningCircleIcon,
  WrenchIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { RoundView, ToolView } from "../session/reducer";

interface Props {
  rounds: RoundView[];
  checks: Record<string, "running" | "passed" | "failed">;
  /** A round is running or a message is being sent. */
  busy: boolean;
  readOnly: boolean;
  error?: string;
  onSend(text: string): Promise<unknown>;
  onCancel(): void;
}

const statusLabel: Record<RoundView["status"], string> = {
  running: "Working…",
  committed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

const statusIcon: Record<RoundView["status"], ReactNode> = {
  running: <CircleNotchIcon className="animate-spin text-text-muted" aria-hidden="true" />,
  committed: <CheckCircleIcon weight="fill" className="text-success" aria-hidden="true" />,
  failed: <WarningCircleIcon weight="fill" className="text-warning" aria-hidden="true" />,
  cancelled: <XCircleIcon className="text-text-muted" aria-hidden="true" />,
};

const statusStyle: Record<RoundView["status"], string> = {
  running: "border-border bg-background/40",
  committed: "border-success/30 bg-success/5",
  failed: "border-warning/35 bg-warning/5",
  cancelled: "border-border bg-background/40",
};

// The agent's tools (studio's internal/agent), as what they did. An unknown tool shows its name.
const toolText: Record<string, { verb: string; icon: ReactNode }> = {
  read_file: { verb: "Read", icon: <FileTextIcon /> },
  write_file: { verb: "Wrote", icon: <PencilSimpleLineIcon /> },
  delete_file: { verb: "Deleted", icon: <TrashIcon /> },
  list_files: { verb: "Listed the files", icon: <FolderOpenIcon /> },
  run_check: { verb: "Ran a check", icon: <FlaskIcon /> },
  add_entity: { verb: "Added an entity", icon: <DatabaseIcon /> },
  add_function: { verb: "Added a function", icon: <FunctionIcon /> },
};

function Tool({ t }: { t: ToolView }) {
  const known = toolText[t.name];
  return (
    <li className={cn("flex min-w-0 gap-2", t.error ? "text-danger" : "text-text-muted")}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-3.5" aria-hidden="true">
        {known?.icon ?? <WrenchIcon />}
      </span>
      <span className="min-w-0">
        {known ? known.verb : <span className="font-mono">{t.name}</span>}
        {t.path ? <> <span className="ml-0.5 break-all font-mono text-text-secondary">{t.path}</span></> : null}
        {t.error ? `: ${t.error}` : ""}
      </span>
    </li>
  );
}

const checkIcon = {
  running: <CircleNotchIcon className="animate-spin" aria-hidden="true" />,
  passed: <CheckCircleIcon weight="fill" aria-hidden="true" />,
  failed: <XCircleIcon weight="fill" aria-hidden="true" />,
} as const;
const checkStyle = { running: "text-text-muted", passed: "text-success", failed: "text-danger" } as const;

const kbd = "rounded-sm border border-border bg-background/60 px-1 font-sans text-[11px] text-text-secondary";

export function ChatPane({ rounds, checks, busy, readOnly, error, onSend, onCancel }: Props) {
  const [text, setText] = useState("");
  const running = rounds.length > 0 && rounds[rounds.length - 1]!.status === "running";
  const end = useRef<HTMLLIElement>(null);
  const last = rounds[rounds.length - 1];

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [rounds.length, last?.text, last?.status, last?.tools.length]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy || readOnly) return;
    try {
      await onSend(t);
      setText("");
    } catch {
      // The error is shown by the page; keep the text so it can be sent again.
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit();
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Chat">
      <ol className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5 text-sm">
        {rounds.length === 0 && (
          <li className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <span className="flex size-11 items-center justify-center rounded border border-border bg-background/60 text-text-secondary">
              <ChatCircleTextIcon size={22} weight="light" aria-hidden="true" />
            </span>
            <span className="max-w-[17rem] text-pretty text-text-secondary">
              {readOnly ? "Nothing was asked in this session." : "Describe what the app should do, or what to change in it."}
            </span>
          </li>
        )}
        {rounds.map((r) => (
          <li key={r.n} className="row-in space-y-3">
            <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-[10px] rounded-br-[3px] bg-primary px-3 py-2 leading-relaxed text-primary-foreground">
              {r.request}
            </p>
            {r.text && <p className="whitespace-pre-wrap leading-relaxed text-text">{r.text}</p>}
            {r.tools.length > 0 && (
              <ul className="space-y-1 text-xs">
                {r.tools
                  .filter((t) => t.name !== "finish" || t.error)
                  .map((t, i) => (
                    <Tool key={`${t.id}-${i}`} t={t} />
                  ))}
              </ul>
            )}
            {r.status === "running" && Object.keys(checks).length > 0 && (
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {Object.entries(checks).map(([name, s]) => (
                  <span key={name} className={cn("inline-flex items-center gap-1 [&_svg]:size-3.5", checkStyle[s])}>
                    {checkIcon[s]}
                    {name}
                    <span className="sr-only">: {s}</span>
                  </span>
                ))}
              </p>
            )}
            <div className={cn("space-y-1.5 rounded border px-3 py-2.5", statusStyle[r.status])}>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary [&_svg]:size-3.5">
                {statusIcon[r.status]}
                {statusLabel[r.status]}
              </p>
              {r.summary && <p className="whitespace-pre-wrap leading-relaxed text-text">{r.summary}</p>}
              {r.reasonText && (
                <>
                  <p className="leading-relaxed text-text">{r.reasonText}</p>
                  {r.message && r.message !== r.reasonText && <p className="text-xs text-text-muted">{r.message}</p>}
                  <p className="leading-relaxed text-text-secondary">{r.next}</p>
                </>
              )}
              {r.failures?.map((f) => (
                <details key={f.check} className="text-xs">
                  <summary className="cursor-pointer text-text-secondary hover:text-text">
                    Output of {f.check} ({f.timedOut ? "timed out" : `exited ${f.exitCode}`})
                  </summary>
                  <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded border border-border-subtle bg-background/60 p-2 font-mono text-text">
                    {f.output}
                  </pre>
                </details>
              ))}
            </div>
          </li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>
      <form onSubmit={submit} className="space-y-2 border-t border-border p-3">
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <label className="sr-only" htmlFor="chat-message">
          Message
        </label>
        <textarea
          id="chat-message"
          className="block h-24 w-full resize-none rounded border border-border bg-background/40 px-3 py-2 text-sm leading-relaxed text-text outline-none transition-colors placeholder:text-text-muted hover:border-text/40 focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          disabled={busy || readOnly}
          placeholder={readOnly ? "This session is read-only." : running ? "The agent is working. You can write again when it is done." : "Add a page that lists tickets…"}
        />
        <div className="flex items-center justify-end gap-2">
          {!readOnly && (
            <span className="mr-auto text-xs text-text-muted max-sm:hidden">
              <kbd className={kbd}>Ctrl</kbd> + <kbd className={kbd}>Enter</kbd> to send
            </span>
          )}
          {running && !readOnly && (
            <Button type="button" size="sm" variant="outline" icon={<StopIcon />} onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" variant="primary" icon={<PaperPlaneRightIcon />} disabled={busy || readOnly || !text.trim()}>
            Send
          </Button>
        </div>
      </form>
    </section>
  );
}
