import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { Header } from './components/Header';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { HomePage } from './pages/HomePage';
import { ClansPage } from './pages/ClansPage';
import { ClanDetailPage } from './pages/ClanDetailPage';
import { LeaguePage } from './pages/LeaguePage';
import { RoundPage } from './pages/RoundPage';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <HashRouter>
          <div className="app-shell">
            <Header />
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/clans" element={<ClansPage />} />
              <Route path="/clan/:clanId" element={<ClanDetailPage />} />
              <Route path="/league/:leagueId" element={<LeaguePage />} />
              <Route path="/league/:leagueId/round/:roundId" element={<RoundPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <AuthModal />
          </div>
        </HashRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
