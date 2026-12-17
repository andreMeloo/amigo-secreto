import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb, createEventFixture } from './harness';

let db: TestDb;
let alice: string; // organizer A
let bob: string; // organizer B (attacker)

beforeAll(async () => {
  db = await TestDb.create();
  alice = await db.createUser('alice@example.test');
  bob = await db.createUser('bob@example.test');
});
afterAll(async () => {
  await db.close();
});

const PERMISSION_DENIED = /permission denied/i;

describe('function exposure (no endpoint returns the complete mapping)', () => {
  it('anon can execute only the five public functions', async () => {
    const rows = await db.admin<{ fn: string }>(
      `select n.nspname || '.' || p.proname as fn
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private')
          and has_function_privilege('anon', p.oid, 'execute')
        order by 1`,
    );
    expect(rows.map((r) => r.fn)).toEqual([
      'public.get_registration_form',
      'public.get_reveal_landing',
      'public.lol_get_public_view',
      'public.reveal_results',
      'public.submit_registration',
    ]);
  });

  it('authenticated can execute only the expected public functions', async () => {
    const rows = await db.admin<{ fn: string }>(
      `select p.proname as fn
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
        order by 1`,
    );
    expect(rows.map((r) => r.fn)).toEqual(
      [
        'add_participant_to_drawn_category',
        'archive_event',
        'create_registration_link',
        'delete_event',
        'generate_access_links',
        'get_link_statuses',
        'get_registration_form',
        'get_registration_link_status',
        'get_reveal_landing',
        'lol_clear_result',
        'lol_get_public_view',
        'lol_move_player',
        'lol_regenerate_public_link',
        'lol_report_result',
        'lol_save_matches',
        'lol_save_teams',
        'lol_set_champion',
        'lol_swap_players',
        'perform_draw',
        'preview_draw',
        'regenerate_access_link',
        'reset_draw',
        'reveal_results',
        'revoke_registration_link',
        'submit_registration',
        'unarchive_event',
      ].sort(),
    );
  });

  it('API roles have no privileges on sensitive tables', async () => {
    for (const table of ['draw_assignments', 'participant_access_tokens', 'registration_links', 'rate_limits']) {
      for (const role of ['anon', 'authenticated']) {
        const [row] = await db.admin<{ any: boolean }>(
          `select has_any_column_privilege($1, $2, 'SELECT') or has_table_privilege($1, $2, 'INSERT')
               or has_table_privilege($1, $2, 'UPDATE') or has_table_privilege($1, $2, 'DELETE') as any`,
          [role, `public.${table}`],
        );
        expect(row!.any, `${role} on ${table}`).toBe(false);
      }
    }
  });

  it('the event owner cannot read draw assignments, even of their own event', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno', 'Carla'] });
    await db.asUser(alice, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, Object.values(fx.categoryIds)]);
    await expect(db.asUser(alice, `select * from public.draw_assignments`)).rejects.toThrow(PERMISSION_DENIED);
    await expect(db.asUser(alice, `select * from public.participant_access_tokens`)).rejects.toThrow(PERMISSION_DENIED);
    await expect(db.asAnon(`select * from public.draw_assignments`)).rejects.toThrow(PERMISSION_DENIED);
  });

  it('organizer RPC responses never include participant assignments', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno', 'Carla', 'Davi'] });
    const [drawRes] = await db.asUser<{ r: unknown }>(alice, `select public.perform_draw($1, $2::uuid[]) as r`, [
      fx.eventId,
      Object.values(fx.categoryIds),
    ]);
    const [preview] = await db.asUser<{ r: unknown }>(alice, `select public.preview_draw($1) as r`, [fx.eventId]);
    const [links] = await db.asUser<{ r: unknown }>(alice, `select public.generate_access_links($1) as r`, [fx.eventId]);
    const drawJson = JSON.stringify(drawRes!.r);
    const previewJson = JSON.stringify(preview!.r);
    for (const id of Object.values(fx.participantIds)) {
      expect(drawJson).not.toContain(id);
      expect(previewJson).not.toContain(id);
    }
    // links response maps participant -> token only (no recipient data)
    const linkRows = (links!.r as { links: Array<Record<string, unknown>> }).links;
    for (const l of linkRows) expect(Object.keys(l).sort()).toEqual(['participant_id', 'token']);
  });
});

