import React from 'react';
import { Control, Controller } from 'react-hook-form';
import { Plus, Trash } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { SectionAccordion } from './SectionAccordion';
import { CappFormValues, NFSVolumeFormValue, SecretVolumeFormValue, ConfigMapVolumeFormValue, VolumeMountFormValue } from '../CappForm';
import { useSecrets } from '@/hooks/useSecrets';
import { useConfigmaps } from '@/hooks/useConfigmaps';
import { DEFAULT_NFS_VERSION, NFS_VERSIONS } from '@/utils/nfsVersion';

interface VolumesSectionProps {
  control: Control<CappFormValues>;
  watch: (name: keyof CappFormValues) => unknown;
  setValue: (name: keyof CappFormValues, value: unknown) => void;
  namespace: string;
}

const capacityUnitOptions = [
  { value: 'Mi', label: 'MiB' },
  { value: 'Gi', label: 'GiB' },
  { value: 'Ti', label: 'TiB' },
];

const emptyNfsVolume = (): NFSVolumeFormValue => ({ name: '', server: '', path: '/', capacityValue: '1', capacityUnit: 'Gi', nfsVersion: DEFAULT_NFS_VERSION });
const emptySecretVolume = (): SecretVolumeFormValue => ({ volumeName: '', secretName: '', mountPath: '' });
const emptyConfigMapVolume = (): ConfigMapVolumeFormValue => ({ volumeName: '', configMapName: '', mountPath: '' });
const emptyVolumeMount = (): VolumeMountFormValue => ({ volumeName: '', mountPath: '' });

