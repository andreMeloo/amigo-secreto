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

type Pair = { giver: string; receiver: string };

function expectValidAssignment(pairs: Pair[], participantIds: string[], forbidden: Pair[] = []) {
  expect(pairs).toHaveLength(participantIds.length);
  const givers = new Set(pairs.map((p) => p.giver));
  const receivers = new Set(pairs.map((p) => p.receiver));
  // each participant gives exactly once and receives exactly once
  expect(givers).toEqual(new Set(participantIds));
  expect(receivers).toEqual(new Set(participantIds));
  for (const pair of pairs) {
    expect(pair.giver).not.toBe(pair.receiver);
    for (const f of forbidden) {
      expect(pair.giver === f.giver && pair.receiver === f.receiver, 'restriction violated').toBe(false);
    }
  }
}

async function draw(eventId: string, categoryIds: string[], user = owner) {
  const [row] = await db.asUser<{ r: { status: string; categories: Array<{ method: string }> } }>(
    user,
    `select public.perform_draw($1, $2::uuid[]) as r`,
    [eventId, categoryIds],
  );
  return row!.r;
}

async function addRestriction(
  eventId: string,
  giver: string,
  receiver: string,
  bidirectional: boolean,
  categoryId: string | null = null,
) {
  await db.asUser(
    owner,
    `insert into public.draw_restrictions (event_id, category_id, giver_participant_id, receiver_participant_id, is_bidirectional)
     values ($1, $2, $3, $4, $5)`,
    [eventId, categoryId, giver, receiver, bidirectional],
  );
}

describe('draw engine — basic cases', () => {
  it('draws two participants (each draws the other)', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno'] });
    const cat = fx.categoryIds['Amigo Doce']!;
    const result = await draw(fx.eventId, [cat]);
    expect(result.status).toBe('ok');
    const pairs = await readAssignments(db, cat);
    expectValidAssignment(pairs, Object.values(fx.participantIds));
    expect(pairs.find((p) => p.giver === fx.participantIds['Ana'])!.receiver).toBe(fx.participantIds['Bruno']);
  });

  it('draws three participants correctly many times', async () => {
    for (let i = 0; i < 15; i++) {
      const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla'] });
      const cat = fx.categoryIds['Amigo Doce']!;
      await draw(fx.eventId, [cat]);
      expectValidAssignment(await readAssignments(db, cat), Object.values(fx.participantIds));
    }
  });

  it('draws many participants (60) with exactly-uniform rejection sampling', async () => {
    const fx = await createEventFixture(db, owner, { participants: names(60) });
    const cat = fx.categoryIds['Amigo Doce']!;
    const result = await draw(fx.eventId, [cat]);
    expect(result.categories[0]!.method).toBe('rejection_sampling');
    expectValidAssignment(await readAssignments(db, cat), Object.values(fx.participantIds));
  });

  it('marks the category as drawn and updates the event status', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla'] });
    const cat = fx.categoryIds['Amigo Doce']!;
    await draw(fx.eventId, [cat]);
    const [row] = await db.asUser<{ drawn_at: string | null; status: string }>(
      owner,
      `select c.drawn_at, e.status from public.gift_exchange_categories c join public.events e on e.id = c.event_id where c.id = $1`,
      [cat],
    );
    expect(row!.drawn_at).not.toBeNull();
    expect(row!.status).toBe('draw_completed');
  });
});

