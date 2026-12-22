import React, { Suspense, useEffect, useLayoutEffect } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { prewarmLandscape } from '@/components/landscape/InkLandscape';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { NamespaceProvider } from '@/context/NamespaceContext';
import { useAuthStore } from '@/store/auth';
import { useThemeStore } from '@/store/theme';
import { page, prefetchPages } from '@/lib/lazyPage';
import { getStudioUrl } from '@/lib/config';
import { loginPathFor } from '@/lib/returnTo';

// Every page is its own chunk; the first one shown is the only one on the critical path,
// and the rest are fetched once the browser is idle so later navigation never waits.
const LoginPage = page(() => import('@/pages/LoginPage'), 'LoginPage');
const CappListPage = page(() => import('@/pages/CappListPage'), 'CappListPage');
const CreateCappPage = page(() => import('@/pages/CreateCappPage'), 'CreateCappPage');
const EditCappPage = page(() => import('@/pages/EditCappPage'), 'EditCappPage');
const CappRevisionsPage = page(() => import('@/pages/CappRevisionsPage'), 'CappRevisionsPage');
const CappDetailPage = page(() => import('@/pages/CappDetailPage'), 'CappDetailPage');
const ImageBuildListPage = page(() => import('@/pages/ImageBuildPages'), 'ImageBuildListPage');
const ImageBuildDetailPage = page(() => import('@/pages/ImageBuildPages'), 'ImageBuildDetailPage');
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
// Studio (RCS Studio, the app builder): shown when the console has a studio URL.
const StudioHomePage = page(() => import('@/studio/pages/StudioHomePage'), 'StudioHomePage');
const StudioAppPage = page(() => import('@/studio/pages/StudioAppPage'), 'StudioAppPage');
const StudioSessionPage = page(() => import('@/studio/pages/StudioSessionPage'), 'StudioSessionPage');
const AppLoginPage = page(() => import('@/studio/pages/AppLoginPage'), 'AppLoginPage');

// Animation features are fetched after first paint; `m` components render statically until then.
const loadMotionFeatures = () => import('@/lib/motionFeatures').then((mod) => mod.default);

const ProtectedLayout: React.FC = () => {
  const { isAuthenticated } = useAuthStore();
  const location = useLocation();

  if (!isAuthenticated) {
    // Back here after logging in.
    return <Navigate to={loginPathFor(location.pathname + location.search)} replace />;
  }

  return (
    <NamespaceProvider>
      <AppShell />
    </NamespaceProvider>
  );
};

const App: React.FC = () => {
  const dark = useThemeStore((s) => s.dark);
  const studio = getStudioUrl() !== '';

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
        {/* Published studio apps send their logged-out users here (no app shell). */}
        {studio && <Route path="/app-login" element={<Suspense fallback={null}><AppLoginPage /></Suspense>} />}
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
          <Route path="/imagebuilds" element={<ImageBuildListPage />} />
          <Route path="/imagebuilds/:namespace/:name" element={<ImageBuildDetailPage />} />
          <Route path="/configmaps" element={<ConfigMapListPage />} />
          <Route path="/configmaps/new" element={<CreateConfigMapPage />} />
          <Route path="/configmaps/:namespace/:name" element={<ConfigMapDetailPage />} />
          <Route path="/configmaps/:namespace/:name/edit" element={<EditConfigMapPage />} />
          <Route path="/secrets" element={<SecretListPage />} />
          <Route path="/secrets/new" element={<CreateSecretPage />} />
          <Route path="/secrets/:namespace/:name" element={<SecretDetailPage />} />
          <Route path="/secrets/:namespace/:name/edit" element={<EditSecretPage />} />
          {studio && (
            <>
              <Route path="/studio" element={<StudioHomePage />} />
              <Route path="/studio/apps/:namespace/:app" element={<StudioAppPage />} />
              <Route path="/studio/sessions/:id" element={<StudioSessionPage />} />
            </>
          )}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
    </MotionConfig>
    </LazyMotion>
  );
};

export default App;
