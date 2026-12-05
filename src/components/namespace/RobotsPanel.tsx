import React, { useState } from 'react';
import { ArrowsClockwise, Plus, Robot as RobotIcon, Trash, Warning } from '@phosphor-icons/react';
import { BackendApiError, withRequestId } from '@/api/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/CopyButton';
import { Input } from '@/components/ui/input';
import { SimpleSelect } from '@/components/ui/select';
import { useCreateRobot, useDeleteRobot, useRobots, useRotateRobot } from '@/hooks/useRobots';
import { formatTimestamp, relativeTime } from '@/utils/time';
import { ROBOT_DESCRIPTION_MAX, type Robot, type RobotRole, type RobotWithToken } from '@/types/robot';

const DNS_1123_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DAY_MS = 86_400_000;

/**
 * A failed robot request in words the user can act on. The backend's message
 * already ends with the request ID; text that replaces it keeps the ID too.
 */
function robotError(error: unknown): string {
  if (error instanceof BackendApiError) {
    if (error.status === 403) return withRequestId('You need the editor role in this namespace to do that.', error.requestId);
    if (error.status === 404) return withRequestId('That robot no longer exists.', error.requestId);
    if (error.message) return error.message;
  }
  return 'The request failed. Please try again.';
}

function expiryLabel(robot: Robot): string {
  const days = Math.ceil((new Date(robot.expiresAt).getTime() - Date.now()) / DAY_MS);
  if (days <= 1) return 'expires within a day';
  return `expires in ${days}d`;
}

/** Shows a new token once. The token lives only in this component's state. */
const TokenReveal: React.FC<{ robot: RobotWithToken; rotated: boolean; onDone: () => void }> = ({ robot, rotated, onDone }) => (
  <div role="status" className="flex flex-col gap-2.5 rounded-lg border border-warning/40 bg-warning/5 p-3.5">
    <div className="flex items-start gap-2 text-sm text-text">
      <Warning size={16} weight="bold" className="mt-0.5 shrink-0 text-warning" />
      <p>
        {rotated ? 'New token for ' : 'Token for '}
        <span className="font-mono font-medium">{robot.name}</span>. Copy it into your CI secret store now: it
        will not be shown again.{rotated && ' The previous token no longer works.'}
      </p>
    </div>
    <div className="flex items-center gap-1 rounded border border-border bg-card px-2.5 py-1.5">
      <code className="min-w-0 flex-1 break-all font-mono text-xs text-text" data-testid="robot-token">{robot.token}</code>
      <CopyButton text={robot.token} className="shrink-0" />
    </div>
    <p className="text-xs text-text-muted">
      Use it as <code className="font-mono">CAPP_TOKEN</code> with <code className="font-mono">CAPP_SERVER</code>; no login is needed.
    </p>
    <div className="flex justify-end">
      <Button type="button" size="sm" onClick={onDone}>I have stored it</Button>
    </div>
  </div>
);

