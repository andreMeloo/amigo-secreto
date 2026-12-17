import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, LayoutDashboard, ListOrdered, Pencil, Swords, UserCheck, Users } from 'lucide-react';
import { lolKeys, usePlayersQuery, useRestrictionsQuery, useTournamentBundleQuery } from '../../hooks/lolQueries';
import type { TournamentBundle } from '../../lib/lol/api';
import type { LolPlayerRow, LolRestrictionRow } from '../../lib/lol/types';
import { FORMAT_LABELS, STATUS_LABELS, STATUS_TONES } from '../../lib/lol/labels';
import { formatEventDate } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { buttonClasses } from '../../components/ui/Button';
import { Alert, Badge, Spinner } from '../../components/ui/primitives';

export interface TournamentContext extends TournamentBundle {
  players: LolPlayerRow[];
  playerById: Map<string, LolPlayerRow>;
  restrictions: LolRestrictionRow[];
  teamName: (id: string | null) => string;
  /** Refetches the tournament (and the list, whose status may change). */
  refresh: () => Promise<void>;
}

export function useTournament(): TournamentContext {
  return useOutletContext<TournamentContext>();
}

const TABS = [
  { to: '', label: 'Visão geral', icon: LayoutDashboard, end: true },
  { to: 'roster', label: 'Inscritos', icon: UserCheck },
  { to: 'teams', label: 'Times', icon: Users },
  { to: 'matches', label: 'Partidas', icon: Swords },
  { to: 'standings', label: 'Tabela e chave', icon: ListOrdered },
];

export function TournamentLayout() {
  const { tournamentId = '' } = useParams();
  const client = useQueryClient();
  const bundle = useTournamentBundleQuery(tournamentId);
  const players = usePlayersQuery();
  const restrictions = useRestrictionsQuery();

  if (bundle.isLoading || players.isLoading || restrictions.isLoading) return <Spinner label="Carregando campeonato…" />;
  const error = bundle.error ?? players.error ?? restrictions.error;
  if (error || !bundle.data || !players.data || !restrictions.data) {
    return (
      <div className="space-y-4">
        <Alert tone="berry">{errorMessage(error)}</Alert>
        <Link to="/lol" className={buttonClasses('secondary')}>
          Voltar para os campeonatos
        </Link>
      </div>
    );
  }

  const { tournament, teams } = bundle.data;
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const context: TournamentContext = {
    ...bundle.data,
    players: players.data,
    playerById: new Map(players.data.map((p) => [p.id, p])),
    restrictions: restrictions.data,
    teamName: (id) => (id ? (teamById.get(id)?.name ?? '—') : 'A definir'),
    refresh: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: lolKeys.tournament(tournamentId) }),
        client.invalidateQueries({ queryKey: lolKeys.tournaments }),
        client.invalidateQueries({ queryKey: ['lol', 'history'] }),
      ]);
    },
  };

  return (
    <div>
      <Link to="/lol" className={buttonClasses('ghost', 'sm', '-ml-2 mb-2')}>
        <ArrowLeft className="size-4" aria-hidden /> Campeonatos
      </Link>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{tournament.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
            <Badge tone={STATUS_TONES[tournament.status]}>{STATUS_LABELS[tournament.status]}</Badge>
            <span>{FORMAT_LABELS[tournament.format]}</span>
            <span>· {tournament.team_count} times</span>
            {tournament.starts_on && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="size-4" aria-hidden /> {formatEventDate(tournament.starts_on)}
              </span>
            )}
          </div>
        </div>
        <Link to={`/lol/tournaments/${tournament.id}/edit`} className={buttonClasses('secondary', 'sm')}>
          <Pencil className="size-4" aria-hidden /> Editar
        </Link>
      </div>
      <nav aria-label="Seções do campeonato" className="-mx-4 mb-6 overflow-x-auto px-4">
        <ul className="flex min-w-max gap-1 rounded-2xl bg-white p-1 shadow-soft ring-1 ring-cream-200">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
                    isActive ? 'bg-sky-600 text-white' : 'text-ink-soft hover:bg-cream-100 hover:text-ink'
                  }`
                }
              >
                <tab.icon className="size-4" aria-hidden />
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet context={context} />
    </div>
  );
}
