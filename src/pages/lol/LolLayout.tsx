import { Link, NavLink, Outlet } from 'react-router';
import { Ban, Gift, History, LogOut, Trophy, Users } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useModulesQuery } from '../../hooks/lolQueries';
import { LolLogo } from './LolLogo';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';

const NAV = [
  { to: '/lol', label: 'Campeonatos', icon: Trophy, end: true },
  { to: '/lol/players', label: 'Jogadores', icon: Users },
  { to: '/lol/restrictions', label: 'Restrições', icon: Ban },
  { to: '/lol/history', label: 'Histórico', icon: History },
];

export function LolLayout() {
  const { user, signOut } = useAuth();
  const modules = useModulesQuery();
  const hasGift = modules.data?.includes('gift_exchange');
  useDocumentTitle('Campeonatos de LoL');
  return (
    <div className="min-h-dvh festive-bg">
      <header className="sticky top-0 z-30 border-b border-cream-200 bg-cream-100/90 backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/lol" className="rounded-xl" aria-label="Ir para os campeonatos">
            <LolLogo />
          </Link>
          <div className="flex items-center gap-1">
            {hasGift && (
              <Link
                to="/events"
                className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream-200 hover:text-ink"
              >
                <Gift className="size-4" aria-hidden />
                <span className="hidden sm:inline">Amigo secreto</span>
              </Link>
            )}
            <span className="hidden max-w-[200px] truncate text-sm text-ink-soft md:inline" title={user?.email ?? ''}>
              {user?.email}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream-200 hover:text-ink"
            >
              <LogOut className="size-4" aria-hidden />
              Sair
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-4">
        <nav aria-label="Áreas do módulo" className="-mx-4 mb-6 overflow-x-auto px-4">
          <ul className="flex min-w-max gap-1">
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
                      isActive ? 'bg-sky-600 text-white' : 'text-ink-soft hover:bg-cream-200 hover:text-ink'
                    }`
                  }
                >
                  <item.icon className="size-4" aria-hidden />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <Outlet />
      </main>
    </div>
  );
}
