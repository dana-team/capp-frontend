// The objects a Studio app runs in its namespace: its Capp, functions and
// runtime Secret. Each links to its console page. The lists ask capp-backend
// for the app's label (?labelSelector=), and the answer is filtered here too:
// a backend without label filtering returns the whole namespace, and objects
// studio published before it labelled them carry no label, so an object also
// counts when it has a name studio gives that app's objects.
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
import { studioAppOf, studioAppSelector } from "@/lib/studioApp";
import { relativeTime } from "@/utils/time";

interface Kind {
  kind: string;
  plural: string;
  route: string;
  Icon: Icon;
  list: (cluster: string, namespace: string, selector: string) => Promise<{ items: Listed[] }>;
  /** The names studio gives this kind of object for an app. */
  studioNames: (app: string, functions: string[]) => string[];
}

interface Listed {
  name: string;
  createdAt?: string;
  labels?: Record<string, string>;
}

const KINDS: Kind[] = [
  { kind: "Capp", plural: "Capps", route: "capps", Icon: ShippingContainerIcon, list: listCappsInNamespace, studioNames: (app) => [app] },
  {
    kind: "Function",
    plural: "functions",
    route: "functions",
    Icon: LightningIcon,
    list: listFunctions,
    studioNames: (app, functions) => functions.map((f) => `${app}-${f}`),
  },
  { kind: "Secret", plural: "Secrets", route: "secrets", Icon: KeyIcon, list: listSecretsInNamespace, studioNames: (app) => [`studio-rt-${app}`] },
  { kind: "ConfigMap", plural: "ConfigMaps", route: "configmaps", Icon: BookOpenTextIcon, list: listConfigMapsInNamespace, studioNames: () => [] },
];

/** Whether a listed object is the app's: it has the app's label, or one of studio's names for it. */
function isAppObject(k: Kind, o: Listed, app: string, functions: string[]): boolean {
  const labelled = studioAppOf(o.labels);
  if (labelled !== undefined) return labelled === app;
  return k.studioNames(app, functions).includes(o.name);
}

/** `version` changes when a publish goes live, so the list is read again. `functions` are the app's function names. */
export function AppObjects({
  cluster,
  namespace,
  app,
  functions = [],
  version,
}: {
  cluster: string;
  namespace: string;
  app: string;
  functions?: string[];
  version?: string;
}) {
  const { functions: functionsOn } = useCfuncFeatures();
  const kinds = KINDS.filter((k) => k.kind !== "Function" || functionsOn);
  const selector = studioAppSelector(app);
  const results = useQueries({
    queries: kinds.map((k) => ({
      queryKey: ["studio-app-objects", getBackendUrl(), cluster, namespace, app, k.kind, version ?? ""],
      queryFn: () => k.list(cluster, namespace, selector),
      enabled: Boolean(cluster),
    })),
  });

  const rows = kinds.flatMap((k, i) =>
    (results[i]?.data?.items ?? [])
      .filter((o) => isAppObject(k, o, app, functions))
      .map((o) => ({ ...k, name: o.name, createdAt: o.createdAt })),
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
