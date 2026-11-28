import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb, createEventFixture, readAssignments } from './harness';

let db: TestDb;
let owner: string;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.createUser('organizadora@example.test');
});
afterAll(async () => {
  await db.close();
});

type Landing = {
  status: string;
  participant?: { name: string };
  categories?: Array<{ name: string; icon: string }>;
  has_revealed?: boolean;
};
type Reveal = {
  status: string;
  results?: Array<{ category: string; recipient: { name: string; full_name: string }; fields: Array<{ label: string; value: string }> }>;
  first_revealed_at?: string;
};

async function landing(token: string, ip?: string): Promise<Landing> {
  const [row] = await db.asAnon<{ r: Landing }>(`select public.get_reveal_landing($1) as r`, [token], ip);
  return row!.r;
}
async function reveal(token: string, ip?: string): Promise<Reveal> {
  const [row] = await db.asAnon<{ r: Reveal }>(`select public.reveal_results($1) as r`, [token], ip);
  return row!.r;
}
async function revealStats(participantId: string) {
  const [row] = await db.asUser<{ first_revealed_at: Date | null; last_revealed_at: Date | null; reveal_count: number }>(
    owner,
    `select first_revealed_at, last_revealed_at, reveal_count from public.participants where id = $1`,
    [participantId],
  );
  return row!;
}

async function drawnEventWithLinks(participants = ['Ana', 'Bruno', 'Carla'], categories = ['Amigo Doce']) {
  const fx = await createEventFixture(db, owner, { participants, categories });
  await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, Object.values(fx.categoryIds)]);
  const [res] = await db.asUser<{ r: { links: Array<{ participant_id: string; token: string }> } }>(
    owner,
    `select public.generate_access_links($1) as r`,
    [fx.eventId],
  );
  const tokens: Record<string, string> = {};
  for (const [name, id] of Object.entries(fx.participantIds)) {
    tokens[name] = res!.r.links.find((l) => l.participant_id === id)!.token;
  }
  return { ...fx, tokens };
}

describe('secret link generation', () => {
  it('generates one 256-bit token per participant and stores only its SHA-256 hash', async () => {
    const fx = await drawnEventWithLinks();
    const tokens = Object.values(fx.tokens);
    expect(new Set(tokens).size).toBe(3);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
      const hash = createHash('sha256').update(token).digest();
      const rows = await db.admin(`select 1 from public.participant_access_tokens where token_hash = $1`, [hash]);
      expect(rows).toHaveLength(1);
    }
    // the plaintext token is not stored anywhere in the tokens table
    const dump = JSON.stringify(await db.admin(`select * from public.participant_access_tokens where event_id = $1`, [fx.eventId]));
    for (const token of tokens) expect(dump).not.toContain(token);
  });

  it('does not generate links before the draw and does not duplicate active links', async () => {
    const fx = await createEventFixture(db, owner, { participants: ['Ana', 'Bruno'] });
    const [before] = await db.asUser<{ r: { links: unknown[] } }>(owner, `select public.generate_access_links($1) as r`, [
      fx.eventId,
    ]);
    expect(before!.r.links).toHaveLength(0);
    await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, Object.values(fx.categoryIds)]);
    const [first] = await db.asUser<{ r: { links: unknown[] } }>(owner, `select public.generate_access_links($1) as r`, [
      fx.eventId,
    ]);
    expect(first!.r.links).toHaveLength(2);
    const [second] = await db.asUser<{ r: { links: unknown[] } }>(owner, `select public.generate_access_links($1) as r`, [
      fx.eventId,
    ]);
    expect(second!.r.links).toHaveLength(0);
    const statuses = await db.asUser(owner, `select * from public.get_link_statuses($1)`, [fx.eventId]);
    expect(statuses).toHaveLength(2);
  });
});

describe('participant landing page', () => {
  it('shows event, name and categories without results and without counting a revelation', async () => {
    const fx = await drawnEventWithLinks(['Ana', 'Bruno', 'Carla'], ['Amigo Doce', 'Amigo Havaiana']);
    const res = await landing(fx.tokens['Ana']!);
    expect(res.status).toBe('ok');
    expect(res.participant!.name).toBe('Ana');
    expect(res.categories!.map((c) => c.name)).toEqual(['Amigo Doce', 'Amigo Havaiana']);
    expect(res.has_revealed).toBe(false);
    const json = JSON.stringify(res);
    expect(json).not.toContain('Bruno');
    expect(json).not.toContain('Carla');
    expect(json).not.toContain('results');
    const stats = await revealStats(fx.participantIds['Ana']!);
    expect(stats.reveal_count).toBe(0);
    expect(stats.first_revealed_at).toBeNull();
    expect(await db.admin(`select 1 from public.reveal_events where participant_id = $1`, [fx.participantIds['Ana']])).toHaveLength(0);
  });

  it('rejects invalid and malformed tokens with a generic status', async () => {
    expect((await landing(randomBytes(32).toString('base64url'))).status).toBe('invalid');
    expect((await landing('abc')).status).toBe('invalid');
    expect((await landing("' or 1=1 --")).status).toBe('invalid');
    expect((await reveal(randomBytes(32).toString('base64url'))).status).toBe('invalid');
  });
});

