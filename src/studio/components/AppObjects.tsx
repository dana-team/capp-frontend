// The objects a Studio app runs in its namespace: its Capp, functions and
// runtime Secret, found by the label studio puts on each (capp-backend's
// ?labelSelector=). Each links to its console page.
import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BookOpenTextIcon, KeyIcon, LightningIcon, ShippingContainerIcon, type Icon } from "@phosphor-icons/react";
import { DataTable, SectionSheet, rowCls } from "@/components/layout/DetailParts";
import { Skeleton } from "@/components/ui/Skeleton";
import { listCappsInNamespace } from "@/api/capps";
import { listFunctions } from "@/api/cfunc";
import { listConfigMapsInNamespace } from "@/api/configmaps";
import { listSecretsInNamespace } from "@/api/secrets";
import { useCfuncFeatures } from "@/hooks/useCfunc";
import { getBackendUrl } from "@/lib/config";
import { studioAppSelector } from "@/lib/studioApp";
import { relativeTime } from "@/utils/time";

interface Kind {
  kind: string;
  plural: string;
  route: string;
  Icon: Icon;
  list: (cluster: string, namespace: string, selector: string) => Promise<{ items: { name: string; createdAt?: string }[] }>;
}

const KINDS: Kind[] = [
  { kind: "Capp", plural: "Capps", route: "capps", Icon: ShippingContainerIcon, list: listCappsInNamespace },
  { kind: "Function", plural: "functions", route: "functions", Icon: LightningIcon, list: listFunctions },
  { kind: "Secret", plural: "Secrets", route: "secrets", Icon: KeyIcon, list: listSecretsInNamespace },
  { kind: "ConfigMap", plural: "ConfigMaps", route: "configmaps", Icon: BookOpenTextIcon, list: listConfigMapsInNamespace },
];

/** `version` changes when a publish goes live, so the list is read again. */
export function AppObjects({ cluster, namespace, app, version }: { cluster: string; namespace: string; app: string; version?: string }) {
  const { functions } = useCfuncFeatures();
  const kinds = KINDS.filter((k) => k.kind !== "Function" || functions);
  const selector = studioAppSelector(app);
  const results = useQueries({
    queries: kinds.map((k) => ({
      queryKey: ["studio-app-objects", getBackendUrl(), cluster, namespace, app, k.kind, version ?? ""],
      queryFn: () => k.list(cluster, namespace, selector),
      enabled: Boolean(cluster),
    })),
  });

  const rows = kinds.flatMap((k, i) =>
    (results[i]?.data?.items ?? []).map((o) => ({ ...k, name: o.name, createdAt: o.createdAt })),
  );
  const loading = results.some((r) => r.isLoading);
  const failed = kinds.flatMap((k, i) => (results[i]?.error ? [{ k, error: results[i]!.error as Error }] : []));

  return (
    <SectionSheet title="Running objects" aside={loading ? undefined : rows.length}>
      {loading && rows.length === 0 ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : rows.length === 0 ? (
        failed.length === 0 && <p className="text-sm text-text-muted">Nothing is running yet. Publish the app to deploy it.</p>
      ) : (
        <DataTable head={["Kind", "Name", "Created"]}>
          {rows.map((r) => (
            <tr key={`${r.kind}/${r.name}`} className={rowCls}>
              <td className="px-3 py-2 text-sm text-text-secondary">
                <span className="inline-flex items-center gap-2">
                  <r.Icon size={14} aria-hidden="true" />
                  {r.kind}
                </span>
              </td>
              <td className="px-3 py-2 text-sm">
                <Link
                  className="font-mono text-primary underline-offset-4 hover:underline"
                  to={`/${r.route}/${encodeURIComponent(namespace)}/${encodeURIComponent(r.name)}`}
                >
                  {r.name}
                </Link>
              </td>
              <td className="px-3 py-2 text-sm text-text-muted">{relativeTime(r.createdAt)}</td>
            </tr>
          ))}
        </DataTable>
      )}
      {failed.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-danger">
          {failed.map(({ k, error }) => (
            <li key={k.kind}>
              Could not list {k.plural}: {error.message}
            </li>
          ))}
        </ul>
      )}
    </SectionSheet>
  );
}
