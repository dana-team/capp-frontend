export const NFS_VERSIONS = ['3', '4', '4.1', '4.2'] as const;
export type NFSVersion = (typeof NFS_VERSIONS)[number];
export const DEFAULT_NFS_VERSION: NFSVersion = '4';

/** Unquoted versions in YAML arrive as numbers. The form schema rejects unknown ones. */
export const toNfsVersion = (value: unknown): NFSVersion =>
  value === undefined || value === null || value === '' ? DEFAULT_NFS_VERSION : (String(value) as NFSVersion);