describe('organizer isolation (RLS)', () => {
  it('an organizer cannot see or modify another organizer’s events', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno'] });
    expect(await db.asUser(bob, `select * from public.events where id = $1`, [fx.eventId])).toHaveLength(0);
    expect(await db.asUser(bob, `select * from public.participants where event_id = $1`, [fx.eventId])).toHaveLength(0);
    const updated = await db.asUser(bob, `update public.events set name = 'Hackeado' where id = $1 returning id`, [
      fx.eventId,
    ]);
    expect(updated).toHaveLength(0);
    await expect(
      db.asUser(bob, `insert into public.participants (event_id, full_name) values ($1, 'Intruso')`, [fx.eventId]),
    ).rejects.toThrow(/row-level security/i);
  });

  it('another organizer cannot draw, preview, generate links or reset', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno', 'Carla'] });
    const cat = Object.values(fx.categoryIds)[0]!;
    await expect(db.asUser(bob, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [cat]])).rejects.toThrow(
      /NOT_FOUND/,
    );
    await expect(db.asUser(bob, `select public.preview_draw($1)`, [fx.eventId])).rejects.toThrow(/NOT_FOUND/);
    await db.asUser(alice, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [cat]]);
    await expect(db.asUser(bob, `select public.generate_access_links($1)`, [fx.eventId])).rejects.toThrow(/NOT_FOUND/);
    await expect(
      db.asUser(bob, `select public.regenerate_access_link($1)`, [fx.participantIds['Ana']]),
    ).rejects.toThrow(/NOT_FOUND/);
    await expect(db.asUser(bob, `select public.reset_draw($1, 'REFAZER SORTEIO')`, [cat])).rejects.toThrow(/NOT_FOUND/);
    await expect(db.asUser(bob, `select public.delete_event($1, 'Natal de Teste')`, [fx.eventId])).rejects.toThrow(
      /NOT_FOUND/,
    );
  });

  it('anonymous visitors cannot read any table directly', async () => {
    for (const table of ['events', 'participants', 'gift_exchange_categories', 'draws', 'reveal_events']) {
      await expect(db.asAnon(`select * from public.${table}`)).rejects.toThrow(PERMISSION_DENIED);
    }
    await expect(db.asAnon(`select public.perform_draw(gen_random_uuid(), '{}')`)).rejects.toThrow(PERMISSION_DENIED);
    await expect(db.asAnon(`select public.generate_access_links(gen_random_uuid())`)).rejects.toThrow(
      PERMISSION_DENIED,
    );
  });

  it('cross-event references are rejected by composite foreign keys', async () => {
    const e1 = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno'], name: 'Evento 1' });
    const e2 = await createEventFixture(db, alice, { participants: ['Caio', 'Duda'], name: 'Evento 2' });
    // participant of event 1 into a category of event 2
    await expect(
      db.asUser(alice, `insert into public.category_participants (event_id, category_id, participant_id) values ($1, $2, $3)`, [
        e2.eventId,
        Object.values(e2.categoryIds)[0],
        e1.participantIds['Ana'],
      ]),
    ).rejects.toThrow(/foreign key/i);
    // restriction mixing events
    await expect(
      db.asUser(
        alice,
        `insert into public.draw_restrictions (event_id, giver_participant_id, receiver_participant_id) values ($1, $2, $3)`,
        [e1.eventId, e1.participantIds['Ana'], e2.participantIds['Caio']],
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('organizers cannot tamper with revelation tracking or draw status columns', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno'] });
    await expect(
      db.asUser(alice, `update public.participants set reveal_count = 5 where id = $1`, [fx.participantIds['Ana']]),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      db.asUser(alice, `update public.participants set first_revealed_at = now() where id = $1`, [
        fx.participantIds['Ana'],
      ]),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      db.asUser(alice, `update public.gift_exchange_categories set drawn_at = now() where event_id = $1`, [fx.eventId]),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      db.asUser(alice, `update public.events set status = 'draw_completed' where id = $1`, [fx.eventId]),
    ).rejects.toThrow(/INVALID_STATUS_TRANSITION/);
    await expect(db.asUser(alice, `delete from public.events where id = $1`, [fx.eventId])).rejects.toThrow(
      PERMISSION_DENIED,
    );
  });
});

describe('lifecycle protection', () => {
  it('locks memberships, participants, categories and restrictions after the draw', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno', 'Carla'] });
    const cat = Object.values(fx.categoryIds)[0]!;
    await db.asUser(alice, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [cat]]);
    const p = fx.participantIds;

    await expect(
      db.asUser(alice, `delete from public.category_participants where participant_id = $1`, [p['Ana']]),
    ).rejects.toThrow(/CATEGORY_DRAWN/);
    await expect(db.asUser(alice, `delete from public.participants where id = $1`, [p['Ana']])).rejects.toThrow(
      /PARTICIPANT_IN_DRAWN_CATEGORY/,
    );
    await expect(db.asUser(alice, `delete from public.gift_exchange_categories where id = $1`, [cat])).rejects.toThrow(
      /CATEGORY_DRAWN/,
    );
    const [newP] = await db.asUser<{ id: string }>(
      alice,
      `insert into public.participants (event_id, full_name) values ($1, 'Tardio') returning id`,
      [fx.eventId],
    );
    await expect(
      db.asUser(alice, `insert into public.category_participants (event_id, category_id, participant_id) values ($1, $2, $3)`, [
        fx.eventId,
        cat,
        newP!.id,
      ]),
    ).rejects.toThrow(/CATEGORY_DRAWN/);
    await expect(
      db.asUser(
        alice,
        `insert into public.draw_restrictions (event_id, category_id, giver_participant_id, receiver_participant_id) values ($1, $2, $3, $4)`,
        [fx.eventId, cat, p['Ana'], p['Bruno']],
      ),
    ).rejects.toThrow(/CATEGORY_DRAWN/);

    // Non-structural edits remain possible (e.g. fixing a phone number).
    const ok = await db.asUser(alice, `update public.participants set whatsapp_phone = '5585999990000' where id = $1 returning id`, [
      p['Ana'],
    ]);
    expect(ok).toHaveLength(1);
  });

  it('archived events are read-only and cannot be drawn', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno'] });
    await db.asUser(alice, `select public.archive_event($1)`, [fx.eventId]);
    await expect(
      db.asUser(alice, `insert into public.participants (event_id, full_name) values ($1, 'Novo')`, [fx.eventId]),
    ).rejects.toThrow(/EVENT_ARCHIVED/);
    await expect(db.asUser(alice, `update public.events set name = 'Outro' where id = $1`, [fx.eventId])).rejects.toThrow(
      /EVENT_ARCHIVED/,
    );
    await expect(
      db.asUser(alice, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, Object.values(fx.categoryIds)]),
    ).rejects.toThrow(/EVENT_ARCHIVED/);
    // still readable
    expect(await db.asUser(alice, `select * from public.participants where event_id = $1`, [fx.eventId])).toHaveLength(2);
    await db.asUser(alice, `select public.unarchive_event($1)`, [fx.eventId]);
    const [row] = await db.asUser<{ status: string }>(alice, `select status from public.events where id = $1`, [
      fx.eventId,
    ]);
    expect(row!.status).toBe('draft');
  });

  it('deleting an event requires typing its name and removes all personal data', async () => {
    const fx = await createEventFixture(db, alice, { participants: ['Ana', 'Bruno'], name: 'Evento Para Apagar' });
    await db.asUser(alice, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, Object.values(fx.categoryIds)]);
    await db.asUser(alice, `select public.generate_access_links($1)`, [fx.eventId]);
    await expect(db.asUser(alice, `select public.delete_event($1, 'errado')`, [fx.eventId])).rejects.toThrow(
      /CONFIRMATION_REQUIRED/,
    );
    await db.asUser(alice, `select public.delete_event($1, 'evento para apagar')`, [fx.eventId]);
    for (const table of ['participants', 'draws', 'participant_access_tokens', 'category_participants']) {
      expect(await db.admin(`select 1 from public.${table} where event_id = $1`, [fx.eventId]), table).toHaveLength(0);
    }
  });
});

