import React, { Suspense, lazy } from 'react';
import { CircleNotchIcon } from '@phosphor-icons/react';
import type { YamlDiffProps, YamlEditorProps } from './codemirror';

/**
 * Lazy YAML editors, themed with the ink palettes. The editor chunk is fetched the
 * first time one of these mounts, so pages without an editor never download or parse it.
 */
const load = () => import('./codemirror');

const LazyEditor = lazy(() => load().then((m) => ({ default: m.YamlEditor })));
const LazyDiff = lazy(() => load().then((m) => ({ default: m.YamlDiff })));

const Fallback: React.FC<{ height: string }> = ({ height }) => (
  <div className="flex items-center justify-center text-text-muted" style={{ height }}>
    <CircleNotchIcon size={18} className="animate-spin" />
  </div>
);

export const CodeEditor: React.FC<YamlEditorProps> = (props) => (
  <Suspense fallback={<Fallback height={props.height} />}>
    <LazyEditor {...props} />
  </Suspense>
);

export const CodeDiffEditor: React.FC<YamlDiffProps> = (props) => (
  <Suspense fallback={<Fallback height={props.height} />}>
    <LazyDiff {...props} />
  </Suspense>
);
