import React from 'react';

interface MigratedObjectsProps {
  copiedSecrets?: string[];
  copiedConfigMaps?: string[];
  reusedSecrets?: string[];
  reusedConfigMaps?: string[];
}

const Line: React.FC<{ label: string; names?: string[] }> = ({ label, names }) =>
  names && names.length > 0 ? (
    <div className="text-sm">
      <span className="text-text-secondary">{label}:</span>{' '}
      <span className="font-mono text-text">{names.join(', ')}</span>
    </div>
  ) : null;

/**
 * The bound Secrets and ConfigMaps a migration created on the target, and those it found
 * there already (managed, same content) and used as they are.
 */
export const MigratedObjects: React.FC<MigratedObjectsProps> = ({
  copiedSecrets, copiedConfigMaps, reusedSecrets, reusedConfigMaps,
}) => (
  <>
    <Line label="Copied Secrets" names={copiedSecrets} />
    <Line label="Copied ConfigMaps" names={copiedConfigMaps} />
    <Line label="Reused Secrets (already on target)" names={reusedSecrets} />
    <Line label="Reused ConfigMaps (already on target)" names={reusedConfigMaps} />
  </>
);
