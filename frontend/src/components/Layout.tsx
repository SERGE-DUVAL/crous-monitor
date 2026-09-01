import { Link, useLocation } from 'react-router-dom';
import { Home, Settings as SettingsIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export default function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-bold text-blue-700">
            <span className="text-xl">🏠</span>
            CROUS Monitor
          </Link>
          <nav className="flex items-center gap-1 text-sm">
            <Link
              to="/"
              className={`flex items-center gap-1 rounded px-3 py-1.5 ${
                pathname === '/' ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <Home className="h-4 w-4" />
              Dashboard
            </Link>
            <Link
              to="/settings"
              className={`flex items-center gap-1 rounded px-3 py-1.5 ${
                pathname === '/settings'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <SettingsIcon className="h-4 w-4" />
              Paramètres
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 py-8 text-center text-xs text-gray-400">
        Données issues de l&apos;API publique officielle du CROUS · usage personnel
      </footer>
    </div>
  );
}
