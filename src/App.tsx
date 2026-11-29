import React, { Suspense, useEffect, useLayoutEffect } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { prewarmLandscape } from '@/components/landscape/InkLandscape';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { NamespaceProvider } from '@/context/NamespaceContext';
import { useAuthStore } from '@/store/auth';
import { useThemeStore } from '@/store/theme';
import { page, prefetchPages } from '@/lib/lazyPage';

// Every page is its own chunk; the first one shown is the only one on the critical path,
// and the rest are fetched once the browser is idle so later navigation never waits.
const LoginPage = page(() => import('@/pages/LoginPage'), 'LoginPage');
const CappListPage = page(() => import('@/pages/CappListPage'), 'CappListPage');
const CreateCappPage = page(() => import('@/pages/CreateCappPage'), 'CreateCappPage');
const EditCappPage = page(() => import('@/pages/EditCappPage'), 'EditCappPage');
const CappRevisionsPage = page(() => import('@/pages/CappRevisionsPage'), 'CappRevisionsPage');
const CappDetailPage = page(() => import('@/pages/CappDetailPage'), 'CappDetailPage');
const ConfigMapListPage = page(() => import('@/pages/ConfigMapListPage'), 'ConfigMapListPage');
const ConfigMapDetailPage = page(() => import('@/pages/ConfigMapDetailPage'), 'ConfigMapDetailPage');
const CreateConfigMapPage = page(() => import('@/pages/CreateConfigMapPage'), 'CreateConfigMapPage');
const EditConfigMapPage = page(() => import('@/pages/EditConfigMapPage'), 'EditConfigMapPage');
const SecretListPage = page(() => import('@/pages/SecretListPage'), 'SecretListPage');
const SecretDetailPage = page(() => import('@/pages/SecretDetailPage'), 'SecretDetailPage');
const CreateSecretPage = page(() => import('@/pages/CreateSecretPage'), 'CreateSecretPage');
const EditSecretPage = page(() => import('@/pages/EditSecretPage'), 'EditSecretPage');
const FunctionListPage = page(() => import('@/pages/FunctionListPage'), 'FunctionListPage');
const FunctionDetailPage = page(() => import('@/pages/FunctionDetailPage'), 'FunctionDetailPage');
const CreateFunctionPage = page(() => import('@/pages/CreateFunctionPage'), 'CreateFunctionPage');
const EditFunctionPage = page(() => import('@/pages/EditFunctionPage'), 'EditFunctionPage');
const PoolListPage = page(() => import('@/pages/PoolListPage'), 'PoolListPage');
const PoolDetailPage = page(() => import('@/pages/PoolDetailPage'), 'PoolDetailPage');
const CreatePoolPage = page(() => import('@/pages/CreatePoolPage'), 'CreatePoolPage');
const EditPoolPage = page(() => import('@/pages/EditPoolPage'), 'EditPoolPage');

// Animation features are fetched after first paint; `m` components render statically until then.
const loadMotionFeatures = () => import('@/lib/motionFeatures').then((mod) => mod.default);

const ProtectedLayout: React.FC = () => {
  const { isAuthenticated } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return (
    <NamespaceProvider>
      <AppShell />
    </NamespaceProvider>
  );
};

const App: React.FC = () => {
  const dark = useThemeStore((s) => s.dark);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Only schedules async work; no DOM reads/writes, so it must not block paint.
  useEffect(() => {
    prewarmLandscape();
    prefetchPages();
  }, []);

  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Suspense fallback={null}><LoginPage /></Suspense>} />
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<Navigate to="/capps" replace />} />
          <Route path="/capps" element={<CappListPage />} />
          <Route path="/capps/new" element={<CreateCappPage />} />
          <Route path="/capps/:namespace/:name" element={<CappDetailPage />} />
          <Route path="/capps/:namespace/:name/edit" element={<EditCappPage />} />
          <Route path="/capps/:namespace/:name/revisions" element={<CappRevisionsPage />} />
          <Route path="/functions" element={<FunctionListPage />} />
          <Route path="/functions/new" element={<CreateFunctionPage />} />
          <Route path="/functions/:namespace/:name" element={<FunctionDetailPage />} />
          <Route path="/functions/:namespace/:name/edit" element={<EditFunctionPage />} />
          <Route path="/pools" element={<PoolListPage />} />
          <Route path="/pools/new" element={<CreatePoolPage />} />
          <Route path="/pools/:namespace/:name" element={<PoolDetailPage />} />
          <Route path="/pools/:namespace/:name/edit" element={<EditPoolPage />} />
          <Route path="/configmaps" element={<ConfigMapListPage />} />
          <Route path="/configmaps/new" element={<CreateConfigMapPage />} />
          <Route path="/configmaps/:namespace/:name" element={<ConfigMapDetailPage />} />
          <Route path="/configmaps/:namespace/:name/edit" element={<EditConfigMapPage />} />
          <Route path="/secrets" element={<SecretListPage />} />
          <Route path="/secrets/new" element={<CreateSecretPage />} />
          <Route path="/secrets/:namespace/:name" element={<SecretDetailPage />} />
          <Route path="/secrets/:namespace/:name/edit" element={<EditSecretPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
    </MotionConfig>
    </LazyMotion>
  );
};

export default App;
