import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DetailCrumbs } from '@/components/layout/DetailParts';
import { PageHeader } from '@/components/layout/PageHeader';
import { Sheet } from '@/components/layout/Sheet';
import { AsideFacts } from '@/components/layout/FormLayout';
import { cn } from '@/lib/utils';
import { SecretForm, SecretFormValues, emptyRegistry, toSecretData } from '@/components/secrets/SecretForm';
import { DOCKER_CONFIG_JSON_TYPE } from '@/utils/dockerConfig';
import { useCreateSecret } from '@/hooks/useSecrets';
import { useNamespaceContext } from '@/context/NamespaceContext';
import { useAuthStore } from '@/store/auth';
import { SecretTemplateForm, templateLabels, type SecretTemplate } from '@/components/secrets/SecretTemplateForm';

export const CreateSecretPage: React.FC = () => {
  const cluster = useAuthStore((state) => state.cluster);
  const { selectedNamespace } = useNamespaceContext();
  const namespace = selectedNamespace ?? 'default';
  return <ScopedCreateSecretPage key={JSON.stringify([cluster, namespace])} cluster={cluster} namespace={namespace} />;
};

const ScopedCreateSecretPage: React.FC<{ cluster: string; namespace: string }> = ({ cluster, namespace }) => {
  const navigate = useNavigate();
  const active = React.useRef(true);
  React.useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [templateSaving, setTemplateSaving] = React.useState(false);
  const [template, setTemplate] = React.useState<SecretTemplate | null>(null);
  const [group, setGroup] = React.useState<'general' | 'imagebuilds'>('general');
  const [searchParams] = useSearchParams();
  const initialKind = searchParams.get('type') === 'imagePull' ? 'imagePull' : 'generic';
  const { mutateAsync: createSecret, isPending, error } = useCreateSecret();

  const handleSubmit = async (values: SecretFormValues) => {
    await createSecret({
      namespace,
      req: {
        name: values.name,
        namespace,
        type: values.kind === 'imagePull' ? DOCKER_CONFIG_JSON_TYPE : 'Opaque',
        data: toSecretData(values),
      },
    });
    if (active.current) navigate(`/secrets/${namespace}/${values.name}`);
  };

  return (
    <div>
      <DetailCrumbs to="/secrets" parent="Secrets" name="Create" />
      <PageHeader
        title="Create Secret"
        description={
          <>
            Deploying to namespace{' '}
            <span className="font-medium text-primary">{namespace}</span>
          </>
        }
        className="mb-5"
      />

      <Sheet as="section" className="mb-5 p-4 sm:p-5">
        <h2 className="text-sm font-medium text-text">Choose a starting point</h2>
        <p className="mt-1 text-sm text-text-muted">Choose a template or configure your own Secret.</p>
        <div className="mt-4 flex gap-6 border-b border-border" role="group" aria-label="Secret resource">
          {([['general', 'General'], ['imagebuilds', 'ImageBuilds']] as const).map(([value, label]) => <button key={value} type="button" disabled={templateSaving || isPending} aria-pressed={group === value} className={cn('cursor-pointer select-text border-b-2 px-1 pb-2 text-sm font-medium transition-colors', group === value ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text')} onClick={() => { if (group !== value) { setGroup(value); setTemplate(null); } }}>{label}</button>)}
        </div>
        {group === 'imagebuilds' && <div className="pt-4" role="group" aria-label="ImageBuild templates">
          <h3 className="text-sm font-medium text-text">Choose an ImageBuild template</h3>
          <p className="mt-1 text-xs text-text-muted">Select the credentials you need to create.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {([
              ['git', 'Git clone credentials', 'Access a private Git repository.'],
              ['registry', 'Registry push credentials', 'Push images to a registry.'],
              ['webhook', 'Webhook token', 'Authenticate build webhook requests.'],
            ] as const).map(([item, label, description]) => <button key={item} type="button" disabled={templateSaving || isPending} aria-pressed={template === item} className={cn('cursor-pointer select-text rounded border p-3 text-left transition-colors hover:border-primary hover:bg-primary/5', template === item ? 'border-primary bg-primary/10 ring-1 ring-primary/30' : 'border-border bg-card')} onClick={() => setTemplate(item)}><span className="block text-sm font-medium text-text">{label}</span><span className="mt-1 block text-xs text-text-muted">{description}</span></button>)}
          </div>
        </div>}

      </Sheet>
      <div hidden={!template}>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <Sheet as="section" className="p-5 sm:p-6"><h2 className="mb-4 font-display text-xl font-medium text-text">{template && templateLabels[template]}</h2>{(['git', 'registry', 'webhook'] as const).map((item) => <div key={item} hidden={template !== item}><SecretTemplateForm template={item} cluster={cluster} namespace={namespace} onSavingChange={setTemplateSaving} onCreated={(name) => navigate(`/secrets/${namespace}/${name}`)} onCancel={() => setTemplate(null)} /></div>)}</Sheet>
        <Sheet as="aside" className="p-4 lg:sticky lg:top-4"><AsideFacts className="[&_dl>div]:flex-col [&_dl>div]:items-start [&_dl>div]:gap-1 [&_dd]:max-w-full [&_dd]:whitespace-normal [&_dd]:break-words" title="Details" facts={[
          ['Namespace', namespace],
          ['Type', template === 'git' ? 'kubernetes.io/basic-auth' : template === 'registry' ? DOCKER_CONFIG_JSON_TYPE : 'Opaque'],
          ['Secret data keys', template === 'git' ? '2' : '1'],
        ]} note="Values are sent to the cluster and stored as a Kubernetes Secret. Passwords and tokens are masked." /></Sheet>
      </div>
      </div>
      <div hidden={group !== 'general'}><SecretForm
        initialValues={{ name: '', kind: initialKind, data: [], registry: emptyRegistry }}
        onSubmit={handleSubmit}
        isLoading={isPending}
        error={error ? (error as Error).message : undefined}
        submitLabel="Create Secret"
        namespace={namespace}
        onCancel={() => navigate('/secrets')}
      /></div>
    </div>
  );
};
