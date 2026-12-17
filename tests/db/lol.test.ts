import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './harness';
import { singleEliminationMatches, roundRobinMatches } from '../../src/lib/lol/schedule';

let db: TestDb;
let lol: string; // organizer with the LoL module
let gift: string; // organizer with the gift exchange module only
let other: string; // another LoL organizer

beforeAll(async () => {
  db = await TestDb.create();
  lol = await db.createUser('lol@example.test', ['lol']);
  gift = await db.createUser('gift@example.test', ['gift_exchange']);
  other = await db.createUser('other@example.test', ['lol']);
});
afterAll(async () => {
  await db.close();
});

async function createPlayers(owner: string, n: number, prefix = 'Jogador'): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const [row] = await db.asUser<{ id: string }>(
      owner,
      `insert into public.lol_players (name, tier, division, primary_role) values ($1, 'gold', 2, 'mid') returning id`,
      [`${prefix} ${i + 1}`],
    );
    ids.push(row!.id);
  }
  return ids;
}

async function createTournament(owner: string, opts: { teamCount?: number; format?: string } = {}) {
  const [t] = await db.asUser<{ id: string; public_slug: string }>(
    owner,
    `insert into public.lol_tournaments (name, team_count, format) values ('Copa', $1, $2) returning id, public_slug`,
    [opts.teamCount ?? 2, opts.format ?? 'round_robin'],
  );
  return t!;
}

async function enroll(owner: string, tournamentId: string, players: string[]) {
  for (const p of players) {
    await db.asUser(owner, `insert into public.lol_tournament_players (tournament_id, player_id) values ($1, $2)`, [tournamentId, p]);
  }
}

function teamsPayload(players: string[], teamCount: number) {
  return Array.from({ length: teamCount }, (_, t) => ({
    name: `Time ${t + 1}`,
    players: players.slice(t * 5, t * 5 + 5).map((id, i) => ({ player_id: id, role: ['top', 'jungle', 'mid', 'adc', 'support'][i] })),
  }));
}

async function saveTeams(owner: string, tournamentId: string, payload: unknown) {
  return db.asUser(owner, `select public.lol_save_teams($1, $2::jsonb) as r`, [tournamentId, JSON.stringify(payload)]);
}

async function teamIds(tournamentId: string): Promise<string[]> {
  const rows = await db.admin<{ id: string }>(`select id from public.lol_teams where tournament_id = $1 order by position`, [tournamentId]);
  return rows.map((r) => r.id);
}

async function setupWithTeams(teamCount: number, format = 'round_robin', extra = 0) {
  const players = await createPlayers(lol, teamCount * 5 + extra);
  const t = await createTournament(lol, { teamCount, format });
  await enroll(lol, t.id, players);
  await saveTeams(lol, t.id, teamsPayload(players, teamCount));
  return { t, players, teams: await teamIds(t.id) };
}

