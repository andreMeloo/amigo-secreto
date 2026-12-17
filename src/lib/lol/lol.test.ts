import { describe, expect, it } from 'vitest';
import { formatTier, tierPoints } from './tiers';
import { assignRoles, balanceTeams, countViolations, teamSizes, type BalancePlayer } from './balance';
import { seededRandom, shuffle } from './random';
import {
  bracketSeedOrder,
  drawGroups,
  knockoutSeedsFromGroups,
  roundRobinPairs,
  singleEliminationMatches,
  validateGroupsConfig,
} from './schedule';
import { computeStandings, type MatchResult } from './standings';
import { buildHistory } from './history';

const ROLES5 = ['top', 'jungle', 'mid', 'adc', 'support'] as const;

function makePlayers(n: number, strengthOf: (i: number) => number = (i) => (i % 10) + 1): BalancePlayer[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    strength: strengthOf(i),
    primary: ROLES5[i % 5]!,
    secondary: ROLES5[(i + 1) % 5]!,
  }));
}

describe('tiers', () => {
  it('maps tiers to a monotonic point scale', () => {
    expect(tierPoints('iron', 4)).toBe(1);
    expect(tierPoints('iron', 1)).toBe(4);
    expect(tierPoints('bronze', 4)).toBe(5);
    expect(tierPoints('diamond', 1)).toBe(28);
    expect(tierPoints('master', null)).toBeGreaterThan(tierPoints('diamond', 1));
    expect(tierPoints('challenger', null)).toBeGreaterThan(tierPoints('grandmaster', null));
    expect(tierPoints('unranked', null)).toBe(tierPoints('silver', 4));
  });
  it('formats tiers in Portuguese', () => {
    expect(formatTier('gold', 2)).toBe('Ouro II');
    expect(formatTier('master', null)).toBe('Mestre');
    expect(formatTier('unranked', null)).toBe('Sem elo');
  });
});

describe('role assignment', () => {
  it('puts everyone on the main role when possible', () => {
    const r = assignRoles(makePlayers(5));
    expect(r.cost).toBe(0);
    expect(new Set(r.roles).size).toBe(5);
  });
  it('uses secondary roles when two players share the main role', () => {
    const players: BalancePlayer[] = [
      { id: 'a', strength: 1, primary: 'mid', secondary: 'top' },
      { id: 'b', strength: 1, primary: 'mid', secondary: 'jungle' },
      { id: 'c', strength: 1, primary: 'adc', secondary: null },
      { id: 'd', strength: 1, primary: 'support', secondary: null },
      { id: 'e', strength: 1, primary: 'fill', secondary: null },
    ];
    const r = assignRoles(players);
    expect(new Set(r.roles).size).toBe(5);
    expect(r.offRole).toBe(0);
  });
});

