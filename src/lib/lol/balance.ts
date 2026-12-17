/**
 * Balanced team draw.
 *
 * Goal: split players into N teams of 5 so that
 *   1. no restricted pair ends up on the same team (hard rule),
 *   2. team strengths (sum of tier points) are as close as possible,
 *   3. every team covers the five roles with players' preferred roles.
 *
 * Method: many random starts (CSPRNG shuffles) followed by local search
 * (pairwise swaps between teams), keeping the best configuration. Each start is
 * random, so two draws with the same players usually give different teams.
 * Reserves (players beyond N × 5) are drawn at random before balancing.
 */
import { ROLES, type Role, type RolePreference } from './tiers';
import { secureRandomInt, shuffle, type RandomInt } from './random';

export const TEAM_SIZE = 5;

export interface BalancePlayer {
  id: string;
  strength: number;
  primary: RolePreference;
  secondary: RolePreference | null;
}

export interface TeamPlayer {
  id: string;
  role: Role | null;
}

export interface TeamEvaluation {
  players: TeamPlayer[];
  /** Sum of strengths. */
  strength: number;
  /** Strength normalised to 5 players (teams with fewer players). */
  normalized: number;
  /** 0 = everyone on their main role. */
  roleCost: number;
  /** Players outside their main and secondary roles. */
  offRole: number;
}

export interface BalanceResult {
  teams: TeamEvaluation[];
  reserves: string[];
  /** Difference between the strongest and the weakest team (normalised). */
  spread: number;
  /** Restricted pairs that could not be separated. */
  violations: number;
}

export const ROLE_COST = { main: 0, fillMain: 0.5, secondary: 1, fillSecondary: 1.5, off: 3 } as const;

export function roleCost(player: BalancePlayer, role: Role): number {
  if (player.primary === role) return ROLE_COST.main;
  if (player.primary === 'fill') return ROLE_COST.fillMain;
  if (player.secondary === role) return ROLE_COST.secondary;
  if (player.secondary === 'fill') return ROLE_COST.fillSecondary;
  return ROLE_COST.off;
}

const PERMUTATIONS = permutations([0, 1, 2, 3, 4]);

function permutations(items: number[]): number[][] {
  if (items.length <= 1) return [items];
  const out: number[][] = [];
  items.forEach((item, i) => {
    for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) out.push([item, ...rest]);
  });
  return out;
}

/** Best role for each player of a team (brute force over 5! assignments). */
export function assignRoles(players: BalancePlayer[]): { roles: Role[]; cost: number; offRole: number } {
  let best: { roles: Role[]; cost: number; offRole: number } = { roles: [], cost: Infinity, offRole: 0 };
  for (const perm of PERMUTATIONS) {
    const used = perm.slice(0, players.length);
    let cost = 0;
    let off = 0;
    for (let i = 0; i < players.length; i++) {
      const c = roleCost(players[i]!, ROLES[used[i]!]!);
      cost += c;
      if (c === ROLE_COST.off) off++;
    }
    if (cost < best.cost) best = { roles: used.map((r) => ROLES[r]!), cost, offRole: off };
  }
  return best;
}