describe('module access', () => {
  it('a gift-exchange-only account cannot use the LoL module', async () => {
    await expect(
      db.asUser(gift, `insert into public.lol_players (name) values ('X')`),
    ).rejects.toThrow(/row-level security/i);
    await expect(db.asUser(gift, `insert into public.lol_tournaments (name) values ('X')`)).rejects.toThrow(/row-level security/i);
  });

  it('a LoL-only account cannot create gift exchange events', async () => {
    await expect(
      db.asUser(lol, `insert into public.events (name, event_date) values ('Natal', '2026-12-24')`),
    ).rejects.toThrow(/row-level security/i);
  });

  it('accounts see only their own modules', async () => {
    const rows = await db.asUser<{ module: string }>(lol, `select module from public.module_access`);
    expect(rows.map((r) => r.module)).toEqual(['lol']);
    await expect(db.asUser(lol, `insert into public.module_access (user_id, module) values ($1, 'gift_exchange')`, [lol])).rejects.toThrow(
      /permission denied/i,
    );
  });

  it('organizers are isolated from each other', async () => {
    const [p] = await createPlayers(other, 1, 'Alheio');
    const t = await createTournament(lol);
    expect(await db.asUser(lol, `select * from public.lol_players where id = $1`, [p])).toHaveLength(0);
    await expect(
      db.asUser(lol, `insert into public.lol_tournament_players (tournament_id, player_id) values ($1, $2)`, [t.id, p]),
    ).rejects.toThrow(/row-level security/i);
    expect(await db.asUser(other, `select * from public.lol_tournaments where id = $1`, [t.id])).toHaveLength(0);
    await expect(db.asUser(other, `select public.lol_save_teams($1, '[]'::jsonb)`, [t.id])).rejects.toThrow(/NOT_FOUND/);
  });

  it('validates player data', async () => {
    await expect(
      db.asUser(lol, `insert into public.lol_players (name, tier, division) values ('X', 'gold', null)`),
    ).rejects.toThrow(/lol_players_division_by_tier/);
    await expect(
      db.asUser(lol, `insert into public.lol_players (name, tier, division) values ('X', 'master', 1)`),
    ).rejects.toThrow(/lol_players_division_by_tier/);
    await expect(db.asUser(lol, `insert into public.lol_players (name, riot_id) values ('X', 'semtag')`)).rejects.toThrow();
  });

  it('a restriction pair is unique regardless of order', async () => {
    const [a, b] = await createPlayers(lol, 2, 'Par');
    await db.asUser(lol, `insert into public.lol_player_restrictions (player_a_id, player_b_id) values ($1, $2)`, [a, b]);
    await expect(
      db.asUser(lol, `insert into public.lol_player_restrictions (player_a_id, player_b_id) values ($1, $2)`, [b, a]),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe('teams', () => {
  it('saves drawn teams; players not listed become reserves', async () => {
    const { t, players, teams } = await setupWithTeams(2, 'round_robin', 2);
    expect(teams).toHaveLength(2);
    const roster = await db.asUser<{ player_id: string; team_id: string | null; assigned_role: string | null }>(
      lol,
      `select player_id, team_id, assigned_role from public.lol_tournament_players where tournament_id = $1`,
      [t.id],
    );
    expect(roster.filter((r) => r.team_id)).toHaveLength(10);
    expect(roster.filter((r) => !r.team_id).map((r) => r.player_id).sort()).toEqual(players.slice(10).sort());
    const [status] = await db.asUser<{ status: string }>(lol, `select status from public.lol_tournaments where id = $1`, [t.id]);
    expect(status!.status).toBe('teams_ready');
  });

  it('rejects wrong team counts, duplicates, oversized teams and foreign players', async () => {
    const players = await createPlayers(lol, 11);
    const t = await createTournament(lol, { teamCount: 2 });
    await enroll(lol, t.id, players.slice(0, 10));
    await expect(saveTeams(lol, t.id, teamsPayload(players, 1))).rejects.toThrow(/TEAM_COUNT_MISMATCH/);
    const dup = teamsPayload(players, 2);
    dup[1]!.players[0] = dup[0]!.players[0]!;
    await expect(saveTeams(lol, t.id, dup)).rejects.toThrow(/DUPLICATE_PLAYER/);
    const big = teamsPayload(players, 2);
    big[0]!.players.push({ player_id: players[10]!, role: 'mid' });
    await expect(saveTeams(lol, t.id, big)).rejects.toThrow(/TEAM_TOO_LARGE/);
    const foreign = teamsPayload(players, 2);
    foreign[0]!.players[0] = { player_id: players[10]!, role: 'top' };
    await expect(saveTeams(lol, t.id, foreign)).rejects.toThrow(/PLAYER_NOT_IN_TOURNAMENT/);
  });

  it('teams can be renamed; the captain must belong to the team', async () => {
    const { players, teams } = await setupWithTeams(2);
    await db.asUser(lol, `update public.lol_teams set name = 'Os Brabos', captain_player_id = $2 where id = $1`, [teams[0], players[0]]);
    await expect(
      db.asUser(lol, `update public.lol_teams set captain_player_id = $2 where id = $1`, [teams[0], players[7]]),
    ).rejects.toThrow(/CAPTAIN_NOT_IN_TEAM/);
    // team creation and roster changes go through RPCs only
    await expect(db.asUser(lol, `update public.lol_tournament_players set team_id = null`)).rejects.toThrow(/permission denied/i);
  });

  it('moves and swaps players, keeping teams at most 5', async () => {
    const { t, players, teams } = await setupWithTeams(2, 'round_robin', 1);
    const reserve = players[10]!;
    await expect(
      db.asUser(lol, `select public.lol_move_player($1, $2, $3, 'mid')`, [t.id, reserve, teams[0]]),
    ).rejects.toThrow(/TEAM_FULL/);
    await db.asUser(lol, `select public.lol_swap_players($1, $2, $3)`, [t.id, reserve, players[2]]);
    const rows = await db.asUser<{ player_id: string; team_id: string | null; assigned_role: string | null }>(
      lol,
      `select player_id, team_id, assigned_role from public.lol_tournament_players where tournament_id = $1 and player_id in ($2, $3)`,
      [t.id, reserve, players[2]],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.player_id, r]));
    expect(byId[reserve]).toMatchObject({ team_id: teams[0], assigned_role: 'mid' });
    expect(byId[players[2]!]).toMatchObject({ team_id: null, assigned_role: null });
    // move a player to reserves, then another into the free slot
    await db.asUser(lol, `select public.lol_move_player($1, $2, null, null)`, [t.id, players[5]]);
    await db.asUser(lol, `select public.lol_move_player($1, $2, $3, 'top')`, [t.id, players[2], teams[1]]);
    // captaincy is dropped when the captain leaves the team
    await db.asUser(lol, `update public.lol_teams set captain_player_id = $2 where id = $1`, [teams[1], players[2]]);
    await db.asUser(lol, `select public.lol_move_player($1, $2, null, null)`, [t.id, players[2]]);
    const [team] = await db.admin<{ captain_player_id: string | null }>(`select captain_player_id from public.lol_teams where id = $1`, [teams[1]]);
    expect(team!.captain_player_id).toBeNull();
  });
});

describe('matches and results', () => {
  it('round robin: results update status; league champion is set at the end', async () => {
    const { t, teams } = await setupWithTeams(3, 'round_robin');
    const planned = roundRobinMatches(teams, { legs: 1, bestOf: 3, stage: 'league' });
    await db.asUser(lol, `select public.lol_save_matches($1, 'all', $2::jsonb)`, [t.id, JSON.stringify(planned)]);
    const matches = await db.admin<{ id: string }>(`select id from public.lol_matches where tournament_id = $1 order by round, position`, [t.id]);
    expect(matches).toHaveLength(3);
    // a Bo3 needs exactly 2 wins
    await expect(db.asUser(lol, `select public.lol_report_result($1, 1, 0)`, [matches[0]!.id])).rejects.toThrow(/INVALID_SCORE/);
    await expect(db.asUser(lol, `select public.lol_report_result($1, 2, 2)`, [matches[0]!.id])).rejects.toThrow(/INVALID_SCORE/);
    await expect(db.asUser(lol, `select public.lol_set_champion($1, $2)`, [t.id, teams[0]])).rejects.toThrow(/NOT_ALLOWED/);
    for (const m of matches) await db.asUser(lol, `select public.lol_report_result($1, 2, 1)`, [m.id]);
    const [row] = await db.admin<{ status: string }>(`select status from public.lol_tournaments where id = $1`, [t.id]);
    expect(row!.status).toBe('finished');
    await db.asUser(lol, `select public.lol_set_champion($1, $2)`, [t.id, teams[0]]);
    // teams cannot be redrawn once matches exist
    await expect(saveTeams(lol, t.id, [])).rejects.toThrow(/SCHEDULE_EXISTS/);
    // clearing a result reopens the tournament
    await db.asUser(lol, `select public.lol_clear_result($1)`, [matches[0]!.id]);
    const [after] = await db.admin<{ status: string; champion_team_id: string | null }>(
      `select status, champion_team_id from public.lol_tournaments where id = $1`,
      [t.id],
    );
    expect(after).toMatchObject({ status: 'in_progress', champion_team_id: null });
    // an empty schedule clears the matches and allows a redraw
    await expect(
      db.asUser(lol, `select public.lol_save_matches($1, 'all', '[]'::jsonb)`, [t.id]),
    ).rejects.toThrow(/RESULTS_EXIST/);
    await db.asUser(lol, `select public.lol_clear_result(id) from public.lol_matches where tournament_id = $1 and completed_at is not null`, [t.id]);
    await db.asUser(lol, `select public.lol_save_matches($1, 'all', '[]'::jsonb)`, [t.id]);
    const [cleared] = await db.admin<{ status: string; n: number }>(
      `select status, (select count(*)::int from public.lol_matches where tournament_id = $1) as n from public.lol_tournaments where id = $1`,
      [t.id],
    );
    expect(cleared).toMatchObject({ status: 'teams_ready', n: 0 });
  });

  it('single elimination: byes advance automatically, winners move on, the final sets the champion', async () => {
    const { t, teams } = await setupWithTeams(3, 'single_elimination');
    const planned = singleEliminationMatches(teams, { bestOf: 1, finalBestOf: 3 });
    await db.asUser(lol, `select public.lol_save_matches($1, 'all', $2::jsonb)`, [t.id, JSON.stringify(planned)]);
    type M = { id: string; round: number; position: number; team_a_id: string | null; team_b_id: string | null; winner_team_id: string | null; is_bye: boolean };
    const load = () => db.admin<M>(`select * from public.lol_matches where tournament_id = $1 order by round, position`, [t.id]);
    let ms = await load();
    const bye = ms.find((m) => m.is_bye)!;
    expect(bye.winner_team_id).toBe(teams[0]);
    let final = ms.find((m) => m.round === 2)!;
    expect(final.team_a_id).toBe(teams[0]);
    expect(final.team_b_id).toBeNull();
    await expect(db.asUser(lol, `select public.lol_report_result($1, 2, 0)`, [final.id])).rejects.toThrow(/MATCH_NOT_READY/);
    await expect(db.asUser(lol, `select public.lol_report_result($1, 1, 0)`, [bye.id])).rejects.toThrow(/MATCH_NOT_READY/);

    const semi = ms.find((m) => m.round === 1 && !m.is_bye)!;
    await db.asUser(lol, `select public.lol_report_result($1, 0, 1)`, [semi.id]);
    ms = await load();
    final = ms.find((m) => m.round === 2)!;
    expect(final.team_b_id).toBe(semi.team_b_id);

    await db.asUser(lol, `select public.lol_report_result($1, 2, 1)`, [final.id]);
    const [row] = await db.admin<{ status: string; champion_team_id: string }>(
      `select status, champion_team_id from public.lol_tournaments where id = $1`,
      [t.id],
    );
    expect(row).toMatchObject({ status: 'finished', champion_team_id: teams[0] });

    // the semifinal cannot change its winner after the final was played
    await expect(db.asUser(lol, `select public.lol_report_result($1, 1, 0)`, [semi.id])).rejects.toThrow(/NEXT_MATCH_PLAYED/);
    await expect(db.asUser(lol, `select public.lol_clear_result($1)`, [semi.id])).rejects.toThrow(/NEXT_MATCH_PLAYED/);
    // correcting the score with the same winner is allowed
    await db.asUser(lol, `select public.lol_report_result($1, 0, 1)`, [semi.id]);
    // schedule cannot be replaced once results exist
    await expect(
      db.asUser(lol, `select public.lol_save_matches($1, 'all', $2::jsonb)`, [t.id, JSON.stringify(planned)]),
    ).rejects.toThrow(/RESULTS_EXIST/);
  });

  it('results and schedule are only writable through RPCs by the owner', async () => {
    const { t, teams } = await setupWithTeams(2, 'round_robin');
    const planned = roundRobinMatches(teams, { legs: 1, bestOf: 1, stage: 'league' });
    await db.asUser(lol, `select public.lol_save_matches($1, 'all', $2::jsonb)`, [t.id, JSON.stringify(planned)]);
    const [m] = await db.admin<{ id: string }>(`select id from public.lol_matches where tournament_id = $1`, [t.id]);
    await expect(db.asUser(lol, `update public.lol_matches set score_a = 1 where id = $1`, [m!.id])).rejects.toThrow(/permission denied/i);
    await db.asUser(lol, `update public.lol_matches set scheduled_at = '2026-12-20T20:00:00Z' where id = $1`, [m!.id]);
    await expect(db.asUser(other, `select public.lol_report_result($1, 1, 0)`, [m!.id])).rejects.toThrow(/NOT_FOUND/);
    await expect(db.asUser(gift, `select public.lol_report_result($1, 1, 0)`, [m!.id])).rejects.toThrow(/permission denied|NOT_ALLOWED/);
  });
});

describe('public view', () => {
  it('returns teams, players and matches without private data', async () => {
    const { t } = await setupWithTeams(2, 'round_robin', 1);
    await db.asUser(lol, `update public.lol_players set notes = 'anotação privada' where owner_id = $1`, [lol]);
    const [res] = await db.asAnon<{ r: Record<string, unknown> }>(`select public.lol_get_public_view($1) as r`, [t.public_slug]);
    const view = res!.r as { status: string; teams: Array<{ players: unknown[] }>; reserves: unknown[]; matches: unknown[] };
    expect(view.status).toBe('ok');
    expect(view.teams).toHaveLength(2);
    expect(view.teams[0]!.players).toHaveLength(5);
    expect(view.reserves).toHaveLength(1);
    const json = JSON.stringify(view);
    expect(json).not.toContain('anotação privada');
    expect(json).not.toContain(lol);
    expect(json).not.toContain('owner_id');
  });

  it('rejects unknown or malformed links and old links after regeneration', async () => {
    const t = await createTournament(lol);
    const [bad] = await db.asAnon<{ r: { status: string } }>(`select public.lol_get_public_view('nope') as r`);
    expect(bad!.r.status).toBe('invalid');
    const [res] = await db.asUser<{ r: string }>(lol, `select public.lol_regenerate_public_link($1) as r`, [t.id]);
    expect(res!.r).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const [old] = await db.asAnon<{ r: { status: string } }>(`select public.lol_get_public_view($1) as r`, [t.public_slug]);
    expect(old!.r.status).toBe('invalid');
    const [fresh] = await db.asAnon<{ r: { status: string } }>(`select public.lol_get_public_view($1) as r`, [res!.r]);
    expect(fresh!.r.status).toBe('ok');
  });

  it('anon has no direct access to LoL tables', async () => {
    for (const table of ['lol_players', 'lol_tournaments', 'lol_teams', 'lol_matches', 'lol_tournament_players', 'module_access']) {
      await expect(db.asAnon(`select * from public.${table}`)).rejects.toThrow(/permission denied/i);
    }
  });
});