describe('revelation', () => {
  it('returns only the token owner’s results and records the first revelation', async () => {
    const fx = await drawnEventWithLinks(['Ana', 'Bruno', 'Carla', 'Davi']);
    const cat = Object.values(fx.categoryIds)[0]!;
    const pairs = await readAssignments(db, cat);
    const byId = Object.fromEntries(Object.entries(fx.participantIds).map(([n, id]) => [id, n]));
    const anaReceiver = byId[pairs.find((p) => p.giver === fx.participantIds['Ana'])!.receiver]!;

    const res = await reveal(fx.tokens['Ana']!);
    expect(res.status).toBe('ok');
    expect(res.results).toHaveLength(1);
    expect(res.results![0]!.recipient.full_name).toBe(anaReceiver);

    // nothing about other participants' assignments leaks
    const otherReceivers = pairs.filter((p) => p.giver !== fx.participantIds['Ana']);
    expect(otherReceivers.length).toBe(3);
    expect(JSON.stringify(res)).not.toContain(fx.participantIds['Bruno']!);

    const stats = await revealStats(fx.participantIds['Ana']!);
    expect(stats.reveal_count).toBe(1);
    expect(stats.first_revealed_at).not.toBeNull();
    // other participants not affected
    expect((await revealStats(fx.participantIds['Bruno']!)).reveal_count).toBe(0);
  });

  it('keeps the original first revelation timestamp on repeated revelations', async () => {
    const fx = await drawnEventWithLinks();
    const first = await reveal(fx.tokens['Bruno']!);
    const s1 = await revealStats(fx.participantIds['Bruno']!);
    await new Promise((r) => setTimeout(r, 20));
    const second = await reveal(fx.tokens['Bruno']!);
    const s2 = await revealStats(fx.participantIds['Bruno']!);
    expect(second.results).toEqual(first.results);
    expect(s2.first_revealed_at!.getTime()).toBe(s1.first_revealed_at!.getTime());
    expect(s2.last_revealed_at!.getTime()).toBeGreaterThanOrEqual(s1.last_revealed_at!.getTime());
    expect(s2.reveal_count).toBe(2);
    expect(await db.admin(`select 1 from public.reveal_events where participant_id = $1`, [fx.participantIds['Bruno']])).toHaveLength(2);
    expect((await landing(fx.tokens['Bruno']!)).has_revealed).toBe(true);
  });

  it('shows only the recipient information of the corresponding category', async () => {
    const fx = await createEventFixture(db, owner, {
      participants: ['Ana', 'Bruno'],
      categories: ['Amigo Doce', 'Amigo Havaiana'],
    });
    const doce = fx.categoryIds['Amigo Doce']!;
    const hav = fx.categoryIds['Amigo Havaiana']!;
    const [choc] = await db.asUser<{ id: string }>(
      owner,
      `insert into public.category_custom_fields (event_id, category_id, label) values ($1, $2, 'Chocolate favorito') returning id`,
      [fx.eventId, doce],
    );
    const [size] = await db.asUser<{ id: string }>(
      owner,
      `insert into public.category_custom_fields (event_id, category_id, label, field_type, options, is_required)
       values ($1, $2, 'Numeração', 'select', array['35/36','37/38','39/40'], true) returning id`,
      [fx.eventId, hav],
    );
    const bruno = fx.participantIds['Bruno']!;
    await db.asUser(owner, `insert into public.participant_field_values (event_id, participant_id, field_id, value) values ($1, $2, $3, 'Ao leite')`, [fx.eventId, bruno, choc!.id]);
    await db.asUser(owner, `insert into public.participant_field_values (event_id, participant_id, field_id, value) values ($1, $2, $3, '37/38')`, [fx.eventId, bruno, size!.id]);
    await expect(
      db.asUser(owner, `update public.participant_field_values set value = '50/51' where field_id = $1`, [size!.id]),
    ).rejects.toThrow(/INVALID_FIELD_VALUE/);

    await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [doce, hav]]);
    const [links] = await db.asUser<{ r: { links: Array<{ participant_id: string; token: string }> } }>(
      owner,
      `select public.generate_access_links($1) as r`,
      [fx.eventId],
    );
    const anaToken = links!.r.links.find((l) => l.participant_id === fx.participantIds['Ana'])!.token;
    const res = await reveal(anaToken);
    const doceResult = res.results!.find((r) => r.category === 'Amigo Doce')!;
    const havResult = res.results!.find((r) => r.category === 'Amigo Havaiana')!;
    expect(doceResult.fields).toEqual([{ label: 'Chocolate favorito', value: 'Ao leite' }]);
    expect(havResult.fields).toEqual([{ label: 'Numeração', value: '37/38' }]);
  });

  it('a participant cannot obtain results through another participant’s data', async () => {
    const fx = await drawnEventWithLinks(['Ana', 'Bruno', 'Carla']);
    // The only input is the token; ids are never accepted by public functions.
    await expect(
      db.asAnon(`select public.reveal_results($1, $2)`, [fx.tokens['Ana'], fx.participantIds['Bruno']]),
    ).rejects.toThrow();
    // An organizer from another account using the participant id gets nothing either.
    const intruder = await db.createUser('intruso@example.test');
    await expect(
      db.asUser(intruder, `select public.regenerate_access_link($1)`, [fx.participantIds['Bruno']]),
    ).rejects.toThrow(/NOT_FOUND/);
  });
});

