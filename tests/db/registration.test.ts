import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb, createEventFixture } from './harness';

let db: TestDb;
let owner: string;

beforeAll(async () => {
  db = await TestDb.create();
  owner = await db.createUser('organizadora@example.test');
});
afterAll(async () => {
  await db.close();
});

type Form = {
  status: string;
  categories?: Array<{ id: string; name: string; fields: Array<{ id: string; label: string; is_required: boolean }> }>;
};

async function setup() {
  const fx = await createEventFixture(db, owner, {
    participants: ['Ana', 'Bruno'],
    categories: ['Amigo Doce', 'Amigo Havaiana'],
  });
  const hav = fx.categoryIds['Amigo Havaiana']!;
  const [size] = await db.asUser<{ id: string }>(
    owner,
    `insert into public.category_custom_fields (event_id, category_id, label, field_type, options, is_required)
     values ($1, $2, 'Numeração', 'select', array['35/36','37/38'], true) returning id`,
    [fx.eventId, hav],
  );
  const [link] = await db.asUser<{ r: { token: string } }>(owner, `select public.create_registration_link($1) as r`, [
    fx.eventId,
  ]);
  return { ...fx, sizeFieldId: size!.id, token: link!.r.token };
}

async function form(token: string): Promise<Form> {
  const [row] = await db.asAnon<{ r: Form }>(`select public.get_registration_form($1) as r`, [token], '192.0.2.50');
  return row!.r;
}
async function submit(token: string, payload: unknown, ip = '192.0.2.51') {
  const [row] = await db.asAnon<{ r: { status: string; code?: string } }>(
    `select public.submit_registration($1, $2::jsonb) as r`,
    [token, JSON.stringify(payload)],
    ip,
  );
  return row!.r;
}

describe('self-registration', () => {
  it('is closed unless the event is open for registration', async () => {
    const fx = await setup();
    expect((await form(fx.token)).status).toBe('closed');
    await db.asUser(owner, `update public.events set status = 'registration_open' where id = $1`, [fx.eventId]);
    const res = await form(fx.token);
    expect(res.status).toBe('ok');
    expect(res.categories!.map((c) => c.name)).toEqual(['Amigo Doce', 'Amigo Havaiana']);
  });

  it('never exposes the existing participant list', async () => {
    const fx = await setup();
    await db.asUser(owner, `update public.events set status = 'registration_open' where id = $1`, [fx.eventId]);
    const json = JSON.stringify(await form(fx.token));
    expect(json).not.toContain('Ana');
    expect(json).not.toContain('Bruno');
  });

  it('creates a pending participant with memberships and preferences', async () => {
    const fx = await setup();
    await db.asUser(owner, `update public.events set status = 'registration_open' where id = $1`, [fx.eventId]);
    const res = await submit(fx.token, {
      full_name: '  Carla   Souza ',
      nickname: 'Carlinha',
      whatsapp_phone: '(85) 99999-1234',
      category_ids: [fx.categoryIds['Amigo Havaiana']],
      values: { [fx.sizeFieldId]: '37/38' },
    });
    expect(res.status).toBe('ok');
    const [p] = await db.asUser<{ id: string; full_name: string; registration_status: string; registration_source: string; whatsapp_phone: string }>(
      owner,
      `select id, full_name, registration_status, registration_source, whatsapp_phone from public.participants where event_id = $1 and nickname = 'Carlinha'`,
      [fx.eventId],
    );
    expect(p!.full_name).toBe('Carla Souza');
    expect(p!.registration_status).toBe('pending');
    expect(p!.registration_source).toBe('self');
    expect(p!.whatsapp_phone).toBe('85999991234');
    const values = await db.asUser(owner, `select value from public.participant_field_values where participant_id = $1`, [p!.id]);
    expect(values).toEqual([{ value: '37/38' }]);
  });

  it('validates required fields and option values without persisting partial data', async () => {
    const fx = await setup();
    await db.asUser(owner, `update public.events set status = 'registration_open' where id = $1`, [fx.eventId]);
    const missing = await submit(fx.token, { full_name: 'Davi', category_ids: [fx.categoryIds['Amigo Havaiana']] });
    expect(missing).toMatchObject({ status: 'error', code: 'MISSING_REQUIRED' });
    const wrong = await submit(fx.token, {
      full_name: 'Davi',
      category_ids: [fx.categoryIds['Amigo Havaiana']],
      values: { [fx.sizeFieldId]: '44/45' },
    });
    expect(wrong).toMatchObject({ status: 'error', code: 'INVALID_FIELD_VALUE' });
    const none = await submit(fx.token, { full_name: 'Davi', category_ids: [] });
    expect(none).toMatchObject({ status: 'error', code: 'NO_CATEGORIES_SELECTED' });
    const rows = await db.asUser(owner, `select 1 from public.participants where event_id = $1 and full_name = 'Davi'`, [
      fx.eventId,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('closes drawn categories and rejects revoked links', async () => {
    const fx = await setup();
    const doce = fx.categoryIds['Amigo Doce']!;
    await db.asUser(owner, `select public.perform_draw($1, $2::uuid[])`, [fx.eventId, [doce]]);
    await db.asUser(owner, `update public.events set status = 'registration_open' where id = $1`, [fx.eventId]);
    const res = await form(fx.token);
    expect(res.categories!.map((c) => c.name)).toEqual(['Amigo Havaiana']);
    expect(await submit(fx.token, { full_name: 'Elisa', category_ids: [doce] })).toMatchObject({
      code: 'INVALID_CATEGORY',
    });

    await db.asUser(owner, `select public.revoke_registration_link($1)`, [fx.eventId]);
    expect((await form(fx.token)).status).toBe('invalid');
  });
});