describe('fallback algorithm properties', () => {
  it('constrained matching always returns valid assignments and can reach every valid assignment', async () => {
    // 4 people, forbidden: 1->2 and 3->4 (directional). Enumerate valid permutations.
    const n = 4;
    const forbidden = new Set(['1>2', '3>4']);
    const allowed: boolean[] = [];
    for (let i = 1; i <= n; i++) for (let j = 1; j <= n; j++) allowed.push(i !== j && !forbidden.has(`${i}>${j}`));

    const valid = new Set<string>();
    const permute = (arr: number[], k: number) => {
      if (k === arr.length) {
        if (arr.every((r, idx) => allowed[idx * n + (r - 1)])) valid.add(arr.join(','));
        return;
      }
      for (let i = k; i < arr.length; i++) {
        [arr[k], arr[i]] = [arr[i]!, arr[k]!];
        permute(arr, k + 1);
        [arr[k], arr[i]] = [arr[i]!, arr[k]!];
      }
    };
    permute([1, 2, 3, 4], 0);

    const rows = await db.admin<{ assignment: number[]; method: string }>(
      `select (private.compute_assignment(4, $1::boolean[], 0)).* from generate_series(1, 300)`,
      [allowed],
    );
    const seen = new Set<string>();
    for (const row of rows) {
      expect(row.method).toBe('constrained_matching');
      expect(valid.has(row.assignment.join(','))).toBe(true);
      seen.add(row.assignment.join(','));
    }
    expect(seen).toEqual(valid);
  });
});
