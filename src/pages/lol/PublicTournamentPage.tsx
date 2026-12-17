import { useState } from 'react';
import { useParams } from 'react-router';
import { CalendarClock, Compass, ListOrdered, Swords, Users } from 'lucide-react';
import { usePublicViewQuery } from '../../hooks/lolQueries';
import { FORMAT_LABELS, STATUS_LABELS, STATUS_TONES } from '../../lib/lol/labels';
import { upcomingMatches } from '../../lib/lol/view';
import { formatDateTime, formatEventDate } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { Alert, Badge, Card, Spinner } from '../../components/ui/primitives';
import { ChampionBanner, matchSections, MatchScoreLine, groupName, TeamRosterList } from '../../components/lol/LolUi';
import { TournamentBoard } from '../../components/lol/TournamentBoard';
import { LolLogo } from './LolLogo';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';

type Tab = 'board' | 'matches' | 'teams';

export function PublicTournamentPage() {
  const { slug = '' } = useParams();
  const { data, isLoading, error } = usePublicViewQuery(slug);
  const [tab, setTab] = useState<Tab>('board');
  useDocumentTitle(data?.status === 'ok' ? `${data.tournament.name} · Campeonatos de LoL` : 'Campeonatos de LoL');

  return (
    <div className="min-h-dvh festive-bg">
      <header className="border-b border-cream-200 bg-cream-100/90">
        <div className="mx-auto flex h-14 max-w-5xl items-center px-4">
          <LolLogo />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6">
        {isLoading && <Spinner label="Carregando campeonato…" />}
        {error && <Alert tone="berry">{errorMessage(error)}</Alert>}
        {data?.status === 'rate_limited' && <Alert tone="gold">Muitos acessos em pouco tempo. Aguarde um minuto e recarregue.</Alert>}
        {data?.status === 'invalid' && (
          <div className="mx-auto max-w-md space-y-3 pt-10 text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-gold-100 text-gold-800">
              <Compass className="size-8" aria-hidden />
            </div>
            <h1 className="text-2xl font-extrabold">Campeonato não encontrado</h1>
            <p className="text-ink-soft">O link pode estar incompleto ou foi trocado pelo organizador. Peça o link novo.</p>
          </div>
        )}
        {data?.status === 'ok' && <PublicBody view={data} tab={tab} setTab={setTab} />}
      </main>
    </div>
  );
}

function PublicBody({
  view,
  tab,
  setTab,
}: {
  view: Extract<NonNullable<ReturnType<typeof usePublicViewQuery>['data']>, { status: 'ok' }>;
  tab: Tab;
  setTab: (t: Tab) => void;
}) {
  const { tournament: t, teams, matches, reserves } = view;
  const byId = new Map(teams.map((x) => [x.id, x]));
  const teamName = (id: string | null) => (id ? (byId.get(id)?.name ?? '—') : 'A definir');
  const champion = t.champion_team_id ? byId.get(t.champion_team_id) : null;
  const next = upcomingMatches(matches).slice(0, 6);

  const tabs: Array<{ id: Tab; label: string; icon: typeof Users }> = [
    { id: 'board', label: t.format === 'round_robin' ? 'Tabela' : 'Tabela e chave', icon: ListOrdered },
    { id: 'matches', label: 'Partidas', icon: Swords },
    { id: 'teams', label: 'Times', icon: Users },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t.name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
          <span>{FORMAT_LABELS[t.format]}</span>
          <span>· {t.team_count} times</span>
          {t.starts_on && <span>· {formatEventDate(t.starts_on)}</span>}
        </div>
        {t.description && <p className="mt-2 whitespace-pre-line text-ink-soft">{t.description}</p>}
      </div>

      {champion && <ChampionBanner name={champion.name} players={champion.players.map((p) => p.name)} />}

      {next.length > 0 && (
        <Card className="space-y-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <CalendarClock className="size-5 text-sky-600" aria-hidden /> Próximas partidas
          </h2>
          <ul className="grid gap-2 md:grid-cols-2">
            {next.map((m) => (
              <li key={m.id} className="rounded-xl bg-cream-50 p-2 ring-1 ring-cream-200">
                <MatchScoreLine match={m} teamName={teamName} />
                <p className="mt-1 text-center text-xs text-ink-muted">
                  {m.label ?? (m.stage === 'group' ? groupName(m.group_index) : `Rodada ${m.round}`)} · MD{m.best_of}
                  {m.scheduled_at && ` · ${formatDateTime(m.scheduled_at)}`}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <nav aria-label="Seções" className="flex gap-1 rounded-2xl bg-white p-1 shadow-soft ring-1 ring-cream-200">
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            aria-pressed={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
              tab === x.id ? 'bg-sky-600 text-white' : 'text-ink-soft hover:bg-cream-100'
            }`}
          >
            <x.icon className="size-4" aria-hidden />
            {x.label}
          </button>
        ))}
      </nav>

      {tab === 'board' &&
        (teams.length === 0 ? (
          <p className="text-ink-soft">Os times ainda não foram sorteados.</p>
        ) : (
          <TournamentBoard format={t.format} advancePerGroup={t.advance_per_group} teams={teams} matches={matches} />
        ))}

      {tab === 'matches' && (
        <div className="space-y-4">
          {matches.length === 0 && <p className="text-ink-soft">As partidas ainda não foram geradas.</p>}
          {matchSections(matches).map((s) => (
            <section key={s.key} className="space-y-2">
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-ink-soft">{s.title}</h2>
              <ul className="grid gap-2 md:grid-cols-2">
                {s.matches.map((m) => (
                  <li key={m.id} className={`rounded-xl bg-white p-2 shadow-soft ring-1 ring-cream-200 ${m.is_bye ? 'opacity-60' : ''}`}>
                    <MatchScoreLine match={m} teamName={teamName} />
                    <p className="mt-1 text-center text-xs text-ink-muted">
                      {m.stage === 'group' && `${groupName(m.group_index)} · `}MD{m.best_of}
                      {m.scheduled_at && ` · ${formatDateTime(m.scheduled_at)}`}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {tab === 'teams' && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.length === 0 && <p className="text-ink-soft">Os times ainda não foram sorteados.</p>}
          {teams.map((team) => (
            <Card key={team.id} className="p-4">
              <h3 className="mb-1 text-lg font-extrabold">{team.name}</h3>
              <TeamRosterList
                captainId={team.captain_player_id}
                players={team.players.map((p) => ({ ...p, role: p.role ?? null }))}
              />
            </Card>
          ))}
          {reserves.length > 0 && (
            <Card className="bg-cream-50 p-4">
              <h3 className="mb-1 text-lg font-extrabold">Reservas</h3>
              <TeamRosterList captainId={null} players={reserves.map((p) => ({ ...p, role: null }))} />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
