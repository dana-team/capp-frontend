import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { WarningIcon, WrenchIcon } from "@phosphor-icons/react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "../api/client";
import { studioKeys } from "../api/queries";
import { nsPath, type Items, type PrereqItem } from "../api/types";
import { explain } from "../lib/messages";

/** Shows what the namespace is missing for studio, with a Fix button when studio can fix it. */
export function PrereqBanner({ cluster, namespace }: { cluster: string; namespace: string }) {
  const queryClient = useQueryClient();
  const key = studioKeys.prerequisites(cluster, namespace);
  const check = useQuery({
    queryKey: key,
    queryFn: () => api<Items<PrereqItem>>(`${nsPath(cluster, namespace)}/prerequisites`).then((r) => r.items),
  });
  const fix = useMutation({
    mutationFn: () => api<Items<PrereqItem>>(`${nsPath(cluster, namespace)}/prerequisites/fix`, { method: "POST" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const missing = (check.data ?? []).filter((i) => i.status === "missing");
  if (missing.length === 0 && !fix.error) return null;

  return (
    <Alert role="status" className="border-l-warning [&>svg]:text-warning">
      <WarningIcon className="size-4" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          {missing.length > 0 && (
            <>
              <AlertTitle className="leading-snug">This namespace is not ready to publish apps yet</AlertTitle>
              <AlertDescription>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-text-secondary marker:text-text-muted">
                  {missing.map((i) => (
                    <li key={i.id}>{i.message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </>
          )}
          {fix.error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {explain(fix.error)}
            </p>
          )}
        </div>
        {missing.some((i) => i.fixable) && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 self-start"
            icon={<WrenchIcon />}
            loading={fix.isPending}
            onClick={() => fix.mutate()}
            title="Create what is missing in this namespace"
          >
            Fix
          </Button>
        )}
      </div>
    </Alert>
  );
}
