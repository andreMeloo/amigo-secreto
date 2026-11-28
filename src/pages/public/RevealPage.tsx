import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { CalendarDays, Hand, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { getRevealLanding, revealResults, type RevealLanding, type RevealResponse, type RevealResultItem } from '../../lib/api';
import { formatEventDate } from '../../lib/datetime';
import { formatValueRange } from '../../lib/money';
import { errorMessage } from '../../lib/errors';
import { PublicShell } from '../../components/layout/layouts';
import { Button } from '../../components/ui/Button';
import { Alert, Card, Spinner } from '../../components/ui/primitives';
import { GiftBox } from '../../components/icons/GiftBox';
import { CategoryBadgeIcon, CategoryIcon } from '../../components/icons/CategoryIcon';
import { Confetti } from '../../components/icons/Confetti';
import { InvalidLinkView } from './InvalidLinkView';

type OkLanding = Extract<RevealLanding, { status: 'ok' }>;
type OkReveal = Extract<RevealResponse, { status: 'ok' }>;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * Participant secret link.
 *
 * 1. On load, only the landing data is requested (event, name, categories).
 *    No result is present in the HTML, in the initial state or in that
 *    network response, and opening the page does NOT count as a revelation.
 * 2. Only after the explicit tap on "Revelar meu sorteio" the results are
 *    requested; the backend validates the token and records the revelation.
 * 3. When the landing says this participant ALREADY revealed before, the
 *    results are loaded right away, without the gift animation or confetti
 *    (the first-revelation timestamp is never changed by revisits).
 */
export function RevealPage() {
  const { token = '' } = useParams();
  const [landing, setLanding] = useState<RevealLanding | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [opening, setOpening] = useState(false);
  const [result, setResult] = useState<OkReveal | null>(null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [failedStatus, setFailedStatus] = useState<'invalid' | 'revoked' | 'rate_limited' | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const autoRevealTried = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLanding(null);
    setLoadError(null);
    setResult(null);
    autoRevealTried.current = false;
    getRevealLanding(token)
      .then((data) => active && setLanding(data))
      .catch((err) => active && setLoadError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (result) resultsRef.current?.focus();
  }, [result]);

  // Revisit: whoever already revealed goes straight to the results.
  const alreadyRevealed = landing?.status === 'ok' && landing.has_revealed;
  useEffect(() => {
    if (alreadyRevealed && !autoRevealTried.current) {
      autoRevealTried.current = true;
      void reveal(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alreadyRevealed]);

  async function reveal(animated: boolean) {
    setRevealing(true);
    setRevealError(null);
    try {
      const response = await revealResults(token);
      if (response.status !== 'ok') {
        if (response.status === 'rate_limited') setRevealError('Muitas tentativas. Aguarde um minuto e tente de novo.');
        else setFailedStatus(response.status);
        return;
      }
      if (animated) {
        setOpening(true);
        await new Promise((r) => setTimeout(r, prefersReducedMotion() ? 0 : 750));
      }
      setCelebrate(animated);
      setResult(response);
    } catch (err) {
      setRevealError(errorMessage(err));
    } finally {
      setRevealing(false);
      setOpening(false);
    }
  }

  if (loadError) {
    return (
      <PublicShell>
        <div className="my-auto space-y-4">
          <Alert tone="berry" title="Não foi possível carregar">
            {loadError}
          </Alert>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Tentar novamente
          </Button>
        </div>
      </PublicShell>
    );
  }

  if (!landing) {
    return (
      <PublicShell>
        <div className="my-auto">
          <Spinner label="Abrindo seu presente…" />
        </div>
      </PublicShell>
    );
  }

  if (landing.status !== 'ok' || failedStatus) {
    return <InvalidLinkView status={failedStatus ?? (landing.status as 'invalid' | 'revoked' | 'rate_limited')} />;
  }

  if (result) return <ResultsView landing={landing} result={result} celebrate={celebrate} containerRef={resultsRef} />;

  if (landing.has_revealed && !revealError) {
    return (
      <PublicShell>
        <div className="my-auto">
          <Spinner label="Abrindo seu resultado…" />
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <WelcomeView landing={landing} onReveal={() => void reveal(!landing.has_revealed)} revealing={revealing} opening={opening} error={revealError} />
    </PublicShell>
  );
}

function WelcomeView({
  landing,
  onReveal,
  revealing,
  opening,
  error,
}: {
  landing: OkLanding;
  onReveal: () => void;
  revealing: boolean;
  opening: boolean;
  error: string | null;
}) {
  const { event, participant, categories, has_revealed } = landing;
  return (
    <div className="flex flex-1 flex-col items-center text-center">
      <p className="mt-2 rounded-full bg-white/80 px-3 py-1 text-sm font-bold text-berry-700 shadow-soft">{event.name}</p>
      <h1 className="mt-6 text-4xl font-black tracking-tight">Olá, {participant.name}!</h1>
      <p className="mt-2 text-lg text-ink-soft">
        {has_revealed ? 'Quer ver de novo quem você tirou?' : 'Seu amigo secreto está esperando por você!'}
      </p>

      <button
        type="button"
        onClick={onReveal}
        disabled={revealing}
        className="group my-6 rounded-full focus-visible:outline-offset-8"
        aria-label="Abrir o presente e revelar meu sorteio"
      >
        <GiftBox open={opening} wiggle={!revealing} className="h-56 w-56 drop-shadow-xl transition-transform group-hover:scale-105 group-active:scale-95" />
      </button>

      <p className="flex items-center gap-2 text-ink-soft">
        <Hand className="size-5" aria-hidden /> Toque no presente para descobrir quem você tirou.
      </p>

      <div className="mt-6 w-full space-y-3">
        <div className="flex flex-wrap justify-center gap-2">
          {categories.map((c, i) => (
            <span key={c.name} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm font-bold shadow-soft">
              <CategoryBadgeIcon icon={c.icon} index={i} />
              {c.name}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4" aria-hidden /> {formatEventDate(event.event_date, event.event_time, true)}
          </span>
          {event.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden /> {event.location}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-4 w-full text-left">
          <Alert tone="berry">{error}</Alert>
        </div>
      )}

      <div className="mt-auto w-full pt-8">
        <Button size="lg" className="w-full text-xl" onClick={onReveal} loading={revealing} icon={<Sparkles className="size-6" aria-hidden />}>
          Revelar meu sorteio
        </Button>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-ink-muted">
          <ShieldCheck className="size-3.5" aria-hidden /> Este link é só seu. Não encaminhe para ninguém.
        </p>
      </div>
    </div>
  );
}

function ResultsView({
  landing,
  result,
  celebrate,
  containerRef,
}: {
  landing: OkLanding;
  result: OkReveal;
  celebrate: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <PublicShell>
      {celebrate && <Confetti fire />}
      <div ref={containerRef} tabIndex={-1} className="space-y-5 focus:outline-none" aria-live="polite">
        <div className={`text-center ${celebrate ? 'animate-fade-up' : ''}`}>
          <p className="text-sm font-bold text-berry-700">{landing.event.name}</p>
          <h1 className="mt-1 text-3xl font-black">
            {celebrate ? `Surpresa revelada, ${result.participant.name}! 🎉` : `Seu resultado, ${result.participant.name}`}
          </h1>
        </div>

        {result.results.map((item, i) => (
          <ResultCard key={item.category} item={item} index={i} animated={celebrate} />
        ))}

        <Card className="bg-gold-100 text-center ring-gold-200">
          <p className="text-lg font-extrabold text-gold-800">🤫 Agora é só guardar o segredo até o dia da confraternização!</p>
        </Card>

        {result.event.instructions && (
          <Card>
            <h2 className="mb-1 font-extrabold">Recado do organizador</h2>
            <p className="whitespace-pre-wrap text-ink-soft">{result.event.instructions}</p>
          </Card>
        )}

        <p className="text-center text-sm text-ink-soft">
          {formatEventDate(result.event.event_date, result.event.event_time, true)}
          {result.event.location ? ` · ${result.event.location}` : ''}
        </p>
        <p className="text-center text-xs text-ink-muted">Você pode abrir este mesmo link de novo sempre que quiser rever o resultado.</p>
      </div>
    </PublicShell>
  );
}

function ResultCard({ item, index, animated }: { item: RevealResultItem; index: number; animated: boolean }) {
  const range = formatValueRange(item.min_value, item.max_value);
  return (
    <Card
      className={`space-y-4 p-6 ${animated ? 'animate-pop-in' : ''}`}
      style={animated ? { animationDelay: `${index * 150}ms` } : undefined}
    >
      <div className="flex items-center gap-3">
        <CategoryBadgeIcon icon={item.icon} index={index} large />
        <h2 className="text-xl font-extrabold">{item.category}</h2>
      </div>
      <div className="rounded-2xl bg-berry-50 p-4 text-center">
        <p className="text-sm font-bold uppercase tracking-wide text-berry-700">Você tirou</p>
        <p className="text-3xl font-black text-ink">{item.recipient.name}</p>
        {item.recipient.name !== item.recipient.full_name && <p className="text-sm text-ink-soft">{item.recipient.full_name}</p>}
      </div>
      {item.fields.length > 0 && (
        <dl className="space-y-2">
          {item.fields.map((f) => (
            <div key={f.label} className="rounded-xl bg-cream-50 px-3 py-2">
              <dt className="text-xs font-bold uppercase tracking-wide text-ink-soft">{f.label}</dt>
              <dd className="whitespace-pre-wrap font-semibold">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {(range || item.instructions) && (
        <div className="space-y-1 text-sm text-ink-soft">
          {range && (
            <p className="flex items-center gap-1.5">
              <CategoryIcon icon="gift" className="size-4" /> Valor sugerido: <strong className="text-ink">{range}</strong>
            </p>
          )}
          {item.instructions && <p className="whitespace-pre-wrap">{item.instructions}</p>}
        </div>
      )}
    </Card>
  );
}
