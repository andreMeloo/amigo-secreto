import { Link } from 'react-router';
import { CalendarDays, ChevronRight, Plus, Trophy, Users } from 'lucide-react';
import { useSeasonsQuery, useTournamentsQuery } from '../../hooks/lolQueries';
import { buttonClasses } from '../../components/ui/Button';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { FORMAT_LABELS, STATUS_LABELS, STATUS_TONES } from '../../lib/lol/labels';
import { formatEventDate } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';

export function TournamentsPage() {
  const { data, isLoading, error } = useTournamentsQuery();
  const seasons = useSeasonsQuery();
  const seasonName = (id: string | null) => seasons.data?.find((s) => s.id === id)?.name;

  return (
    <>
      <PageHeader
        title="Campeonatos"
        description="Monte times balanceados, gere a tabela ou o chaveamento e lance os resultados."
        actions={
          <Link to="/lol/tournaments/new" className={buttonClasses('primary')}>
            <Plus className="size-5" aria-hidden /> Novo campeonato
          </Link>
        }
      />
      {isLoading && <Spinner label="Carregando campeonatos…" />}
      {error && <Alert tone="berry">{errorMessage(error)}</Alert>}
      {data && data.length === 0 && (
        <EmptyState
          icon={<Trophy className="size-8" aria-hidden />}
          title="Nenhum campeonato ainda"
          description="Comece cadastrando os jogadores com elo e rotas. Depois crie o campeonato e sorteie os times."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/lol/players" className={buttonClasses('secondary')}>
                <Users className="size-5" aria-hidden /> Cadastrar jogadores
              </Link>
              <Link to="/lol/tournaments/new" className={buttonClasses('primary')}>
                <Plus className="size-5" aria-hidden /> Criar campeonato
              </Link>
            </div>
          }
        />
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {data?.map((t) => (
          <li key={t.id}>
            <Link to={`/lol/tournaments/${t.id}`} className="block rounded-[var(--radius-card)]">
              <Card className="flex items-center gap-4 transition hover:ring-gold-400">
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sky-50 text-sky-600">
                  <Trophy className="size-6" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-extrabold">{t.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
                    <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
                    <span>{FORMAT_LABELS[t.format]}</span>
                    <span>· {t.team_count} times</span>
                    {t.starts_on && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3.5" aria-hidden /> {formatEventDate(t.starts_on)}
                      </span>
                    )}
                    {seasonName(t.season_id) && <Badge tone="muted">{seasonName(t.season_id)}</Badge>}
                  </div>
                </div>
                <ChevronRight className="size-5 text-ink-muted" aria-hidden />
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
