import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await TestDb.create(); });
afterAll(async () => { await db.close(); });

describe('migrations', () => {
  it('apply cleanly and enable RLS on every public table', async () => {
    const rows = await db.admin<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(15);
    for (const row of rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it('creates a profile when an auth user is created', async () => {
    const id = await db.createUser();
    const rows = await db.admin(`select id from public.profiles where id = $1`, [id]);
    expect(rows).toHaveLength(1);
  });

  it('creates the profile when the auth service role inserts the user', async () => {
    await db.pg.exec(`set role supabase_auth_admin; insert into auth.users (email) values ('auth@example.test'); reset role;`);
    const rows = await db.admin(`select p.id from public.profiles p join auth.users u on u.id = p.id where u.email = 'auth@example.test'`);
    expect(rows).toHaveLength(1);
  });
});
