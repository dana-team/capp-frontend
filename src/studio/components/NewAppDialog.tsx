import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircleIcon } from "@phosphor-icons/react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "../api/client";
import { studioKeys } from "../api/queries";
import { nsPath, type App } from "../api/types";
import { explain } from "../lib/messages";

interface Created {
  app: App;
  warnings: string[];
}

export function NewAppDialog({ cluster, namespace, open, onClose }: { cluster: string; namespace: string; open: boolean; onClose(): void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: (n: string) => api<Created>(`${nsPath(cluster, namespace)}/apps`, { method: "POST", json: { name: n } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: studioKeys.apps(cluster, namespace) }),
  });

  function close() {
    setName("");
    create.reset();
    onClose();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(name.trim());
  }

  const created = create.data;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New app in {namespace}</DialogTitle>
          <DialogDescription>Studio creates a GitLab project for it, with a first draft from the template.</DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="space-y-4 text-sm">
            <p className="flex items-start gap-2.5">
              <CheckCircleIcon size={18} weight="fill" className="mt-px shrink-0 text-success" aria-hidden="true" />
              <span>
                Created{" "}
                <Link
                  className="font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
                  to={`/studio/apps/${encodeURIComponent(namespace)}/${encodeURIComponent(created.app.name)}`}
                  onClick={close}
                >
                  {created.app.name}
                </Link>
                . Open it to start the editor and describe what it should do.
              </span>
            </p>
            {created.warnings.length > 0 && (
              <Alert role="status" className="border-l-warning">
                <AlertDescription>
                  <ul className="list-disc space-y-1 pl-5 text-text-secondary">
                    {created.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <Input
              label="Name"
              id="studio-app-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="tickets"
              autoFocus
              required
              autoComplete="off"
              spellCheck={false}
              hint="Lowercase letters, digits and dashes. It becomes part of the app's address."
            />
            {create.error && (
              <Alert variant="destructive">
                <AlertDescription>{explain(create.error)}</AlertDescription>
              </Alert>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={create.isPending}>
                Create
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
