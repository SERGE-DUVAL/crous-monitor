import { Link, NavLink } from 'react-router-dom';
import { Bell, Home, LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '../hooks/useAuth';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-1.5 rounded-md px-3 py-1.5 ${
    isActive ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'
  }`;

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-bold text-blue-700">
            <img src="/favicon.svg" alt="" className="h-6 w-6" />
            CROUS Monitor
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <NavLink to="/" end className={navClass}>
              <Home className="h-4 w-4" />
              Logements
            </NavLink>
            <NavLink to="/alertes" className={navClass}>
              <Bell className="h-4 w-4" />
              Mes alertes
            </NavLink>
            {user && (
              <button
                type="button"
                onClick={() => void logout()}
                className="ml-1 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-gray-500 hover:bg-gray-100"
                title={user.phone}
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Déconnexion</span>
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 py-8 text-center text-xs text-gray-400">
        Données issues du site officiel trouverunlogement.lescrous.fr · réservation uniquement sur le site du CROUS
      </footer>
    </div>
  );
}