const CreateRobotForm: React.FC<{ namespace: string; onCreated: (robot: RobotWithToken) => void; onCancel: () => void }> = ({
  namespace, onCreated, onCancel,
}) => {
  const [name, setName] = useState('');
  const [role, setRole] = useState<RobotRole>('editor');
  const [ttlDays, setTtlDays] = useState('');
  const [description, setDescription] = useState('');
  const create = useCreateRobot(namespace);

  const nameError = name && !DNS_1123_LABEL.test(name)
    ? 'Lowercase letters, digits and "-", starting and ending with a letter or digit.'
    : name.length > 63 ? 'At most 63 characters.' : undefined;
  const ttl = ttlDays ? Number(ttlDays) : undefined;
  const ttlError = ttl !== undefined && (!Number.isInteger(ttl) || ttl < 1) ? 'A whole number of days, at least 1.' : undefined;
  const invalid = !name || Boolean(nameError) || Boolean(ttlError) || description.length > ROBOT_DESCRIPTION_MAX;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (invalid) return;
    try {
      const robot = await create.mutateAsync({
        name, role, ...(ttl ? { ttlDays: ttl } : {}), ...(description.trim() ? { description: description.trim() } : {}),
      });
      // Drop the response from the mutation cache: the token stays only in the reveal.
      create.reset();
      onCreated(robot);
    } catch {
      // shown below
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-background/40 p-3.5" aria-label="New robot">
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <Input label="Name" placeholder="deployer" value={name} onChange={(e) => setName(e.target.value.trim())} error={nameError} className="font-mono" autoFocus required />
        <SimpleSelect
          label="Role"
          value={role}
          onChange={(v) => setRole(v as RobotRole)}
          options={[{ value: 'editor', label: 'Editor' }, { value: 'viewer', label: 'Viewer' }]}
        />
      </div>
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Input label="Lifetime" placeholder="default" hint="days" type="number" min={1} value={ttlDays} onChange={(e) => setTtlDays(e.target.value)} error={ttlError} className="font-mono" />
        <Input
          label="Description"
          placeholder="github actions deploy"
          value={description}
          maxLength={ROBOT_DESCRIPTION_MAX}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      {create.isError && <p className="text-xs text-danger">{robotError(create.error)}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" loading={create.isPending} disabled={invalid}>Create robot</Button>
      </div>
    </form>
  );
};

const RobotRow: React.FC<{ robot: Robot; namespace: string; onRotated: (robot: RobotWithToken) => void }> = ({ robot, namespace, onRotated }) => {
  const [confirm, setConfirm] = useState<'rotate' | 'delete' | null>(null);
  const rotate = useRotateRobot(namespace);
  const remove = useDeleteRobot(namespace);
  const pending = rotate.isPending || remove.isPending;
  const error = rotate.error ?? remove.error;

  const run = async () => {
    try {
      if (confirm === 'rotate') {
        const rotated = await rotate.mutateAsync({ name: robot.name });
        rotate.reset();
        onRotated(rotated);
      } else if (confirm === 'delete') {
        await remove.mutateAsync(robot.name);
      }
      setConfirm(null);
    } catch {
      // shown below
    }
  };

  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex items-center gap-2">
        <RobotIcon size={15} className="shrink-0 text-text-muted" />
        <span className="min-w-0 truncate font-mono text-sm text-text">{robot.name}</span>
        <Badge variant={robot.role === 'editor' ? 'info' : 'secondary'}>{robot.role}</Badge>
        {robot.orphaned ? (
          <Badge variant="danger" title="The namespace was recreated after this robot was made. It grants nothing; delete it.">orphaned</Badge>
        ) : robot.expired ? (
          <Badge variant="warning" title={`Expired ${formatTimestamp(robot.expiresAt)}`}>expired</Badge>
        ) : (
          <span className="text-xs text-text-muted" title={formatTimestamp(robot.expiresAt)}>{expiryLabel(robot)}</span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {confirm ? (
            <>
              <span className="text-xs text-text-secondary">
                {confirm === 'rotate' ? 'The current token stops working.' : 'Revoke this robot?'}
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(null)} disabled={pending}>Cancel</Button>
              <Button type="button" variant={confirm === 'delete' ? 'danger' : 'outline'} size="sm" loading={pending} onClick={run}>
                {confirm === 'rotate' ? 'Rotate' : 'Delete'}
              </Button>
            </>
          ) : (
            <>
              {!robot.orphaned && (
                <Button type="button" variant="ghost" size="sm" icon={<ArrowsClockwise size={14} />} onClick={() => { rotate.reset(); remove.reset(); setConfirm('rotate'); }}>
                  Rotate
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" icon={<Trash size={14} />} aria-label={`Delete ${robot.name}`} onClick={() => { rotate.reset(); remove.reset(); setConfirm('delete'); }} />
            </>
          )}
        </div>
      </div>
      <p className="pl-[23px] text-xs text-text-muted">
        {robot.description && <span className="text-text-secondary">{robot.description} · </span>}
        by <span className="font-mono">{robot.createdBy || '—'}</span> · created <span title={formatTimestamp(robot.createdAt)}>{relativeTime(robot.createdAt)}</span>
      </p>
      {error && <p className="pl-[23px] text-xs text-danger">{robotError(error)}</p>}
    </li>
  );
};

/**
 * Robot tokens of one namespace: long-lived CI tokens with one role here.
 * Shown only when the backend serves the robot routes (see useRobots).
 */
export const RobotsPanel: React.FC<{ namespace: string }> = ({ namespace }) => {
  const robots = useRobots(namespace);
  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ robot: RobotWithToken; rotated: boolean } | null>(null);

  const items = robots.data?.items ?? [];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">
        Robots are tokens for CI pipelines. Each one has a single role in this namespace and nowhere else.
      </p>

      {revealed && <TokenReveal robot={revealed.robot} rotated={revealed.rotated} onDone={() => setRevealed(null)} />}

      {creating ? (
        <CreateRobotForm
          namespace={namespace}
          onCancel={() => setCreating(false)}
          onCreated={(robot) => { setCreating(false); setRevealed({ robot, rotated: false }); }}
        />
      ) : (
        !revealed && (
          <div>
            <Button type="button" variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setCreating(true)}>
              New robot
            </Button>
          </div>
        )
      )}

      {robots.isPending ? (
        <p className="text-xs text-text-muted">Loading robots…</p>
      ) : robots.isError ? (
        <p className="text-xs text-danger">{robotError(robots.error)}</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-text-muted">No robots yet.</p>
      ) : (
        <ul className="flex max-h-80 flex-col divide-y divide-border-subtle overflow-y-auto" aria-label="Robots">
          {items.map((robot) => (
            <RobotRow
              key={robot.name}
              robot={robot}
              namespace={namespace}
              onRotated={(rotated) => setRevealed({ robot: rotated, rotated: true })}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
