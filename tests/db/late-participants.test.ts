import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb, createEventFixture, names, readAssignments } from './harness';

let db: TestDb;
let owner: string;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.createUser('organizadora@example.test');
});
afterAll(async () => {
  await db.close();
});

async function drawnFixture(people: string[]) {
  const fx = await createEventFixture(db, owner, { participants: people });
  const cat = fx.categoryIds['Amigo Doce']!;
  await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [cat]]);
  const [links] = await db.asUser<{ r: { links: Array<{ participant_id: string; token: string }> } }>(
    owner,
    `select public.generate_access_links($1) as r`,
    [fx.eventId],
  );
  const tokens = Object.fromEntries(links!.r.links.map((l) => [l.participant_id, l.token]));
  return { ...fx, cat, tokens };
}

async function newParticipant(eventId: string, name: string) {
  const [p] = await db.asUser<{ id: string }>(
    owner,
    `insert into public.participants (event_id, full_name) values ($1, $2) returning id`,
    [eventId, name],
  );
  return p!.id;
}

function expectValid(pairs: Array<{ giver: string; receiver: string }>, ids: string[]) {
  expect(pairs).toHaveLength(ids.length);
  expect(new Set(pairs.map((p) => p.giver))).toEqual(new Set(ids));
  expect(new Set(pairs.map((p) => p.receiver))).toEqual(new Set(ids));
  for (const p of pairs) expect(p.giver).not.toBe(p.receiver);
}

describe('adding a participant after the draw', () => {
  it('inserts the newcomer into one pair, changing only one unrevealed giver', async () => {
    const fx = await drawnFixture(names(5));
    const before = await readAssignments(db, fx.cat);
    const late = await newParticipant(fx.eventId, 'Retardatária');

    const [res] = await db.asUser<{ r: Record<string, unknown> }>(
      owner,
      `select public.add_participant_to_drawn_category($1, $2) as r`,
      [fx.cat, late],
    );
    // the response never identifies the affected giver
    expect(res!.r).toEqual({ status: 'ok' });

    const after = await readAssignments(db, fx.cat);
    expectValid(after, [...Object.values(fx.participantIds), late]);
    const changed = before.filter((b) => after.find((a) => a.giver === b.giver)!.receiver !== b.receiver);
    expect(changed).toHaveLength(1);
    const g = changed[0]!;
    expect(after.find((a) => a.giver === g.giver)!.receiver).toBe(late);
    expect(after.find((a) => a.giver === late)!.receiver).toBe(g.receiver);

    // existing links keep working and nobody needs a new one
    const statuses = await db.asUser(owner, `select * from public.get_link_statuses($1)`, [fx.eventId]);
    expect(statuses).toHaveLength(5);
    const [gen] = await db.asUser<{ r: { links: unknown[] } }>(owner, `select public.generate_access_links($1) as r`, [fx.eventId]);
    expect(gen!.r.links).toHaveLength(1); // only the newcomer
  });

  it('never changes the result of someone who already revealed', async () => {
    const people = names(4);
    const fx = await drawnFixture(people);
    // three of four reveal -> only the remaining one may be changed
    const revealedIds = people.slice(0, 3).map((n) => fx.participantIds[n]!);
    for (const id of revealedIds) await db.asAnon(`select public.reveal_results($1)`, [fx.tokens[id]]);
    const before = await readAssignments(db, fx.cat);

    const late = await newParticipant(fx.eventId, 'Novo');
    await db.asUser(owner, `select public.add_participant_to_drawn_category($1, $2)`, [fx.cat, late]);
    const after = await readAssignments(db, fx.cat);
    for (const id of revealedIds) {
      expect(after.find((a) => a.giver === id)!.receiver).toBe(before.find((b) => b.giver === id)!.receiver);
    }
  });

  it('respects restrictions and reports when insertion is impossible', async () => {
    const fx = await drawnFixture(['Ana', 'Bruno']);
    const late = await newParticipant(fx.eventId, 'Caio');
    // Caio cannot draw nor be drawn by Ana, nor be drawn by Bruno -> impossible
    await db.asUser(
      owner,
      `insert into public.draw_restrictions (event_id, giver_participant_id, receiver_participant_id, is_bidirectional)
       values ($1, $2, $3, true), ($1, $4, $3, false)`,
      [fx.eventId, fx.participantIds['Ana'], late, fx.participantIds['Bruno']],
    );
    await expect(
      db.asUser(owner, `select public.add_participant_to_drawn_category($1, $2)`, [fx.cat, late]),
    ).rejects.toThrow(/INSERT_IMPOSSIBLE/);
    expect(await readAssignments(db, fx.cat)).toHaveLength(2);
  });

  it('rejects participants already in the category, pending ones and other organizers', async () => {
    const fx = await drawnFixture(['Ana', 'Bruno', 'Carla']);
    await expect(
      db.asUser(owner, `select public.add_participant_to_drawn_category($1, $2)`, [fx.cat, fx.participantIds['Ana']]),
    ).rejects.toThrow(/ALREADY_IN_CATEGORY/);

    const pending = await newParticipant(fx.eventId, 'Pendente');
    await db.asUser(owner, `update public.participants set registration_status = 'pending' where id = $1`, [pending]);
    await expect(
      db.asUser(owner, `select public.add_participant_to_drawn_category($1, $2)`, [fx.cat, pending]),
    ).rejects.toThrow(/PARTICIPANT_NOT_APPROVED/);

    const intruder = await db.createUser('intruso@example.test');
    const late = await newParticipant(fx.eventId, 'Davi');
    await expect(
      db.asUser(intruder, `select public.add_participant_to_drawn_category($1, $2)`, [fx.cat, late]),
    ).rejects.toThrow(/NOT_FOUND/);
  });
});
