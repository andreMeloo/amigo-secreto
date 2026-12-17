/** Presentational pieces shared by the organizer pages and the public page. */
import type { ReactNode } from 'react';
import { Crown, Trophy } from 'lucide-react';
import { formatTier, ROLE_LABELS, roleOrder, type RolePreference, type Tier } from '../../lib/lol/tiers';
import { TIER_TONES } from '../../lib/lol/labels';
import type { StandingRow } from '../../lib/lol/standings';
import { groupName } from '../../lib/lol/schedule';

export function TierBadge({ tier, division }: { tier: Tier; division: number | null }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${TIER_TONES[tier]}`}>
      {formatTier(tier, division)}
    </span>
  );
}

export function RoleChip({ role, muted = false }: { role: RolePreference | null | undefined; muted?: boolean }) {
  if (!role) return <span className="text-xs text-ink-muted">sem rota</span>;
  return (
    <span
      className={`inline-flex min-w-14 justify-center rounded-lg px-1.5 py-0.5 text-xs font-extrabold uppercase tracking-wide ${
        muted ? 'bg-cream-100 text-ink-soft' : 'bg-ink text-cream-50'
      }`}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export interface TeamLike {
  id: string;
  name: string;
  position: number;
}

export interface MatchLike {
  id: string;
  stage: 'league' | 'group' | 'knockout';
  group_index: number | null;
  round: number;
  position: number;
  best_of: number;
  label: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  score_a: number | null;
  score_b: number | null;
  winner_team_id: string | null;
  is_bye: boolean;
  scheduled_at: string | null;
}

export function StandingsTable({
  rows,
  teamName,
  highlight = 0,
  caption,
}: {
  rows: StandingRow[];
  teamName: (id: string) => string;
  /** Number of top rows highlighted (qualified / champion). */
  highlight?: number;
  caption?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-cream-200">
      <table className="w-full min-w-[460px] bg-white text-sm">
        {caption && <caption className="bg-cream-100 px-3 py-2 text-left font-extrabold">{caption}</caption>}
        <thead className="bg-cream-50 text-xs uppercase tracking-wide text-ink-soft">
          <tr>
            <th className="w-10 px-3 py-2 text-left">#</th>
            <th className="px-3 py-2 text-left">Time</th>
            <th className="px-2 py-2 text-center" title="Pontos (3 por série vencida)">Pts</th>
            <th className="px-2 py-2 text-center" title="Séries jogadas">J</th>
            <th className="px-2 py-2 text-center" title="Vitórias">V</th>
            <th className="px-2 py-2 text-center" title="Derrotas">D</th>
            <th className="px-2 py-2 text-center" title="Saldo de jogos (partidas dentro das séries)">SJ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.teamId} className={`border-t border-cream-200 ${i < highlight ? 'bg-leaf-50' : ''}`}>
              <td className="px-3 py-2 font-extrabold text-ink-soft">{i + 1}</td>
              <td className="px-3 py-2 font-bold">{teamName(r.teamId)}</td>
              <td className="px-2 py-2 text-center font-extrabold">{r.points}</td>
              <td className="px-2 py-2 text-center">{r.played}</td>
              <td className="px-2 py-2 text-center">{r.wins}</td>
              <td className="px-2 py-2 text-center">{r.losses}</td>
              <td className="px-2 py-2 text-center">{r.gameDiff > 0 ? `+${r.gameDiff}` : r.gameDiff}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function sideClass(m: MatchLike, side: 'a' | 'b'): string {
  const id = side === 'a' ? m.team_a_id : m.team_b_id;
  if (!m.winner_team_id || !id) return '';
  return m.winner_team_id === id ? 'font-extrabold text-ink' : 'text-ink-muted line-through decoration-1';
}

export function MatchScoreLine({ match, teamName }: { match: MatchLike; teamName: (id: string | null) => string }) {
  const played = match.score_a !== null && match.score_b !== null;
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
      <span className={`truncate text-right ${sideClass(match, 'a')}`}>{teamName(match.team_a_id)}</span>
      <span className="rounded-lg bg-cream-100 px-2 py-0.5 text-center text-sm font-extrabold tabular-nums">
        {match.is_bye ? 'bye' : played ? `${match.score_a} × ${match.score_b}` : 'vs'}
      </span>
      <span className={`truncate ${sideClass(match, 'b')}`}>{teamName(match.team_b_id)}</span>
    </div>
  );
}

/** Knockout bracket: one column per round. */
export function Bracket({
  matches,
  teamName,
  renderAction,
}: {
  matches: MatchLike[];
  teamName: (id: string | null) => string;
  renderAction?: (m: MatchLike) => ReactNode;
}) {
  const ko = matches.filter((m) => m.stage === 'knockout');
  if (ko.length === 0) return null;
  const rounds = [...new Set(ko.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2">
      <div className="flex min-w-max gap-4">
        {rounds.map((round) => {
          const list = ko.filter((m) => m.round === round).sort((a, b) => a.position - b.position);
          return (
            <div key={round} className="flex w-60 flex-col">
              <h3 className="mb-2 text-center text-sm font-extrabold uppercase tracking-wide text-ink-soft">
                {list[0]?.label ?? `Rodada ${round}`}
              </h3>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {list.map((m) => (
                  <div key={m.id} className={`rounded-2xl bg-white p-2 shadow-soft ring-1 ring-cream-200 ${m.is_bye ? 'opacity-60' : ''}`}>
                    {(['a', 'b'] as const).map((side) => {
                      const id = side === 'a' ? m.team_a_id : m.team_b_id;
                      const score = side === 'a' ? m.score_a : m.score_b;
                      const won = m.winner_team_id && id === m.winner_team_id;
                      return (
                        <div
                          key={side}
                          className={`flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 ${won ? 'bg-leaf-50 font-extrabold' : ''}`}
                        >
                          <span className={`truncate ${id ? '' : 'italic text-ink-muted'}`}>
                            {id ? teamName(id) : m.is_bye ? '—' : 'A definir'}
                          </span>
                          <span className="tabular-nums">{score ?? ''}</span>
                        </div>
                      );
                    })}
                    <div className="mt-1 flex items-center justify-between px-2 text-xs text-ink-muted">
                      <span>{m.is_bye ? 'Avança direto' : `MD${m.best_of}`}</span>
                      {renderAction?.(m)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChampionBanner({ name, players }: { name: string; players?: string[] }) {
  return (
    <div className="flex items-center gap-4 rounded-[var(--radius-card)] bg-gradient-to-r from-gold-100 to-cream-50 p-5 ring-1 ring-gold-200">
      <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gold-400 text-white shadow-soft">
        <Trophy className="size-7" aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-bold uppercase tracking-wide text-gold-800">Campeão</p>
        <p className="text-2xl font-extrabold">{name}</p>
        {players && players.length > 0 && <p className="truncate text-sm text-ink-soft">{players.join(' · ')}</p>}
      </div>
    </div>
  );
}

export interface RosterPlayerView {
  id: string;
  name: string;
  riot_id: string | null;
  tier: Tier;
  division: number | null;
  role: RolePreference | null;
}

export function sortByRole<T extends { role: RolePreference | null }>(players: T[]): T[] {
  return [...players].sort((a, b) => roleOrder(a.role) - roleOrder(b.role));
}

export function TeamRosterList({ players, captainId }: { players: RosterPlayerView[]; captainId: string | null }) {
  return (
    <ul className="divide-y divide-cream-200">
      {sortByRole(players).map((p) => (
        <li key={p.id} className="flex items-center gap-2 py-2">
          <RoleChip role={p.role} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 font-bold">
              <span className="truncate">{p.name}</span>
              {captainId === p.id && <Crown className="size-4 shrink-0 text-gold-600" aria-label="Capitão" />}
            </span>
            {p.riot_id && <span className="block truncate text-xs text-ink-muted">{p.riot_id}</span>}
          </span>
          <TierBadge tier={p.tier} division={p.division} />
        </li>
      ))}
    </ul>
  );
}

/** Groups matches for display: league rounds, groups, knockout. */
export function matchSections<T extends MatchLike>(matches: T[]): Array<{ key: string; title: string; matches: T[] }> {
  const sections: Array<{ key: string; title: string; matches: T[] }> = [];
  const push = (key: string, title: string, m: T) => {
    let s = sections.find((x) => x.key === key);
    if (!s) {
      s = { key, title, matches: [] };
      sections.push(s);
    }
    s.matches.push(m);
  };
  const sorted = [...matches].sort(
    (a, b) =>
      ['league', 'group', 'knockout'].indexOf(a.stage) - ['league', 'group', 'knockout'].indexOf(b.stage) ||
      a.round - b.round ||
      (a.group_index ?? 0) - (b.group_index ?? 0) ||
      a.position - b.position,
  );
  for (const m of sorted) {
    if (m.stage === 'league') push(`l-${m.round}`, `Rodada ${m.round}`, m);
    else if (m.stage === 'group') push(`g-${m.round}`, `Fase de grupos · Rodada ${m.round}`, m);
    else push(`k-${m.round}`, m.label ?? `Mata-mata · Rodada ${m.round}`, m);
  }
  return sections;
}

export { groupName };
