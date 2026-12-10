import { CloudArrowUpIcon } from "@phosphor-icons/react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { formatTimestamp, relativeTime } from "@/utils/time";
import type { Publish, PublishPhase } from "../api/types";

const phase: Record<PublishPhase, { variant: BadgeProps["variant"]; label: string }> = {
  building: { variant: "info", label: "Building" },
  deploying: { variant: "info", label: "Deploying" },
  live: { variant: "success", label: "Live" },
  failed: { variant: "danger", label: "Failed" },
  superseded: { variant: "secondary", label: "Superseded" },
};

export function PublishList({ publishes }: { publishes: Publish[] }) {
  if (publishes.length === 0)
    return (
      <div className="flex items-start gap-3 text-sm">
        <CloudArrowUpIcon size={20} weight="light" className="mt-0.5 shrink-0 text-text-muted" aria-hidden="true" />
        <p className="text-text-secondary">
          Not published yet. <span className="text-text-muted">Publish builds the draft and serves it at the app's address.</span>
        </p>
      </div>
    );
  return (
    <ul className="-my-2 divide-y divide-border-subtle text-sm">
      {publishes.map((p) => {
        const ph = phase[p.phase] ?? { variant: "default" as const, label: p.phase };
        return (
          <li key={p.id} className="flex items-start gap-3 py-2.5">
            <Badge variant={ph.variant} className="mt-px w-[5.75rem] shrink-0 justify-center">
              {ph.label}
            </Badge>
            <div className="min-w-0 flex-1">
              <p className="truncate text-text">
                {p.kind === "sync" ? "Sync of main" : "Publish"} <span className="text-text-muted">by</span> {p.startedBy}
              </p>
              {p.phase === "failed" && p.message && <p className="mt-0.5 break-words text-xs text-danger">{p.message}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
              <code className="font-mono text-xs text-text-secondary">{p.commitSha.slice(0, 7)}</code>
              <time className="text-xs tabular-nums text-text-muted" dateTime={p.startedAt} title={formatTimestamp(p.startedAt)}>
                {relativeTime(p.startedAt)}
              </time>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