describe('draw engine — restrictions', () => {
  it('respects directional restrictions', async () => {
    for (let i = 0; i < 12; i++) {
      const fx = await createEventFixture(db, owner, { participants: ['João', 'Maria', 'Pedro'] });
      const p = fx.participantIds;
      const cat = fx.categoryIds['Amigo Doce']!;
      await addRestriction(fx.eventId, p['João']!, p['Maria']!, false);
      await draw(fx.eventId, [cat]);
      expectValidAssignment(await readAssignments(db, cat), Object.values(p), [
        { giver: p['João']!, receiver: p['Maria']! },
      ]);
    }
  });

  it('respects bidirectional restrictions (couples)', async () => {
    for (let i = 0; i < 12; i++) {
      const fx = await createEventFixture(db, owner, { participants: ['João', 'Maria', 'Pedro', 'Ana'] });
      const p = fx.participantIds;
      const cat = fx.categoryIds['Amigo Doce']!;
      await addRestriction(fx.eventId, p['João']!, p['Maria']!, true);
      await addRestriction(fx.eventId, p['Pedro']!, p['Ana']!, true);
      await draw(fx.eventId, [cat]);
      expectValidAssignment(await readAssignments(db, cat), Object.values(p), [
        { giver: p['João']!, receiver: p['Maria']! },
        { giver: p['Maria']!, receiver: p['João']! },
        { giver: p['Pedro']!, receiver: p['Ana']! },
        { giver: p['Ana']!, receiver: p['Pedro']! },
      ]);
    }
  });

  it('applies category-specific restrictions only to that category', async () => {
    let havaianaHadForbiddenPair = false;
    for (let i = 0; i < 10; i++) {
      const fx = await createEventFixture(db, owner, {
        participants: ['Ana', 'Bruno', 'Carla'],
        categories: ['Amigo Doce', 'Amigo Havaiana'],
      });
      const p = fx.participantIds;
      const doce = fx.categoryIds['Amigo Doce']!;
      const hav = fx.categoryIds['Amigo Havaiana']!;
      // Only valid cycle in Amigo Doce: Ana -> Carla -> Bruno -> Ana.
      await addRestriction(fx.eventId, p['Ana']!, p['Bruno']!, false, doce);
      await addRestriction(fx.eventId, p['Carla']!, p['Ana']!, false, doce);
      await draw(fx.eventId, [doce, hav]);
      const docePairs = await readAssignments(db, doce);
      expectValidAssignment(docePairs, Object.values(p), [
        { giver: p['Ana']!, receiver: p['Bruno']! },
        { giver: p['Carla']!, receiver: p['Ana']! },
      ]);
      const havPairs = await readAssignments(db, hav);
      expectValidAssignment(havPairs, Object.values(p));
      if (havPairs.some((x) => x.giver === p['Ana'] && x.receiver === p['Bruno'])) havaianaHadForbiddenPair = true;
    }
    // In the unrestricted category the pair Ana -> Bruno must remain possible.
    expect(havaianaHadForbiddenPair).toBe(true);
  });

  it('uses the constrained matching fallback for heavily restricted configurations', async () => {
    // 9 people; each one may only draw the next two people in a circle.
    const people = names(9);
    const fx = await createEventFixture(db, owner, { participants: people });
    const ids = people.map((n) => fx.participantIds[n]!);
    const forbidden: Pair[] = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = 0; j < ids.length; j++) {
        const delta = (j - i + ids.length) % ids.length;
        if (i !== j && delta !== 1 && delta !== 2) {
          forbidden.push({ giver: ids[i]!, receiver: ids[j]! });
          await addRestriction(fx.eventId, ids[i]!, ids[j]!, false);
        }
      }
    }
    const cat = fx.categoryIds['Amigo Doce']!;
    const result = await draw(fx.eventId, [cat]);
    expect(['rejection_sampling', 'constrained_matching']).toContain(result.categories[0]!.method);
    expectValidAssignment(await readAssignments(db, cat), ids, forbidden);
  });
});