describe('balanced team draw', () => {
  it('builds N full teams, reserves the extra players and uses every player once', () => {
    const players = makePlayers(23);
    const res = balanceTeams({ players, teamCount: 4, random: seededRandom(1) });
    expect(res.teams).toHaveLength(4);
    expect(res.teams.every((t) => t.players.length === 5)).toBe(true);
    expect(res.reserves).toHaveLength(3);
    const all = [...res.teams.flatMap((t) => t.players.map((p) => p.id)), ...res.reserves];
    expect(new Set(all).size).toBe(23);
  });

  it('produces close team strengths', () => {
    const players = makePlayers(20, (i) => [1, 4, 8, 12, 16, 20, 24, 28, 30, 36][i % 10]!);
    const res = balanceTeams({ players, teamCount: 4, random: seededRandom(7) });
    const total = players.reduce((s, p) => s + p.strength, 0);
    expect(res.teams.reduce((s, t) => s + t.strength, 0)).toBe(total);
    expect(res.spread).toBeLessThanOrEqual(3);
  });

  it('covers the five roles in every team when preferences allow', () => {
    const res = balanceTeams({ players: makePlayers(20), teamCount: 4, random: seededRandom(3) });
    for (const t of res.teams) {
      expect(new Set(t.players.map((p) => p.role)).size).toBe(5);
      expect(t.offRole).toBe(0);
    }
  });

  it('never puts restricted players together when separation is possible', () => {
    const players = makePlayers(10);
    const restrictions: Array<[string, string]> = [
      ['p0', 'p1'],
      ['p2', 'p3'],
      ['p0', 'p4'],
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const res = balanceTeams({ players, teamCount: 2, restrictions, random: seededRandom(seed) });
      expect(res.violations).toBe(0);
      expect(countViolations(res.teams.map((t) => t.players.map((p) => p.id)), restrictions)).toBe(0);
    }
  });

  it('reports violations when restrictions cannot be satisfied', () => {
    const players = makePlayers(6);
    // p0 cannot be with anyone else: impossible with 2 teams of 3
    const restrictions = players.slice(1).map((p) => ['p0', p.id] as [string, string]);
    const res = balanceTeams({ players, teamCount: 2, restrictions, random: seededRandom(2) });
    expect(res.violations).toBeGreaterThan(0);
  });

  it('is random: different seeds give different teams', () => {
    const players = makePlayers(10, () => 10);
    const signatures = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const res = balanceTeams({ players, teamCount: 2, random: seededRandom(seed) });
      signatures.add(res.teams.map((t) => t.players.map((p) => p.id).sort().join(',')).sort().join('|'));
    }
    expect(signatures.size).toBeGreaterThan(1);
  });

  it('splits short rosters evenly', () => {
    expect(teamSizes(9, 2)).toEqual([5, 4]);
    expect(teamSizes(12, 2)).toEqual([5, 5]);
  });
});

describe('round robin', () => {
  it('every pair meets exactly once per leg, nobody plays twice in a round', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) {
      const teams = Array.from({ length: n }, (_, i) => `t${i}`);
      const rounds = roundRobinPairs(teams, 1);
      const seen = new Map<string, number>();
      for (const round of rounds) {
        const inRound = round.flat();
        expect(new Set(inRound).size).toBe(inRound.length);
        for (const [a, b] of round) {
          const key = [a, b].sort().join('-');
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
      expect([...seen.values()].every((v) => v === 1)).toBe(true);
    }
  });
  it('two legs swap sides', () => {
    const rounds = roundRobinPairs(['a', 'b'], 2);
    expect(rounds).toEqual([[['a', 'b']], [['b', 'a']]]);
  });
});

