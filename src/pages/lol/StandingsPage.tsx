import { useTournament } from './TournamentLayout';
import { TournamentBoard } from '../../components/lol/TournamentBoard';
import { ChampionBanner } from '../../components/lol/LolUi';

export function StandingsPage() {
  const { tournament, teams, matches, roster, playerById } = useTournament();
  const champion = tournament.champion_team_id ? teams.find((t) => t.id === tournament.champion_team_id) : null;
  return (
    <div className="space-y-6">
      {champion && (
        <ChampionBanner
          name={champion.name}
          players={roster.filter((r) => r.team_id === champion.id).map((r) => playerById.get(r.player_id)?.name ?? '')}
        />
      )}
      <TournamentBoard format={tournament.format} advancePerGroup={tournament.advance_per_group} teams={teams} matches={matches} />
    </div>
  );
}
