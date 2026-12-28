// /studio: the apps of the namespace chosen in the top bar, and New app.
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { AppWindowIcon, PlusIcon } from "@phosphor-icons/react";
import { PageHeader } from "@/components/layout/PageHeader";
import { DocumentationLink } from "@/components/layout/DocumentationLink";
import { ResourceList, ResourceRow } from "@/components/layout/ResourceList";
import { Sheet } from "@/components/layout/Sheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useNamespaceContext } from "@/context/NamespaceContext";
import { useAuthStore } from "@/store/auth";
import { formatTimestamp, relativeTime } from "@/utils/time";
import { api } from "../api/client";
import { studioKeys, useStudioClusters } from "../api/queries";
import { appPhase, nsPath, type App, type Items } from "../api/types";
import { NewAppDialog } from "../components/NewAppDialog";
import { PrereqBanner } from "../components/PrereqBanner";
import { explain } from "../lib/messages";

export function StudioHomePage() {
  const cluster = useAuthStore((s) => s.cluster);
  const { selectedNamespace: namespace } = useNamespaceContext();
  const clusters = useStudioClusters();
  const served = clusters.data?.includes(cluster);
  const [creating, setCreating] = useState(false);
  const ready = !!served && !!namespace;
  const apps = useQuery({
    queryKey: studioKeys.apps(cluster, namespace ?? ""),
    enabled: ready,
    queryFn: () => api<Items<App>>(`${nsPath(cluster, namespace!)}/apps`).then((r) => r.items),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Studio"
        count={ready ? apps.data?.length : undefined}
        description={
          ready
            ? `Apps in ${namespace}. Describe an app in a chat; studio builds it, shows it running, and publishes it.`
            : "Describe an app in a chat; studio builds it, shows it running, and publishes it."
        }
        actions={
          <>
            <DocumentationLink resource="studio" />
            {served && namespace && (
              <Button variant="primary" icon={<PlusIcon weight="bold" />} onClick={() => setCreating(true)}>
                New app
              </Button>
            )}
          </>
        }
      />
      {clusters.error ? (
        <Alert variant="destructive">
          <AlertDescription>{explain(clusters.error)}</AlertDescription>
        </Alert>
      ) : clusters.isLoading ? (
        <Sheet className="p-5">
          <Skeleton className="h-5 w-48" />
        </Sheet>
      ) : !served ? (
        <Sheet>
          <EmptyState
            icon={<AppWindowIcon size={28} weight="light" className="text-text-secondary" />}
            title="Studio does not serve this cluster"
            description={
              clusters.data!.length
                ? `Studio serves ${clusters.data!.join(", ")}. Choose one of them in the top bar.`
                : "Studio serves no clusters yet. Ask your studio administrator to add this one."
            }
          />
        </Sheet>
      ) : !namespace ? (
        <Sheet>
          <EmptyState
            icon={<AppWindowIcon size={28} weight="light" className="text-text-secondary" />}
            title="Choose a namespace"
            description="Each app belongs to a namespace. Pick one in the top bar to see its apps."
          />
        </Sheet>
      ) : (
        <>
          <Apps cluster={cluster} namespace={namespace} apps={apps} onCreate={() => setCreating(true)} />
          <NewAppDialog cluster={cluster} namespace={namespace} open={creating} onClose={() => setCreating(false)} />
        </>
      )}
    </div>
  );
}

function Apps({ cluster, namespace, apps, onCreate }: { cluster: string; namespace: string; apps: UseQueryResult<App[]>; onCreate(): void }) {
  return (
    <>
      <PrereqBanner cluster={cluster} namespace={namespace} />
      {apps.error && (
        <Alert variant="destructive" className="bg-card">
          <AlertDescription>{explain(apps.error)}</AlertDescription>
        </Alert>
      )}
      <Sheet className="overflow-hidden">
        {apps.isLoading ? (
          <div className="space-y-4 p-5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-56" />
          </div>
        ) : apps.data && apps.data.length === 0 ? (
          <EmptyState
            icon={<AppWindowIcon size={28} weight="light" className="text-text-secondary" />}
            title="No apps yet"
            description={`Create an app in ${namespace}, then describe it in the editor's chat.`}
            action={{ label: "Create an app", onClick: onCreate, icon: <PlusIcon weight="bold" /> }}
          />
        ) : (
          <ResourceList aria-label={`Apps in ${namespace}`}>
            {(apps.data ?? []).map((a, i) => {
              const deletion = deletionLabel(a);
              return (
                <ResourceRow
                  key={a.id}
                  index={i}
                  to={`/studio/apps/${encodeURIComponent(namespace)}/${encodeURIComponent(a.name)}`}
                  name={a.name}
                  subline={a.appUrl.replace(/^https?:\/\//, "")}
                  tone={deletion?.tone}
                  statusLabel={deletion?.label}
                  meta={
                    <>
                      {deletion && (
                        <Badge variant={deletion.tone} className="shrink-0">
                          {deletion.label}
                        </Badge>
                      )}
                      <span className="hidden shrink-0 text-right text-xs text-text-muted sm:block" title={formatTimestamp(a.createdAt)}>
                        <span className="block text-text-secondary">{a.createdBy}</span>
                        created {relativeTime(a.createdAt)}
                      </span>
                    </>
                  }
                />
              );
            })}
          </ResourceList>
        )}
      </Sheet>
    </>
  );
}

/** The list's label for an app being deleted; undefined while it is active. */
function deletionLabel(a: App): { tone: "warning" | "danger"; label: string } | undefined {
  switch (appPhase(a)) {
    case "pendingDeletion":
      return { tone: "warning", label: "Pending deletion" };
    case "deleting":
      return { tone: "danger", label: a.deletion?.error ? "Delete stopped" : "Deleting" };
    default:
      return undefined;
  }
}