describe('single elimination', () => {
  it('uses standard seeding', () => {
    expect(bracketSeedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
  it('creates byes for the top seeds and wires every match to the next round', () => {
    const teams = ['s1', 's2', 's3', 's4', 's5', 's6'];
    const matches = singleEliminationMatches(teams, { bestOf: 1, finalBestOf: 3 });
    expect(matches).toHaveLength(7);
    const byes = matches.filter((m) => m.is_bye);
    expect(byes).toHaveLength(2);
    expect(byes.map((m) => m.team_a_id).sort()).toEqual(['s1', 's2']);
    const final = matches.find((m) => m.label === 'Final')!;
    expect(final.best_of).toBe(3);
    expect(final.next_key).toBeNull();
    for (const m of matches.filter((x) => x !== final)) expect(matches.some((x) => x.key === m.next_key)).toBe(true);
  });
  it('two teams play just the final', () => {
    const matches = singleEliminationMatches(['a', 'b'], { bestOf: 1, finalBestOf: 5 });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ label: 'Final', best_of: 5, team_a_id: 'a', team_b_id: 'b', is_bye: false });
  });
});

describe('groups', () => {
  it('splits teams evenly and seeds group winners apart', () => {
    const groups = drawGroups(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 2, seededRandom(5));
    expect(groups.map((g) => g.length)).toEqual([4, 4]);
    const seeds = knockoutSeedsFromGroups([['A1', 'A2', 'A3'], ['B1', 'B2', 'B3']], 2);
    expect(seeds).toEqual(['A1', 'B1', 'A2', 'B2']);
    const ko = singleEliminationMatches(seeds, { bestOf: 1, finalBestOf: 3 });
    const semis = ko.filter((m) => m.round === 1).map((m) => [m.team_a_id, m.team_b_id]);
    expect(semis).toEqual([['A1', 'B2'], ['B1', 'A2']]);
  });
  it('validates the configuration', () => {
    expect(validateGroupsConfig(8, 2, 2)).toBeNull();
    expect(validateGroupsConfig(4, 2, 2)).not.toBeNull();
    expect(validateGroupsConfig(3, 2, 1)).not.toBeNull();
  });
});

describe('standings', () => {
  const m = (a: string, b: string, sa: number, sb: number): MatchResult => ({
    team_a_id: a,
    team_b_id: b,
    score_a: sa,
    score_b: sb,
    winner_team_id: sa > sb ? a : b,
  });
  it('orders by points, then head-to-head, then game difference', () => {
    const rows = computeStandings(['a', 'b', 'c'], [m('a', 'b', 2, 0), m('b', 'c', 2, 1), m('c', 'a', 2, 1)]);
    // all 1 win; h2h all 1 win; game diff: a +1, b -1, c 0
    expect(rows.map((r) => r.teamId)).toEqual(['a', 'c', 'b']);
    expect(rows[0]).toMatchObject({ wins: 1, losses: 1, points: 3, gamesWon: 3, gamesLost: 2 });
  });
  it('head-to-head breaks a two-way tie', () => {
    const rows = computeStandings(
      ['a', 'b', 'c', 'd'],
      [m('a', 'b', 0, 1), m('a', 'c', 1, 0), m('a', 'd', 1, 0), m('b', 'c', 0, 1), m('b', 'd', 1, 0), m('c', 'd', 0, 1)],
    );
    // a: 2 wins, b: 2 wins (b beat a), c: 1, d: 1 (d beat c)
    expect(rows.map((r) => r.teamId)).toEqual(['b', 'a', 'd', 'c']);
  });
  it('ignores unplayed matches and byes', () => {
    const rows = computeStandings(['a', 'b'], [{ team_a_id: 'a', team_b_id: 'b', score_a: null, score_b: null, winner_team_id: null }]);
    expect(rows.every((r) => r.played === 0)).toBe(true);
  });
});

describe('season history', () => {
  it('counts titles, series and games per player', () => {
    const history = buildHistory({
      tournaments: [{ id: 't1', name: 'Copa', starts_on: '2026-12-01', format: 'single_elimination', status: 'finished', champion_team_id: 'A' }],
      teams: [
        { id: 'A', tournament_id: 't1', name: 'Time A', position: 0 },
        { id: 'B', tournament_id: 't1', name: 'Time B', position: 1 },
      ],
      roster: [
        { tournament_id: 't1', player_id: 'x', team_id: 'A' },
        { tournament_id: 't1', player_id: 'y', team_id: 'B' },
        { tournament_id: 't1', player_id: 'z', team_id: null },
      ],
      matches: [
        { id: 'm1', tournament_id: 't1', stage: 'knockout', next_match_id: null, completed_at: 'x', team_a_id: 'A', team_b_id: 'B', score_a: 2, score_b: 1, winner_team_id: 'A' },
      ],
    });
    const x = history.players.find((p) => p.playerId === 'x')!;
    const y = history.players.find((p) => p.playerId === 'y')!;
    expect(x).toMatchObject({ tournaments: 1, titles: 1, seriesWon: 1, seriesLost: 0, gamesWon: 2, gamesLost: 1, winRate: 1 });
    expect(y).toMatchObject({ titles: 0, seriesWon: 0, seriesLost: 1 });
    expect(history.players.find((p) => p.playerId === 'z')).toBeUndefined();
    expect(history.tournaments[0]!.champion?.name).toBe('Time A');
    expect(history.tournaments[0]!.runnerUp?.name).toBe('Time B');
  });
});

describe('random helpers', () => {
  it('shuffle keeps every item', () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    expect(shuffle(items).sort((a, b) => a - b)).toEqual(items);
  });
});