describe('draw engine — impossible configurations', () => {
  it('detects an impossible configuration and persists nothing', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno'] });
    const cat = fx.categoryIds['Amigo Doce']!;
    await addRestriction(fx.eventId, fx.participantIds['Ana']!, fx.participantIds['Bruno']!, false);

    const [preview] = await db.asUser<{ r: { categories: Array<{ feasible: boolean }> } }>(
      owner,
      `select public.preview_draw($1) as r`,
      [fx.eventId],
    );
    expect(preview!.r.categories[0]!.feasible).toBe(false);

    await expect(draw(fx.eventId, [cat])).rejects.toThrow(/DRAW_IMPOSSIBLE/);
    const draws = await db.admin(`select 1 from public.draws where category_id = $1`, [cat]);
    expect(draws).toHaveLength(0);
    expect(await readAssignments(db, cat)).toHaveLength(0);
  });

  it('detects impossibility hidden behind non-trivial restrictions (Hall violation)', async () => {
    // Ana and Bruno may only draw Carla -> impossible although every giver has a candidate.
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla', 'Davi'] });
    const p = fx.participantIds;
    for (const g of ['Ana', 'Bruno']) {
      for (const r of ['Ana', 'Bruno', 'Davi']) {
        if (g !== r) await addRestriction(fx.eventId, p[g]!, p[r]!, false);
      }
    }
    await expect(draw(fx.eventId, [fx.categoryIds['Amigo Doce']!])).rejects.toThrow(/DRAW_IMPOSSIBLE/);
  });

  it('rolls back every category when one of them is impossible', async () => {
    const fx = await createEventFixture(db, owner, {
      participants: ['Ana', 'Bruno'],
      categories: ['Amigo Doce', 'Amigo Havaiana'],
    });
    const hav = fx.categoryIds['Amigo Havaiana']!;
    await addRestriction(fx.eventId, fx.participantIds['Ana']!, fx.participantIds['Bruno']!, true, hav);
    await expect(draw(fx.eventId, Object.values(fx.categoryIds))).rejects.toThrow(/DRAW_IMPOSSIBLE/);
    const draws = await db.admin(`select 1 from public.draws where event_id = $1`, [fx.eventId]);
    expect(draws).toHaveLength(0);
  });

  it('requires at least two participants', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana'] });
    await expect(draw(fx.eventId, [fx.categoryIds['Amigo Doce']!])).rejects.toThrow(/NOT_ENOUGH_PARTICIPANTS/);
  });

  it('enforces self-assignment and duplicate-recipient prevention at the database level', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla'] });
    const cat = fx.categoryIds['Amigo Doce']!;
    await draw(fx.eventId, [cat]);
    const [d] = await db.admin<{ id: string }>(`select id from public.draws where category_id = $1`, [cat]);
    const p = fx.participantIds;
    // self assignment
    await expect(
      db.admin(
        `update public.draw_assignments set receiver_participant_id = giver_participant_id where draw_id = $1 and giver_participant_id = $2`,
        [d!.id, p['Ana']],
      ),
    ).rejects.toThrow();
    // duplicate recipient
    const pairs = await readAssignments(db, cat);
    const anaReceiver = pairs.find((x) => x.giver === p['Ana'])!.receiver;
    const other = pairs.find((x) => x.giver !== p['Ana'] && x.receiver !== anaReceiver)!;
    await expect(
      db.admin(
        `update public.draw_assignments set receiver_participant_id = $1 where draw_id = $2 and giver_participant_id = $3`,
        [anaReceiver, d!.id, other.giver],
      ),
    ).rejects.toThrow();
    // a second draw for the same category
    await expect(
      db.admin(
        `insert into public.draws (event_id, category_id, participant_count, method) values ($1, $2, 3, 'rejection_sampling')`,
        [fx.eventId, cat],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });
});