export function evaluateTeam(players: BalancePlayer[]): TeamEvaluation {
  const strength = players.reduce((s, p) => s + p.strength, 0);
  const { roles, cost, offRole } = players.length <= TEAM_SIZE ? assignRoles(players) : { roles: [], cost: 0, offRole: 0 };
  return {
    players: players.map((p, i) => ({ id: p.id, role: roles[i] ?? null })),
    strength,
    normalized: players.length ? (strength / players.length) * TEAM_SIZE : 0,
    roleCost: cost,
    offRole,
  };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function countViolations(teams: string[][], restrictions: ReadonlyArray<readonly [string, string]>): number {
  const set = new Set(restrictions.map(([a, b]) => pairKey(a, b)));
  let v = 0;
  for (const team of teams)
    for (let i = 0; i < team.length; i++)
      for (let j = i + 1; j < team.length; j++) if (set.has(pairKey(team[i]!, team[j]!))) v++;
  return v;
}

/** Weights of the objective (strength points vs. role cost). */
const W = { spread: 1, variance: 0.25, role: 0.6, violation: 1000 };

/** Team sizes when there are fewer than N × 5 players (difference at most 1). */
export function teamSizes(playerCount: number, teamCount: number): number[] {
  const inTeams = Math.min(playerCount, teamCount * TEAM_SIZE);
  const base = Math.floor(inTeams / teamCount);
  const extra = inTeams % teamCount;
  return Array.from({ length: teamCount }, (_, i) => base + (i < extra ? 1 : 0));
}

export function balanceTeams(input: {
  players: BalancePlayer[];
  teamCount: number;
  restrictions?: ReadonlyArray<readonly [string, string]>;
  random?: RandomInt;
  restarts?: number;
}): BalanceResult {
  const rand = input.random ?? secureRandomInt;
  const restrictions = input.restrictions ?? [];
  const { teamCount } = input;
  if (teamCount < 2) throw new Error('TEAM_COUNT');

  const shuffled = shuffle(input.players, rand);
  const capacity = teamCount * TEAM_SIZE;
  const reserves = shuffled.slice(capacity).map((p) => p.id);
  const pool = shuffled.slice(0, capacity);
  const sizes = teamSizes(pool.length, teamCount);

  const restricted = new Set(restrictions.map(([a, b]) => pairKey(a, b)));
  const conflicts = (team: BalancePlayer[]) => {
    let v = 0;
    for (let i = 0; i < team.length; i++)
      for (let j = i + 1; j < team.length; j++) if (restricted.has(pairKey(team[i]!.id, team[j]!.id))) v++;
    return v;
  };

  type TeamState = { members: BalancePlayer[]; eval: TeamEvaluation; conflicts: number };
  const cache = new Map<string, { eval: TeamEvaluation; conflicts: number }>();
  const build = (members: BalancePlayer[]): TeamState => {
    const key = members.map((m) => m.id).sort().join(',');
    let hit = cache.get(key);
    if (!hit) {
      hit = { eval: evaluateTeam(members), conflicts: conflicts(members) };
      cache.set(key, hit);
    }
    // role assignment follows the members order of the cached evaluation
    const byId = new Map(hit.eval.players.map((p) => [p.id, p.role]));
    return { members, eval: { ...hit.eval, players: members.map((m) => ({ id: m.id, role: byId.get(m.id) ?? null })) }, conflicts: hit.conflicts };
  };
  const totalCost = (teams: TeamState[]) => {
    let max = -Infinity;
    let min = Infinity;
    let roles = 0;
    let viol = 0;
    let sum = 0;
    let sumSq = 0;
    for (const t of teams) {
      sum += t.eval.normalized;
      sumSq += t.eval.normalized ** 2;
      max = Math.max(max, t.eval.normalized);
      min = Math.min(min, t.eval.normalized);
      roles += t.eval.roleCost;
      viol += t.conflicts;
    }
    // variance gives the search a gradient when max - min does not change
    const variance = sumSq / teams.length - (sum / teams.length) ** 2;
    return W.spread * (max - min) + W.variance * variance + W.role * roles + W.violation * viol;
  };

  const restarts = input.restarts ?? Math.max(6, Math.min(40, Math.floor(240 / teamCount)));
  let best: TeamState[] | null = null;
  let bestCost = Infinity;

  for (let r = 0; r < restarts; r++) {
    const order = shuffle(pool, rand);
    let offset = 0;
    let teams = sizes.map((size) => {
      const t = build(order.slice(offset, offset + size));
      offset += size;
      return t;
    });
    let cost = totalCost(teams);

    // hill climbing: first improving swap, in random order, until none improves
    let improved = true;
    let guard = 0;
    while (improved && guard++ < 200) {
      improved = false;
      const pairs: Array<[number, number]> = [];
      for (let a = 0; a < teams.length; a++) for (let b = a + 1; b < teams.length; b++) pairs.push([a, b]);
      for (const [a, b] of shuffle(pairs, rand)) {
        const ta = teams[a]!;
        const tb = teams[b]!;
        for (let i = 0; i < ta.members.length && !improved; i++) {
          for (let j = 0; j < tb.members.length && !improved; j++) {
            const na = [...ta.members];
            const nb = [...tb.members];
            [na[i], nb[j]] = [nb[j]!, na[i]!];
            const candidate = [...teams];
            candidate[a] = build(na);
            candidate[b] = build(nb);
            const c = totalCost(candidate);
            if (c < cost - 1e-9) {
              teams = candidate;
              cost = c;
              improved = true;
            }
          }
        }
        if (improved) break;
      }
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = teams;
    }
  }

  const teams = (best ?? []).map((t) => t.eval);
  const norms = teams.map((t) => t.normalized);
  return {
    teams,
    reserves,
    spread: norms.length ? Math.max(...norms) - Math.min(...norms) : 0,
    violations: (best ?? []).reduce((s, t) => s + t.conflicts, 0),
  };
}
