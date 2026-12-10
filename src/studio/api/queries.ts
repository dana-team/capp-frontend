// Studio's query keys (all under "studio", apart from the console's own) and
// the shared queries of the Studio pages.
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import type { Items } from "./types";

export const studioKeys = {
  clusters: ["studio", "clusters"] as const,
  apps: (cluster: string, ns: string) => ["studio", "apps", cluster, ns] as const,
  app: (cluster: string, ns: string, app: string) => ["studio", "app", cluster, ns, app] as const,
  prerequisites: (cluster: string, ns: string) => ["studio", "prerequisites", cluster, ns] as const,
  session: (id: string) => ["studio", "session", id] as const,
  files: (id: string) => ["studio", "files", id] as const,
  file: (id: string, path?: string) => (path === undefined ? (["studio", "file", id] as const) : (["studio", "file", id, path] as const)),
  previewLink: (id: string) => ["studio", "preview-link", id] as const,
};

/** The clusters studio serves: the Studio pages work only for these. */
export function useStudioClusters() {
  return useQuery({
    queryKey: studioKeys.clusters,
    queryFn: () => api<Items<string>>("/api/v1/clusters").then((r) => r.items),
    staleTime: 5 * 60_000,
    refetchInterval: false,
  });
}
