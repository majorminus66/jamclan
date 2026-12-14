import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthModal } from './components/AuthModal';
import { Header } from './components/Header';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { HomePage } from './pages/HomePage';
import { GroupsPage } from './pages/GroupsPage';
import { GroupDetailPage } from './pages/GroupDetailPage';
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
              <Route path="/groups" element={<GroupsPage />} />
              <Route path="/group/:groupId" element={<GroupDetailPage />} />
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
