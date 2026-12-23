import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import Dashboard from './pages/Dashboard';
import HousingDetail from './pages/HousingDetail';
import Alerts from './pages/Alerts';
import Login from './pages/Login';
import Admin from './pages/Admin';

function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <p className="py-24 text-center text-gray-400">Chargement…</p>;
  if (!user) return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/connexion" element={<Login />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/" element={<RequireUser><Dashboard /></RequireUser>} />
          <Route path="/alertes" element={<RequireUser><Alerts /></RequireUser>} />
          <Route path="/logement/:id" element={<RequireUser><HousingDetail /></RequireUser>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
