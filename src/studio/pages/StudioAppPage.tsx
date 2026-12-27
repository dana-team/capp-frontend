// /studio/apps/:namespace/:app: the app, its publishes, and the buttons to edit,
// publish, sync and delete it. The cluster is the one chosen in the top bar.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowSquareOutIcon, CloudArrowUpIcon, GitBranchIcon, GitlabLogoIcon, HourglassMediumIcon, PencilSimpleIcon, TrashIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { ConfirmDeleteDialog } from "@/components/cfunc/ConfirmDeleteDialog";
import { DetailCrumbs, DetailHeader, SectionSheet } from "@/components/layout/DetailParts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuthStore } from "@/store/auth";
import { formatTimestamp, relativeTime } from "@/utils/time";
import { api } from "../api/client";
import { studioKeys } from "../api/queries";
import { appPath, appPhase, type App, type Publish, type Session } from "../api/types";
import { AppObjects } from "../components/AppObjects";
import { PrereqBanner } from "../components/PrereqBanner";
import { PublishList } from "../components/PublishList";
import { usePublishes } from "../hooks/usePublishes";
import { explain } from "../lib/messages";

export function StudioAppPage() {
  const cluster = useAuthStore((s) => s.cluster);
  const { namespace = "", app: name = "" } = useParams();
  const navigate = useNavigate();
  const base = appPath(cluster, namespace, name);
  const queryClient = useQueryClient();
  const app = useQuery({
    queryKey: studioKeys.app(cluster, namespace, name),
    queryFn: () => api<App>(base),
    // Until GitLab removes the repository; the app then answers 404.
    refetchInterval: (q) => (q.state.data && appPhase(q.state.data) === "pendingDeletion" ? 60_000 : false),
  });
  const { publishes, refresh } = usePublishes(cluster, namespace, name);
  const [confirming, setConfirming] = useState(false);

  const edit = useMutation({
    mutationFn: () => api<Session>(`${base}/sessions`, { method: "POST" }),
    onSuccess: (s) => navigate(`/studio/sessions/${encodeURIComponent(s.id)}`),
  });
  const publish = useMutation({
    mutationFn: (kind: "publish" | "sync") => api<Publish>(`${base}/${kind}`, { method: "POST" }),
    onSettled: () => refresh(),
  });
  // 202 is the app, pending deletion; 204 means it is already gone.
  const remove = useMutation({
    mutationFn: () => api<App | undefined>(base, { method: "DELETE" }),
    onSuccess: (a) => {
      void queryClient.invalidateQueries({ queryKey: studioKeys.apps(cluster, namespace) });
      setConfirming(false);
      if (!a) {
        queryClient.removeQueries({ queryKey: studioKeys.app(cluster, namespace, name) });
        navigate("/studio");
        return;
      }
      queryClient.setQueryData(studioKeys.app(cluster, namespace, name), a);
    },
  });
  const error = edit.error ?? publish.error ?? app.error;
  const live = publishes.some((p) => p.phase === "live");
  const liveId = publishes.find((p) => p.phase === "live")?.id;
  const phase = app.data ? appPhase(app.data) : "active";
  const deleted = phase !== "active";
  const busy = edit.isPending || publish.isPending || remove.isPending || deleted;

  const latest = publishes.reduce<Publish | undefined>((a, p) => (!a || p.startedAt > a.startedAt ? p : a), undefined);
  const state = phase === "pendingDeletion"
    ? { variant: "warning" as const, label: "Pending deletion" }
    : phase === "deleting"
      ? { variant: "danger" as const, label: app.data?.deletion?.error ? "Delete stopped" : "Deleting" }
      : live
    ? { variant: "success" as const, label: "Live" }
    : latest && (latest.phase === "building" || latest.phase === "deploying")
      ? { variant: "info" as const, label: "Publishing" }
      : latest?.phase === "failed"
        ? { variant: "danger" as const, label: "Last publish failed" }
        : { variant: "secondary" as const, label: "Not published" };

  return (
    <div>
      <DetailCrumbs to="/studio" parent="Studio" name={name} />
      <div className="flex flex-col gap-4">
        <DetailHeader
          title={name}
          badges={app.data || publishes.length > 0 ? <Badge variant={state.variant}>{state.label}</Badge> : undefined}
          meta={
            <>
              <Badge variant="namespace">{namespace}</Badge>
              {app.data && (
                <span title={formatTimestamp(app.data.createdAt)}>
                  Created by {app.data.createdBy}, {relativeTime(app.data.createdAt)}
                </span>
              )}
            </>
          }
          actions={
            <>
              {phase !== "pendingDeletion" && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<TrashIcon />}
                  disabled={!app.data || edit.isPending || publish.isPending || remove.isPending}
                  onClick={() => {
                    remove.reset();
                    setConfirming(true);
                  }}
                  className="text-danger hover:text-danger"
                >
                  {phase === "deleting" ? "Delete again" : "Delete"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                icon={<GitBranchIcon />}
                disabled={busy}
                loading={publish.isPending && publish.variables === "sync"}
                onClick={() => publish.mutate("sync")}
                title="Build and deploy main as it is, for changes made outside studio"
              >
                Sync from main
              </Button>
              <Button size="sm" variant="outline" icon={<CloudArrowUpIcon />} disabled={busy} loading={publish.isPending && publish.variables === "publish"} onClick={() => publish.mutate("publish")}>
                Publish
              </Button>
              <Button size="sm" variant="primary" icon={<PencilSimpleIcon />} disabled={busy} loading={edit.isPending} onClick={() => edit.mutate()}>
                Open editor
              </Button>
            </>
          }
        />
        {app.data && deleted ? <DeletionNotice app={app.data} /> : <PrereqBanner cluster={cluster} namespace={namespace} />}
        {error && (
          <Alert variant="destructive" className="bg-card">
            <WarningCircleIcon className="h-4 w-4" />
            <AlertDescription>{explain(error)}</AlertDescription>
          </Alert>
        )}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <SectionSheet title="Details">
            {app.data ? (
              <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
                <dt className="text-text-muted">Address</dt>
                <dd className="min-w-0 space-y-1">
                  <span className="block truncate font-mono text-xs leading-5 text-text" title={app.data.appUrl}>
                    {app.data.appUrl.replace(/^https?:\/\//, "")}
                  </span>
                  {live ? (
                    <a
                      className="inline-flex items-center gap-1 text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
                      href={app.data.appUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open the app <ArrowSquareOutIcon aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="block text-xs text-text-muted">served there once a publish is live</span>
                  )}
                </dd>
                <dt className="text-text-muted">Repository</dt>
                <dd className="min-w-0">
                  <a
                    className="inline-flex max-w-full items-center gap-1.5 text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
                    href={app.data.webUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={app.data.webUrl}
                  >
                    <GitlabLogoIcon className="shrink-0" aria-hidden="true" />
                    <span className="truncate">{app.data.webUrl.replace(/^https?:\/\//, "")}</span>
                  </a>
                </dd>
                <dt className="text-text-muted">Template</dt>
                <dd>
                  {app.data.template} <span className="text-text-muted">v{app.data.templateVersion}</span>
                </dd>
                {app.data.functions.length > 0 && (
                  <>
                    <dt className="text-text-muted">Functions</dt>
                    <dd className="font-mono text-xs leading-5">{app.data.functions.join(", ")}</dd>
                  </>
                )}
              </dl>
            ) : (
              app.isLoading && (
                <div className="space-y-3">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-4 w-64" />
                  <Skeleton className="h-4 w-32" />
                </div>
              )
            )}
          </SectionSheet>
          <SectionSheet title="Publishes" aside={publishes.length > 0 ? publishes.length : undefined}>
            <PublishList publishes={publishes} />
          </SectionSheet>
        </div>
        <AppObjects cluster={cluster} namespace={namespace} app={name} functions={app.data?.functions} version={liveId} />
      </div>
      <ConfirmDeleteDialog
        kind="app"
        name={confirming ? name : null}
        note={
          "Studio deletes its editor workspace, the published app, its functions and its image build, and marks its GitLab repository for deletion. " +
          "GitLab keeps the repository for its deletion delay, and the app shows as pending deletion until then. The app's data on NFS is kept."
        }
        onClose={() => setConfirming(false)}
        onConfirm={() => remove.mutate()}
        isDeleting={remove.isPending}
        error={remove.error ? explain(remove.error) : null}
      />
    </div>
  );
}

/** What a deleted app is waiting for, in place of the prerequisites banner. */
function DeletionNotice({ app }: { app: App }) {
  const d = app.deletion;
  const by = d ? `${d.requestedBy} deleted this app ${relativeTime(d.requestedAt)}.` : "This app is being deleted.";
  if (appPhase(app) === "deleting") {
    return (
      <Alert variant="destructive" className="bg-card">
        <WarningCircleIcon className="h-4 w-4" />
        <AlertDescription>
          {by} {d?.error ? `The delete stopped: ${d.error}. Fix the cause, then use Delete again to finish it.` : "Studio is removing its objects."}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert className="bg-card">
      <HourglassMediumIcon className="h-4 w-4" />
      <AlertDescription>
        {by} Its objects are gone, and GitLab keeps its repository for the instance&apos;s deletion delay. Studio removes the app once GitLab has removed the
        repository; the name {app.name} can be used again then.
      </AlertDescription>
    </Alert>
  );
}
