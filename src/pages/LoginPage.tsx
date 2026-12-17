import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { PublicShell, Logo } from '../components/layout/layouts';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/form';
import { Alert, Card } from '../components/ui/primitives';
import { LolLogo } from './lol/LolLogo';
import { GiftBox } from '../components/icons/GiftBox';
import { errorMessage } from '../lib/errors';

export function LoginPage() {
  const { session, signIn, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const isLol = from.startsWith('/lol');
  if (!loading && session) return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicShell>
      <div className="my-auto space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          {isLol ? (
            <LolLogo />
          ) : (
            <>
              <GiftBox wiggle className="h-32 w-32" />
              <Logo />
            </>
          )}
          <p className="text-ink-soft">Área do organizador</p>
        </div>
        <Card className="p-6">
          <form className="space-y-4" onSubmit={onSubmit} noValidate>
            <h1 className="text-xl font-extrabold">Entrar</h1>
            {error && <Alert tone="berry">{error}</Alert>}
            <TextField
              label="E-mail"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <TextField
              label="Senha"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <Button type="submit" size="lg" className="w-full" loading={submitting} disabled={!email || !password}>
              Entrar
            </Button>
          </form>
        </Card>
        {!isLol && (
        <p className="flex items-start justify-center gap-2 text-center text-sm text-ink-soft">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          Participantes não precisam de conta: cada um recebe um link exclusivo pelo WhatsApp.
        </p>
        )}
      </div>
    </PublicShell>
  );
}
