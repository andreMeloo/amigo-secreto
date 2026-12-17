/**
 * Schedule generation: round robin (circle method), single elimination
 * (standard seeding, automatic byes) and groups + knockout.
 * Output matches the payload of the `lol_save_matches` RPC.
 */
import { secureRandomInt, shuffle, type RandomInt } from './random';

export type Stage = 'league' | 'group' | 'knockout';

export interface PlannedMatch {
  key: string;
  stage: Stage;
  group_index: number | null;
  round: number;
  position: number;
  best_of: 1 | 3 | 5;
  label: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  next_key: string | null;
  next_slot: 'a' | 'b' | null;
  is_bye: boolean;
}

export type BestOf = 1 | 3 | 5;

/** Rounds of pairings; each team plays every other team once per leg. */
export function roundRobinPairs(teamIds: readonly string[], legs: 1 | 2): Array<Array<[string, string]>> {
  const teams: Array<string | null> = [...teamIds];
  if (teams.length % 2 === 1) teams.push(null); // bye: team rests that round
  const n = teams.length;
  const rounds: Array<Array<[string, string]>> = [];
  let rotation = [...teams];
  for (let r = 0; r < n - 1; r++) {
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = rotation[i];
      const b = rotation[n - 1 - i];
      if (a && b) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    rotation = [rotation[0]!, rotation[n - 1]!, ...rotation.slice(1, n - 1)];
  }
  if (legs === 2) {
    const second = rounds.map((pairs) => pairs.map(([a, b]) => [b, a] as [string, string]));
    return [...rounds, ...second];
  }
  return rounds;
}

export function roundRobinMatches(
  teamIds: readonly string[],
  opts: { legs: 1 | 2; bestOf: BestOf; stage: 'league' | 'group'; groupIndex?: number },
): PlannedMatch[] {
  const prefix = opts.stage === 'group' ? `g${opts.groupIndex}` : 'l';
  return roundRobinPairs(teamIds, opts.legs).flatMap((pairs, r) =>
    pairs.map(([a, b], position) => ({
      key: `${prefix}-r${r + 1}-${position}`,
      stage: opts.stage,
      group_index: opts.stage === 'group' ? (opts.groupIndex ?? 0) : null,
      round: r + 1,
      position,
      best_of: opts.bestOf,
      label: null,
      team_a_id: a,
      team_b_id: b,
      next_key: null,
      next_slot: null,
      is_bye: false,
    })),
  );
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Standard bracket order: seed 1 meets the last seed, 1 and 2 only in the final. */
export function bracketSeedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const sum = order.length * 2 + 1;
    order = order.flatMap((s) => [s, sum - s]);
  }
  return order;
}

export function knockoutRoundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinal';
  if (fromEnd === 2) return 'Quartas de final';
  if (fromEnd === 3) return 'Oitavas de final';
  return `Rodada ${round}`;
}

/** Single elimination bracket from a seeded list (index 0 = seed 1). */
export function singleEliminationMatches(
  seeded: readonly string[],
  opts: { bestOf: BestOf; finalBestOf: BestOf },
): PlannedMatch[] {
  if (seeded.length < 2) throw new Error('NOT_ENOUGH_TEAMS');
  const size = nextPowerOfTwo(seeded.length);
  const totalRounds = Math.log2(size);
  const order = bracketSeedOrder(size);
  const matches: PlannedMatch[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    const count = size / 2 ** round;
    for (let position = 0; position < count; position++) {
      const isFinal = round === totalRounds;
      let a: string | null = null;
      let b: string | null = null;
      let bye = false;
      if (round === 1) {
        a = seeded[order[position * 2]! - 1] ?? null;
        b = seeded[order[position * 2 + 1]! - 1] ?? null;
        bye = !a || !b;
      }
      matches.push({
        key: `ko-r${round}-${position}`,
        stage: 'knockout',
        group_index: null,
        round,
        position,
        best_of: isFinal ? opts.finalBestOf : opts.bestOf,
        label: knockoutRoundLabel(round, totalRounds),
        team_a_id: a,
        team_b_id: b,
        next_key: isFinal ? null : `ko-r${round + 1}-${Math.floor(position / 2)}`,
        next_slot: isFinal ? null : position % 2 === 0 ? 'a' : 'b',
        is_bye: bye,
      });
    }
  }
  return matches;
}

/** Splits teams into groups (random order, sizes differ by at most one). */
export function drawGroups(teamIds: readonly string[], groupCount: number, rand: RandomInt = secureRandomInt): string[][] {
  const groups: string[][] = Array.from({ length: groupCount }, () => []);
  shuffle(teamIds, rand).forEach((id, i) => groups[i % groupCount]!.push(id));
  return groups;
}

export function groupStageMatches(groups: string[][], opts: { legs: 1 | 2; bestOf: BestOf }): PlannedMatch[] {
  return groups.flatMap((teams, groupIndex) =>
    roundRobinMatches(teams, { legs: opts.legs, bestOf: opts.bestOf, stage: 'group', groupIndex }),
  );
}

/**
 * Seeds for the knockout after the groups: all group winners first, then the
 * runners-up, etc. With the standard bracket order, teams from the same group
 * only meet again as late as possible.
 */
export function knockoutSeedsFromGroups(rankedGroups: string[][], advancePerGroup: number): string[] {
  const seeds: string[] = [];
  for (let rank = 0; rank < advancePerGroup; rank++) {
    for (const group of rankedGroups) {
      const team = group[rank];
      if (team) seeds.push(team);
    }
  }
  return seeds;
}

export const GROUP_LETTERS = 'ABCDEFGH';

export function groupName(index: number | null | undefined): string {
  return `Grupo ${GROUP_LETTERS[index ?? 0] ?? (index ?? 0) + 1}`;
}

/** Validates a groups + knockout configuration. Returns an error message or null. */
export function validateGroupsConfig(teamCount: number, groupCount: number, advancePerGroup: number): string | null {
  if (groupCount < 2) return 'Use pelo menos 2 grupos.';
  if (teamCount < groupCount * 2) return 'Cada grupo precisa de pelo menos 2 times.';
  const smallest = Math.floor(teamCount / groupCount);
  if (advancePerGroup >= smallest) return 'Precisa sobrar pelo menos 1 time eliminado em cada grupo.';
  if (groupCount * advancePerGroup < 2) return 'O mata-mata precisa de pelo menos 2 times.';
  return null;
}