describe('draw engine — multiple categories', () => {
  it('handles participants in multiple categories with independent draws', async () => {
    const fx = await createEventFixture(db, owner, {
      participants: ['Ana', 'Bruno', 'Carla', 'Davi', 'Elisa'],
      categories: ['Amigo Doce'],
    });
    // Amigo Havaiana only for 3 of the 5 participants
    const [hav] = await db.asUser<{ id: string }>(
      owner,
      `insert into public.gift_exchange_categories (event_id, name) values ($1, 'Amigo Havaiana') returning id`,
      [fx.eventId],
    );
    const havMembers = ['Ana', 'Carla', 'Elisa'].map((n) => fx.participantIds[n]!);
    for (const id of havMembers) {
      await db.asUser(
        owner,
        `insert into public.category_participants (event_id, category_id, participant_id) values ($1, $2, $3)`,
        [fx.eventId, hav!.id, id],
      );
    }
    const doce = fx.categoryIds['Amigo Doce']!;
    await draw(fx.eventId, [doce]);
    const [mid] = await db.asUser<{ status: string }>(owner, `select status from public.events where id = $1`, [fx.eventId]);
    expect(mid!.status).toBe('registration_closed'); // partially drawn
    await draw(fx.eventId, [hav!.id]);

    expectValidAssignment(await readAssignments(db, doce), Object.values(fx.participantIds));
    expectValidAssignment(await readAssignments(db, hav!.id), havMembers);
    const [after] = await db.asUser<{ status: string }>(owner, `select status from public.events where id = $1`, [fx.eventId]);
    expect(after!.status).toBe('draw_completed');
  });

  it('allows the same recipient in different categories (not prohibited by default)', async () => {
    // With 2 participants per category, the recipient is necessarily the same in both.
    const fx = await createEventFixture(db, owner, {
      participants: ['Ana', 'Bruno'],
      categories: ['Amigo Doce', 'Amigo Havaiana'],
    });
    await draw(fx.eventId, Object.values(fx.categoryIds));
    const a = await readAssignments(db, fx.categoryIds['Amigo Doce']!);
    const b = await readAssignments(db, fx.categoryIds['Amigo Havaiana']!);
    expect(new Set(a.map((x) => `${x.giver}>${x.receiver}`))).toEqual(new Set(b.map((x) => `${x.giver}>${x.receiver}`)));
  });

  it('excludes pending (unapproved) participants from the draw', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla'] });
    await db.asUser(owner, `update public.participants set registration_status = 'pending' where id = $1`, [
      fx.participantIds['Carla'],
    ]);
    const cat = fx.categoryIds['Amigo Doce']!;
    await draw(fx.eventId, [cat]);
    expectValidAssignment(await readAssignments(db, cat), [fx.participantIds['Ana']!, fx.participantIds['Bruno']!]);
  });
});

describe('draw engine — repeated and concurrent requests', () => {
  it('rejects a repeated draw for the same category', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno', 'Carla'] });
    const cat = fx.categoryIds['Amigo Doce']!;
    await draw(fx.eventId, [cat]);
    const before = await readAssignments(db, cat);
    await expect(draw(fx.eventId, [cat])).rejects.toThrow(/DRAW_ALREADY_EXISTS/);
    expect(await readAssignments(db, cat)).toEqual(before);
  });

  it('concurrent draw requests produce exactly one draw', async () => {
    const fx = await createEventFixture(db, owner, { participants: names(8) });
    const cat = fx.categoryIds['Amigo Doce']!;
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => draw(fx.eventId, [cat])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter((x) => x.status === 'rejected')) {
      expect(String((r as PromiseRejectedResult).reason)).toMatch(/DRAW_ALREADY_EXISTS/);
    }
    const draws = await db.admin(`select 1 from public.draws where category_id = $1`, [cat]);
    expect(draws).toHaveLength(1);
    expect(await readAssignments(db, cat)).toHaveLength(8);
  });
});

describe('draw engine — randomness sanity', () => {
  it('produces different assignments across draws (not deterministic)', async () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const fx = await createEventFixture(db, owner, { participants: names(6) });
      const cat = fx.categoryIds['Amigo Doce']!;
      await draw(fx.eventId, [cat]);
      const pairs = await readAssignments(db, cat);
      const byName = Object.fromEntries(Object.entries(fx.participantIds).map(([n, id]) => [id, n]));
      outcomes.add(
        pairs
          .map((p) => `${byName[p.giver]}>${byName[p.receiver]}`)
          .sort()
          .join(','),
      );
    }
    // 265 possible derangements of 6; 10 identical outcomes would be astronomically unlikely.
    expect(outcomes.size).toBeGreaterThan(3);
  });

  it('random_int is within range and covers all values', async () => {
    const [row] = await db.admin<{ mn: number; mx: number; distinct: number }>(
      `select min(v) mn, max(v) mx, count(distinct v)::int as distinct
         from (select private.random_int(7) v from generate_series(1, 700)) s`,
    );
    expect(row!.mn).toBe(0);
    expect(row!.mx).toBe(6);
    expect(row!.distinct).toBe(7);
  });
});
