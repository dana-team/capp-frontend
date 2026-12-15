import React, { useEffect, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrayInput } from '@/components/ui/ArrayInput';
import { NamespaceItem } from '@/api/namespaces';
import { usePatchNamespace, useUpdateNamespace } from '@/hooks/useNamespaces';
import { RobotsPanel } from '@/components/namespace/RobotsPanel';
import { cn } from '@/lib/utils';

type SettingsTab = 'access' | 'robots';

interface NamespaceSettingsDialogProps {
  namespace: NamespaceItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin: boolean;
  /** The backend serves robot tokens and the user may see this namespace's robots. */
  robotsAvailable?: boolean;
}

export const NamespaceSettingsDialog: React.FC<NamespaceSettingsDialogProps> = ({
  namespace, open, onOpenChange, isAdmin, robotsAvailable = false,
}) => {
  const canEdit = Boolean(namespace?.canEdit);
  const [tab, setTab] = useState<SettingsTab>('access');
  const [users, setUsers] = useState<string[]>([]);
  const [cpu, setCpu] = useState('');
  const [memory, setMemory] = useState('');
  const [pods, setPods] = useState('');

  const patchMutation = usePatchNamespace();
  const updateMutation = useUpdateNamespace();

  useEffect(() => {
    if (open) setTab(canEdit ? 'access' : 'robots');
  }, [open, canEdit]);

  useEffect(() => {
    if (namespace && open) {
      setUsers(namespace.users ?? []);
      setCpu(namespace.quota?.cpu ?? '');
      setMemory(namespace.quota?.memory ?? '');
      setPods(namespace.quota?.pods != null ? String(namespace.quota.pods) : '');
    }
  }, [namespace, open]);

  const reset = () => {
    patchMutation.reset();
    updateMutation.reset();
  };

  const handleClose = (value: boolean) => {
    if (!value) reset();
    onOpenChange(value);
  };

  if (!namespace) return null;

  const activeMutation = isAdmin ? updateMutation : patchMutation;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namespace) return;

    try {
      if (isAdmin) {
        const quota = (cpu || memory || pods)
          ? {
              ...(cpu ? { cpu } : {}),
              ...(memory ? { memory } : {}),
              ...(pods ? { pods: parseInt(pods, 10) } : {}),
            }
          : undefined;

        await updateMutation.mutateAsync({
          name: namespace.name,
          req: {
            ...(users.length > 0 ? { users } : {}),
            ...(quota ? { quota } : {}),
          },
        });
      } else {
        await patchMutation.mutateAsync({
          name: namespace.name,
          req: { users },
        });
      }
      handleClose(false);
    } catch {
      // error state handled by mutation
    }
  };

  const tabs: { id: SettingsTab; label: string }[] = [
    ...(canEdit ? [{ id: 'access' as const, label: 'Access' }] : []),
    ...(robotsAvailable ? [{ id: 'robots' as const, label: 'Robots' }] : []),
  ];
  const shown: SettingsTab = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? 'access');

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className={cn(
        'gap-5 rounded-[10px] shadow-[0_24px_70px_-20px_hsl(var(--text)/0.5)]',
        shown === 'robots' ? 'sm:max-w-xl' : 'sm:max-w-md',
      )}>
        <DialogHeader className="gap-1.5 border-b border-border-subtle pb-4 pr-6">
          <DialogTitle>
            <span className="font-mono text-primary">{namespace.name}</span> Settings
          </DialogTitle>
          <DialogDescription>
            {shown === 'robots'
              ? 'Tokens for CI pipelines that deploy to this namespace.'
              : isAdmin
                ? 'Manage users and resource quotas for this namespace.'
                : 'Manage user access for this namespace.'}
          </DialogDescription>
          {tabs.length > 1 && (
            <div role="tablist" aria-label="Namespace settings" className="mt-2 flex gap-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={shown === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'rounded px-2.5 py-1 text-sm transition-colors duration-150',
                    shown === t.id ? 'bg-surface font-medium text-text' : 'text-text-muted hover:text-text',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </DialogHeader>

        {shown === 'robots' ? (
          <>
            <RobotsPanel namespace={namespace.name} />
            <DialogFooter className="border-t border-border-subtle pt-4">
              <Button type="button" variant="outline" onClick={() => handleClose(false)}>Close</Button>
            </DialogFooter>
          </>
        ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <ArrayInput
            label="Users"
            value={users}
            onChange={setUsers}
            placeholder="username@example.com"
          />

          {isAdmin && (
            <fieldset className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-background/40 p-3.5">
              <legend className="px-1.5 font-sans text-sm font-medium text-text-secondary">
                Resource Quota
              </legend>
              <div className="grid grid-cols-3 gap-3">
                <Input
                  label="CPU"
                  placeholder="e.g. 4"
                  hint="cores"
                  value={cpu}
                  onChange={(e) => setCpu(e.target.value)}
                  className="font-mono"
                />
                <Input
                  label="Memory"
                  placeholder="e.g. 8Gi"
                  hint="Mi / Gi"
                  value={memory}
                  onChange={(e) => setMemory(e.target.value)}
                  className="font-mono"
                />
                <Input
                  label="Pods"
                  placeholder="e.g. 20"
                  type="number"
                  min={0}
                  value={pods}
                  onChange={(e) => setPods(e.target.value)}
                  className="font-mono"
                />
              </div>
            </fieldset>
          )}

          {activeMutation.isError && (
            <p className="text-xs text-danger">
              Failed to update namespace settings. Please try again.
            </p>
          )}

          <DialogFooter className="gap-2 border-t border-border-subtle pt-4 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => handleClose(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={activeMutation.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
