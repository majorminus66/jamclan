import { lazy, Suspense, useLayoutEffect } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AccountModal } from './components/AccountModal';
import { AuthModal } from './components/AuthModal';
import { Header } from './components/Header';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { PageLoading } from './components/PageStates';
import { HomePage } from './pages/HomePage';

// Secondary routes load on demand so the landing page ships a smaller bundle.
const ClansPage = lazy(() => import('./pages/ClansPage').then((m) => ({ default: m.ClansPage })));
const ClanDetailPage = lazy(() =>
  import('./pages/ClanDetailPage').then((m) => ({ default: m.ClanDetailPage }))
);
const LeaguePage = lazy(() => import('./pages/LeaguePage').then((m) => ({ default: m.LeaguePage })));
const RoundPage = lazy(() => import('./pages/RoundPage').then((m) => ({ default: m.RoundPage })));

/** A new route starts at the top, so a short loading card never hides under the sticky nav. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <HashRouter>
          <div className="app-shell">
            <ScrollToTop />
            <Header />
            <Suspense fallback={<PageLoading label="Loading..." />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/clans" element={<ClansPage />} />
                <Route path="/clan/:clanId" element={<ClanDetailPage />} />
                <Route path="/league/:leagueId" element={<LeaguePage />} />
                <Route path="/league/:leagueId/round/:roundId" element={<RoundPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            <AuthModal />
            <AccountModal />
          </div>
        </HashRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
