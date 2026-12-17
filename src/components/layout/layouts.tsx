import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { Gift, LogOut, Trophy } from 'lucide-react';
import { useModulesQuery } from '../../hooks/lolQueries';
import { useAuth } from '../../hooks/useAuth';
import { Spinner } from '../ui/primitives';

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="grid size-9 place-items-center rounded-2xl bg-berry-500 text-white shadow-soft">
        <Gift className="size-5" aria-hidden />
      </span>
      {!compact && (
        <span className="text-lg font-extrabold leading-none tracking-tight">
          Amigo Secreto <span className="text-berry-600">da Família</span>
        </span>
      )}
    </span>
  );
}

export function RequireAuth() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Verificando sua sessão…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function AdminLayout() {
  const { user, signOut } = useAuth();
  const modules = useModulesQuery();
  return (
    <div className="min-h-dvh festive-bg">
      <header className="sticky top-0 z-30 print:hidden border-b border-cream-200 bg-cream-100/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/events" className="rounded-xl" aria-label="Ir para meus eventos">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            {modules.data?.includes('lol') && (
              <Link
                to="/lol"
                className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream-200 hover:text-ink"
              >
                <Trophy className="size-4" aria-hidden />
                <span className="hidden sm:inline">Campeonatos</span>
              </Link>
            )}
            <span className="hidden max-w-[220px] truncate text-sm text-ink-soft md:inline" title={user?.email ?? ''}>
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
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6">
        <Outlet />
      </main>
    </div>
  );
}

/** Layout for participant pages (mobile first, no admin chrome). */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh festive-bg">
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-10 pt-6">{children}</main>
    </div>
  );
}
