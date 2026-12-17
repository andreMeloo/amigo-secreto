/** Standings (league / groups) and the knockout bracket. Used by organizer and public pages. */
import type { TournamentFormat } from '../../lib/lol/types';
import { groupStandings, leagueStandings, type ViewMatch } from '../../lib/lol/view';
import { Bracket, groupName, StandingsTable, type MatchLike, type TeamLike } from './LolUi';

type BoardMatch = ViewMatch & MatchLike;

export function TournamentBoard({
  format,
  advancePerGroup,
  teams,
  matches,
}: {
  format: TournamentFormat;
  advancePerGroup: number;
  teams: TeamLike[];
  matches: BoardMatch[];
}) {
  const byId = new Map(teams.map((t) => [t.id, t.name]));
  const teamName = (id: string | null) => (id ? (byId.get(id) ?? '—') : 'A definir');

  if (matches.length === 0) {
    return <p className="text-ink-soft">A tabela aparece aqui quando as partidas forem geradas.</p>;
  }

  return (
    <div className="space-y-8">
      {format === 'round_robin' && (
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Classificação</h2>
          <StandingsTable rows={leagueStandings(teams, matches)} teamName={teamName} highlight={1} />
          <Legend />
        </section>
      )}
      {format === 'groups_knockout' && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold">Fase de grupos</h2>
          <div className="grid gap-4 xl:grid-cols-2">
            {groupStandings(teams, matches).map((rows, i) => (
              <StandingsTable key={i} caption={groupName(i)} rows={rows} teamName={teamName} highlight={advancePerGroup} />
            ))}
          </div>
          <Legend qualified />
        </section>
      )}
      {format !== 'round_robin' && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold">Chaveamento</h2>
          {matches.some((m) => m.stage === 'knockout') ? (
            <Bracket matches={matches} teamName={teamName} />
          ) : (
            <p className="text-ink-soft">O mata-mata é montado quando a fase de grupos terminar.</p>
          )}
        </section>
      )}
    </div>
  );
}

function Legend({ qualified = false }: { qualified?: boolean }) {
  return (
    <p className="text-xs text-ink-muted">
      Pts = pontos (3 por série vencida) · J = séries jogadas · V/D = vitórias/derrotas · SJ = saldo de jogos.
      Desempate: confronto direto, saldo de jogos, jogos vencidos.
      {qualified && ' Linhas verdes: classificados para o mata-mata.'}
    </p>
  );
}
