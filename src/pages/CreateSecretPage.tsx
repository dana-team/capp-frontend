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
import { WarningBanner } from '@/components/capps/WarningBanner';
import { Button } from '@/components/ui/button';
import type { Warning } from '@/types/capp';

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
  const [createdRegistry, setCreatedRegistry] = React.useState<{ name: string; warnings: Warning[] }>();
  const [searchParams] = useSearchParams();
  const [choice, setChoice] = React.useState<'generic' | 'imagePull' | Exclude<SecretTemplate, 'registry'>>(
    searchParams.get('type') === 'imagePull' ? 'imagePull' : 'generic',
  );
  const { mutateAsync: createSecret, isPending, error, variables } = useCreateSecret();

  const handleSubmit = async (values: SecretFormValues) => {
    const result = await createSecret({
      namespace,
      req: {
        name: values.name,
        namespace,
        type: values.kind === 'imagePull' ? DOCKER_CONFIG_JSON_TYPE : 'Opaque',
        data: toSecretData(values),
      },
    });
    if (!active.current) return;
    if (values.kind === 'imagePull' && result.warnings?.length) {
      setCreatedRegistry({ name: values.name, warnings: result.warnings });
    } else {
      navigate(`/secrets/${namespace}/${values.name}`);
    }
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
        <div className="mt-4 flex flex-wrap gap-6 border-b border-border" role="group" aria-label="Secret templates">
          {([
            ['generic', 'General'],
            ['imagePull', 'Registry credentials'],
            ['git', 'Git credentials'],
            ['webhook', 'Webhook token'],
          ] as const).map(([value, label]) => <button key={value} type="button" disabled={templateSaving || isPending} aria-pressed={choice === value} className={cn('cursor-pointer select-text border-b-2 px-1 pb-2 text-sm font-medium transition-colors', choice === value ? 'border-primary text-primary' : 'border-transparent text-text-muted hover:text-text')} onClick={() => setChoice(value)}>{label}</button>)}
        </div>
      </Sheet>
      <div hidden={choice !== 'git' && choice !== 'webhook'}>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <Sheet as="section" className="p-5 sm:p-6"><h2 className="mb-4 font-display text-xl font-medium text-text">{(choice === 'git' || choice === 'webhook') && templateLabels[choice]}</h2>{(['git', 'webhook'] as const).map((item) => <div key={item} hidden={choice !== item}><SecretTemplateForm template={item} cluster={cluster} namespace={namespace} onSavingChange={setTemplateSaving} onCreated={(name) => navigate(`/secrets/${namespace}/${name}`)} onCancel={() => setChoice('generic')} /></div>)}</Sheet>
        <Sheet as="aside" className="p-4 lg:sticky lg:top-4"><AsideFacts className="[&_dl>div]:flex-col [&_dl>div]:items-start [&_dl>div]:gap-1 [&_dd]:max-w-full [&_dd]:whitespace-normal [&_dd]:break-words" title="Details" facts={[
          ['Namespace', namespace],
          ['Type', choice === 'git' ? 'kubernetes.io/basic-auth' : 'Opaque'],
          ['Secret data keys', choice === 'git' ? '2' : '1'],
        ]} note="Values are sent to the cluster and stored as a Kubernetes Secret. Passwords and tokens are masked." /></Sheet>
      </div>
      </div>
      {(['generic', 'imagePull'] as const).map((kind) => <div key={kind} hidden={choice !== kind}>{kind === 'imagePull' && createdRegistry ? <Sheet as="section" className="space-y-4 p-5" role="status">
        <p className="text-sm text-text">Secret {createdRegistry.name} was created, with warnings.</p>
        <WarningBanner warnings={createdRegistry.warnings} />
        <div className="flex justify-end"><Button type="button" onClick={() => navigate(`/secrets/${namespace}/${createdRegistry.name}`)}>Continue</Button></div>
      </Sheet> : <SecretForm
        initialValues={{ name: '', kind, data: [], registry: emptyRegistry }}
        hideKindSelector
        onSubmit={handleSubmit}
        isLoading={isPending}
        error={error && variables?.req.type === (kind === 'imagePull' ? DOCKER_CONFIG_JSON_TYPE : 'Opaque') ? error.message : undefined}
        submitLabel="Create Secret"
        namespace={namespace}
        onCancel={() => navigate('/secrets')}
      />}</div>)}
    </div>
  );
};
