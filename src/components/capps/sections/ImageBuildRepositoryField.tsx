import { useState } from 'react';
import { useClusters } from '@/hooks/useClusters';
import { useNamespacesForCluster } from '@/hooks/useNamespaces';
import { imageBuildFeatureAvailable, useImageBuilds } from '@/hooks/useImageBuilds';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function ImageBuildRepositoryField({ repository, onSelect }: { repository: string; onSelect: (repository: string) => void }) {
  const [open, setOpen] = useState(false);
  const [cluster, setCluster] = useState('');
  const [namespace, setNamespace] = useState('');
  const { data: clusters, error: clustersError } = useClusters();
  const { data: namespaces, error: namespacesError, isLoading: namespacesLoading } = useNamespacesForCluster(cluster);
  const { data, error, isLoading } = useImageBuilds(namespace, cluster);
  const featureAvailable = imageBuildFeatureAvailable(data, error);
  const choices = (data?.items ?? []).flatMap((build) => {
    const output = build.spec?.output;
    if (!output || typeof output !== 'object' || !('image' in output) || typeof output.image !== 'string' || !output.image) return [];
    return [{ name: build.name, repository: output.image }];
  });
  const selectClass = 'w-full rounded-md border border-border bg-card px-3 py-2 text-sm';

  return <>
    <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>Select from ImageBuild</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Select an ImageBuild repository</DialogTitle>
          <DialogDescription>Choose an ImageBuild to fill the Repository field with its output image.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm">Source cluster
            <select className={selectClass} value={cluster} onChange={(event) => { setCluster(event.target.value); setNamespace(''); }}>
              <option value="">Select cluster</option>
              {clusters?.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">Source namespace
            <select className={selectClass} value={namespace} disabled={!cluster || !!namespacesError} onChange={(event) => setNamespace(event.target.value)}>
              <option value="">Select namespace</option>
              {namespaces?.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          {featureAvailable === true && <label className="space-y-1 text-sm">ImageBuild
            <select className={selectClass} value={choices.find((choice) => choice.repository === repository)?.name ?? ''} disabled={!namespace || !!error || isLoading} onChange={(event) => {
              const choice = choices.find((item) => item.name === event.target.value);
              if (choice) {
                onSelect(choice.repository);
                setOpen(false);
              }
            }}>
              <option value="">Select ImageBuild</option>
              {!error && choices.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>}
        </div>
        {clustersError && <p role="alert" className="text-sm text-danger">Unable to load source clusters.</p>}
        {cluster && namespacesLoading && <p className="text-sm">Loading source namespaces…</p>}
        {namespacesError && <p role="alert" className="text-sm text-danger">Unable to load source namespaces.</p>}
        {namespace && isLoading && <p className="text-sm">Loading ImageBuilds…</p>}
        {namespace && featureAvailable === false && <p className="text-sm text-text-muted">ImageBuilds are not available on this backend.</p>}
        {error && featureAvailable !== false && <p role="alert" className="text-sm text-danger">Unable to load ImageBuilds.</p>}
        {namespace && data && !error && choices.length === 0 && <p className="text-sm">No ImageBuild repositories in this namespace.</p>}
      </DialogContent>
    </Dialog>
  </>;
}