export const VolumesSection: React.FC<VolumesSectionProps> = ({ control, watch, setValue, namespace }) => {
  const nfsVolumes = watch('nfsVolumes') as NFSVolumeFormValue[];
  const secretVolumes = watch('secretVolumes') as SecretVolumeFormValue[];
  const configMapVolumes = watch('configMapVolumes') as ConfigMapVolumeFormValue[];
  const volumeMounts = watch('volumeMounts') as VolumeMountFormValue[];

  const { data: secrets = [] } = useSecrets(namespace);
  const { data: configMaps = [] } = useConfigmaps(namespace);

  const addNfs = () => setValue('nfsVolumes', [...nfsVolumes, emptyNfsVolume()]);
  const removeNfs = (i: number) => setValue('nfsVolumes', nfsVolumes.filter((_, idx) => idx !== i));
  const addSecret = () => setValue('secretVolumes', [...secretVolumes, emptySecretVolume()]);
  const removeSecret = (i: number) => setValue('secretVolumes', secretVolumes.filter((_, idx) => idx !== i));
  const addConfigMap = () => setValue('configMapVolumes', [...configMapVolumes, emptyConfigMapVolume()]);
  const removeConfigMap = (i: number) => setValue('configMapVolumes', configMapVolumes.filter((_, idx) => idx !== i));
  const addVolumeMount = () => setValue('volumeMounts', [...volumeMounts, emptyVolumeMount()]);
  const removeVolumeMount = (i: number) => setValue('volumeMounts', volumeMounts.filter((_, idx) => idx !== i));

  return (
    <SectionAccordion value="volumes" title="Volumes">
      <div className="flex flex-col gap-6">

        {/* NFS Volumes */}
        <div className="flex flex-col gap-3">
          <span className="text-xs font-semibold text-text-secondary uppercase tracking-wide">NFS</span>
          {nfsVolumes.map((_, index) => (
            <div key={index} className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text-secondary">NFS Volume {index + 1}</span>
                <button type="button" onClick={() => removeNfs(index)} aria-label="Remove NFS volume" className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger transition-colors">
                  <Trash size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Controller name={`nfsVolumes.${index}.name` as keyof CappFormValues} control={control} render={({ field }) => (
                  <Input label="Name" placeholder="my-nfs-volume" hint="Must be a valid k8s name" value={field.value as string} onChange={field.onChange} />
                )} />
                <Controller name={`nfsVolumes.${index}.server` as keyof CappFormValues} control={control} render={({ field }) => (
                  <Input label="NFS Server" placeholder="nfs.example.com" value={field.value as string} onChange={field.onChange} />
                )} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Controller name={`nfsVolumes.${index}.path` as keyof CappFormValues} control={control} render={({ field }) => (
                    <Input label="Path" placeholder="/exports/data" hint="Must start with /" value={field.value as string} onChange={field.onChange} />
                  )} />
                </div>
                <div className="flex gap-2 items-end self-start">
                  <Controller name={`nfsVolumes.${index}.capacityValue` as keyof CappFormValues} control={control} render={({ field }) => (
                    <Input label="Capacity" type="number" placeholder="1" className="w-20" value={field.value as string} onChange={field.onChange} />
                  )} />
                  <Controller name={`nfsVolumes.${index}.capacityUnit` as keyof CappFormValues} control={control} render={({ field }) => (
                    <Select value={field.value as string} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 w-20 bg-card border-border"><SelectValue placeholder="Unit" /></SelectTrigger>
                      <SelectContent>
                        {capacityUnitOptions.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )} />
                </div>
              </div>
              <Controller name={`nfsVolumes.${index}.nfsVersion` as keyof CappFormValues} control={control} render={({ field, fieldState }) => (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`nfs-version-${index}`} className="font-sans text-sm font-medium text-text-secondary">NFS Version</label>
                  <Select value={field.value as string} onValueChange={field.onChange}>
                    <SelectTrigger id={`nfs-version-${index}`} className="h-9 bg-card border-border sm:w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {NFS_VERSIONS.map((v) => <SelectItem key={v} value={v}>NFSv{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {fieldState.error
                    ? <p className="text-xs text-danger">{fieldState.error.message}</p>
                    : <p className="text-xs text-text-muted">Applies when the volume is first created. Changing it does not remount an existing volume.</p>}
                </div>
              )} />
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={addNfs} icon={<Plus size={14} />}>Add NFS Volume</Button>
        </div>

        {/* Secret Volumes */}
        <div className="flex flex-col gap-3">
          <span className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Secret Volumes</span>
          {secretVolumes.map((_, index) => (
            <div key={index} className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text-secondary">Secret Volume {index + 1}</span>
                <button type="button" onClick={() => removeSecret(index)} aria-label="Remove secret volume" className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger transition-colors">
                  <Trash size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Controller name={`secretVolumes.${index}.volumeName` as keyof CappFormValues} control={control} render={({ field }) => (
                  <Input label="Volume Name" placeholder="my-secret-vol" hint="K8s volume object name" value={field.value as string} onChange={field.onChange} />
                )} />
                <Controller name={`secretVolumes.${index}.secretName` as keyof CappFormValues} control={control} render={({ field }) => (
                  <div className="flex flex-col gap-1.5">
                    <label className="font-sans text-sm font-medium text-text-secondary">Secret</label>
                    <Select value={field.value as string} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 bg-card border-border"><SelectValue placeholder="Select secret" /></SelectTrigger>
                      <SelectContent>
                        {secrets.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )} />
              </div>
              <Controller name={`secretVolumes.${index}.mountPath` as keyof CappFormValues} control={control} render={({ field }) => (
                <Input label="Mount Path" placeholder="/etc/secrets/my-secret" value={field.value as string} onChange={field.onChange} />
              )} />
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={addSecret} icon={<Plus size={14} />}>Add Secret Volume</Button>
        </div>

        {/* ConfigMap Volumes */}
        <div className="flex flex-col gap-3">
          <span className="text-xs font-semibold text-text-secondary uppercase tracking-wide">ConfigMap Volumes</span>
          {configMapVolumes.map((_, index) => (
            <div key={index} className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text-secondary">ConfigMap Volume {index + 1}</span>
                <button type="button" onClick={() => removeConfigMap(index)} aria-label="Remove ConfigMap volume" className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger transition-colors">
                  <Trash size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Controller name={`configMapVolumes.${index}.volumeName` as keyof CappFormValues} control={control} render={({ field }) => (
                  <Input label="Volume Name" placeholder="my-cm-vol" hint="K8s volume object name" value={field.value as string} onChange={field.onChange} />
                )} />
                <Controller name={`configMapVolumes.${index}.configMapName` as keyof CappFormValues} control={control} render={({ field }) => (
                  <div className="flex flex-col gap-1.5">
                    <label className="font-sans text-sm font-medium text-text-secondary">ConfigMap</label>
                    <Select value={field.value as string} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 bg-card border-border"><SelectValue placeholder="Select configmap" /></SelectTrigger>
                      <SelectContent>
                        {configMaps.map((c) => <SelectItem key={c.name} value={c.name}>{c.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )} />
              </div>
              <Controller name={`configMapVolumes.${index}.mountPath` as keyof CappFormValues} control={control} render={({ field }) => (
                <Input label="Mount Path" placeholder="/etc/config/my-cm" value={field.value as string} onChange={field.onChange} />
              )} />
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={addConfigMap} icon={<Plus size={14} />}>Add ConfigMap Volume</Button>
        </div>

        {/* Volume Mounts (required to mount NFS volumes) */}
        <div className="flex flex-col gap-3">
          <span className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Volume Mounts</span>
          <span className="text-xs text-text-muted -mt-1">NFS volumes must be mounted here, otherwise the Capp is rejected. Secret and ConfigMap volumes are mounted automatically.</span>
          {volumeMounts.map((_, index) => (
            <div key={index} className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text-secondary">Volume Mount {index + 1}</span>
                <button type="button" onClick={() => removeVolumeMount(index)} aria-label="Remove volume mount" className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger transition-colors">
                  <Trash size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Controller name={`volumeMounts.${index}.volumeName` as keyof CappFormValues} control={control} render={({ field }) => (
                  <div className="flex flex-col gap-1.5">
                    <label className="font-sans text-sm font-medium text-text-secondary">NFS Volume</label>
                    <Select value={field.value as string} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 bg-card border-border"><SelectValue placeholder="Select NFS volume" /></SelectTrigger>
                      <SelectContent>
                        {nfsVolumes.filter((v) => v.name).map((v) => <SelectItem key={v.name} value={v.name}>{v.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )} />
                <Controller name={`volumeMounts.${index}.mountPath` as keyof CappFormValues} control={control} render={({ field }) => (
                  <Input label="Mount Path" placeholder="/data" value={field.value as string} onChange={field.onChange} />
                )} />
              </div>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" onClick={addVolumeMount} icon={<Plus size={14} />}>Add Volume Mount</Button>
        </div>

      </div>
    </SectionAccordion>
  );
};
