import { Link, Navigate, Outlet } from 'react-router';
import { Gift, LogOut, ShieldAlert, Trophy } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useModulesQuery } from '../../hooks/lolQueries';
import type { ModuleName } from '../../lib/lol/types';
import { errorMessage } from '../../lib/errors';
import { Alert, Card, Spinner } from '../ui/primitives';
import { Button } from '../ui/Button';
import { PublicShell } from './layouts';

export const MODULE_HOME: Record<ModuleName, string> = {
  gift_exchange: '/events',
  lol: '/lol',
};

/** Only lets through accounts with the given module (the database enforces it too). */
export function RequireModule({ module }: { module: ModuleName }) {
  const { data, isLoading, error } = useModulesQuery();
  if (isLoading) return <Spinner label="Verificando seu acesso…" />;
  if (error) return <Alert tone="berry">{errorMessage(error)}</Alert>;
  if (!data?.includes(module)) return <Navigate to="/" replace />;
  return <Outlet />;
}

/** "/" — sends each account to its area, or to the chooser when it has both. */
export function HomeRedirect() {
  const { data, isLoading, error } = useModulesQuery();
  if (isLoading) return <Spinner label="Verificando seu acesso…" />;
  if (error) return <Alert tone="berry">{errorMessage(error)}</Alert>;
  if (!data || data.length === 0) return <NoModulePage />;
  if (data.length === 1) return <Navigate to={MODULE_HOME[data[0]!]} replace />;
  return <ModuleChooserPage />;
}

function NoModulePage() {
  const { signOut, user } = useAuth();
  return (
    <PublicShell>
      <div className="my-auto space-y-4 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-gold-100 text-gold-800">
          <ShieldAlert className="size-8" aria-hidden />
        </div>
        <h1 className="text-2xl font-extrabold">Conta sem acesso liberado</h1>
        <p className="text-ink-soft">
          A conta <strong>{user?.email}</strong> ainda não tem nenhuma área liberada. Peça ao administrador para liberar o
          acesso (veja <code>docs/DEPLOYMENT.md</code>).
        </p>
        <Button variant="secondary" icon={<LogOut className="size-4" aria-hidden />} onClick={() => void signOut()}>
          Sair
        </Button>
      </div>
    </PublicShell>
  );
}

function ModuleChooserPage() {
  return (
    <PublicShell>
      <div className="my-auto space-y-4">
        <h1 className="text-center text-2xl font-extrabold">Para onde vamos?</h1>
        <Link to="/events" className="block rounded-[var(--radius-card)] focus-visible:outline-offset-4">
          <Card className="flex items-center gap-4 transition hover:ring-gold-400">
            <span className="grid size-12 place-items-center rounded-2xl bg-berry-500 text-white">
              <Gift className="size-6" aria-hidden />
            </span>
            <span>
              <span className="block text-lg font-extrabold">Amigo secreto</span>
              <span className="text-sm text-ink-soft">Eventos, brincadeiras e sorteios secretos</span>
            </span>
          </Card>
        </Link>
        <Link to="/lol" className="block rounded-[var(--radius-card)] focus-visible:outline-offset-4">
          <Card className="flex items-center gap-4 transition hover:ring-gold-400">
            <span className="grid size-12 place-items-center rounded-2xl bg-sky-600 text-white">
              <Trophy className="size-6" aria-hidden />
            </span>
            <span>
              <span className="block text-lg font-extrabold">Campeonatos de LoL</span>
              <span className="text-sm text-ink-soft">Times balanceados, tabela, partidas e chaves</span>
            </span>
          </Card>
        </Link>
      </div>
    </PublicShell>
  );
}
