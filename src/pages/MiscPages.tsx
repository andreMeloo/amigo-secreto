import { Link } from 'react-router';
import { Compass, Settings } from 'lucide-react';
import { PublicShell, Logo } from '../components/layout/layouts';
import { buttonClasses } from '../components/ui/Button';
import { Card } from '../components/ui/primitives';

export function NotFoundPage() {
  return (
    <PublicShell>
      <div className="my-auto flex flex-col items-center gap-4 text-center">
        <div className="grid size-20 place-items-center rounded-full bg-gold-100 text-gold-800">
          <Compass className="size-10" aria-hidden />
        </div>
        <h1 className="text-2xl font-extrabold">Página não encontrada</h1>
        <p className="text-ink-soft">
          O endereço pode estar incompleto. Se você recebeu um link pelo WhatsApp, confira se ele foi copiado inteiro.
        </p>
        <Link to="/events" className={buttonClasses('secondary')}>
          Ir para o início
        </Link>
      </div>
    </PublicShell>
  );
}

export function SetupRequiredPage() {
  return (
    <PublicShell>
      <div className="my-auto space-y-6">
        <Logo />
        <Card className="space-y-3">
          <div className="flex items-center gap-2 text-gold-800">
            <Settings className="size-5" aria-hidden />
            <h1 className="text-xl font-extrabold text-ink">Configuração necessária</h1>
          </div>
          <p className="text-ink-soft">
            A aplicação ainda não foi conectada ao Supabase. Defina as variáveis <code>VITE_SUPABASE_URL</code> e{' '}
            <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> (veja o arquivo <code>.env.example</code> e o guia{' '}
            <code>docs/DEPLOYMENT.md</code>).
          </p>
        </Card>
      </div>
    </PublicShell>
  );
}