describe('link regeneration', () => {
  it('invalidates the old link, keeps the same result and preserves revelation history', async () => {
    const fx = await drawnEventWithLinks(['Ana', 'Bruno', 'Carla', 'Davi']);
    const oldToken = fx.tokens['Carla']!;
    const firstReveal = await reveal(oldToken);
    const before = await revealStats(fx.participantIds['Carla']!);

    const [regen] = await db.asUser<{ r: { token: string } }>(owner, `select public.regenerate_access_link($1) as r`, [
      fx.participantIds['Carla'],
    ]);
    const newToken = regen!.r.token;
    expect(newToken).not.toBe(oldToken);

    // old link revoked — and using it does not count as a revelation
    expect((await landing(oldToken)).status).toBe('revoked');
    expect((await reveal(oldToken)).status).toBe('revoked');
    const afterRevoked = await revealStats(fx.participantIds['Carla']!);
    expect(afterRevoked.reveal_count).toBe(before.reveal_count);
    expect(afterRevoked.first_revealed_at!.getTime()).toBe(before.first_revealed_at!.getTime());

    // new link: same result, history continues
    const secondReveal = await reveal(newToken);
    expect(secondReveal.results).toEqual(firstReveal.results);
    const after = await revealStats(fx.participantIds['Carla']!);
    expect(after.first_revealed_at!.getTime()).toBe(before.first_revealed_at!.getTime());
    expect(after.reveal_count).toBe(2);
  });
});

describe('draw reset', () => {
  it('requires explicit confirmation, revokes links, clears assignments and allows a new draw', async () => {
    const fx = await drawnEventWithLinks(['Ana', 'Bruno', 'Carla']);
    const cat = Object.values(fx.categoryIds)[0]!;
    await reveal(fx.tokens['Ana']!);

    await expect(db.asUser(owner, `select public.reset_draw($1, 'sim')`, [cat])).rejects.toThrow(/CONFIRMATION_REQUIRED/);

    const [res] = await db.asUser<{ r: { previously_revealed: number; revoked_links: number } }>(
      owner,
      `select public.reset_draw($1, 'refazer sorteio') as r`,
      [cat],
    );
    expect(res!.r.previously_revealed).toBe(1);
    expect(res!.r.revoked_links).toBe(3);
    expect(await readAssignments(db, cat)).toHaveLength(0);
    expect((await landing(fx.tokens['Ana']!)).status).toBe('revoked');
    expect((await revealStats(fx.participantIds['Ana']!)).reveal_count).toBe(0);

    const [audit] = await db.asUser<{ details: Record<string, unknown> }>(
      owner,
      `select details from public.audit_events where event_id = $1 and action = 'draw_reset'`,
      [fx.eventId],
    );
    expect(audit!.details.previously_revealed).toBe(1);
    expect(JSON.stringify(audit)).not.toMatch(/token|receiver/i);

    // the category is editable again and can be drawn again
    await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [cat]]);
    expect(await readAssignments(db, cat)).toHaveLength(3);
  });
});

describe('rate limiting', () => {
  it('limits public token lookups per client address', async () => {
    const ip = '198.51.100.77';
    const bogus = randomBytes(32).toString('base64url');
    let limited = false;
    for (let i = 0; i < 61; i++) {
      const res = await landing(bogus, ip);
      if (res.status === 'rate_limited') limited = true;
    }
    expect(limited).toBe(true);
    // other clients are not affected
    expect((await landing(bogus, '198.51.100.78')).status).toBe('invalid');
    // the client address is not stored in clear text
    const dump = JSON.stringify(await db.admin(`select encode(key_hash, 'escape') k from public.rate_limits`));
    expect(dump).not.toContain(ip);
  });
});
