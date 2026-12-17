/**
 * Database test harness.
 *
 * Runs the real SQL migrations on PGlite (PostgreSQL compiled to WASM) with a
 * minimal shim of the Supabase environment: the `anon`/`authenticated` roles,
 * `auth.users` and `auth.uid()` (same definition Supabase uses, reading the
 * JWT claims from `request.jwt.claims`).
 *
 * Statements executed "as" an API role use `SET ROLE`, so RLS policies,
 * column privileges and function grants are enforced exactly as they would
 * be for PostgREST requests.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../supabase/migrations', import.meta.url));

const SUPABASE_SHIM = readFileSync(fileURLToPath(new URL('../support/supabase-shim.sql', import.meta.url)), 'utf8');

export type Row = Record<string, unknown>;

export class TestDb {
  private constructor(readonly pg: PGlite) {}

  static async create(): Promise<TestDb> {
    const pg = new PGlite({ extensions: { pgcrypto } });
    await pg.exec(SUPABASE_SHIM);
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await pg.exec(sql);
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
      }
    }
    return new TestDb(pg);
  }

  async close(): Promise<void> {
    await this.pg.close();
  }

  /**
   * Each simulated API request runs exclusively (role + claims + statement),
   * like an isolated PostgREST request. Parallel callers are queued.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async run<T extends Row>(
    role: 'owner' | 'authenticated' | 'anon',
    claims: Record<string, unknown> | null,
    headers: Record<string, string> | null,
    sql: string,
    params: unknown[],
  ): Promise<T[]> {
    return this.exclusive(async () => {
      await this.pg.exec('reset role');
      await this.pg.query(`select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false)`, [
        claims ? JSON.stringify(claims) : '',
        headers ? JSON.stringify(headers) : '',
      ]);
      if (role !== 'owner') await this.pg.exec(`set role ${role}`);
      try {
        const res = await this.pg.query<T>(sql, params);
        return res.rows;
      } finally {
        await this.pg.exec('reset role');
      }
    });
  }

  /** Executes as the database owner (bypasses RLS) — test setup only. */
  admin<T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.run<T>('owner', null, null, sql, params);
  }

  /** Executes as an authenticated organizer. */
  asUser<T extends Row = Row>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
    return this.run<T>('authenticated', { sub: userId, role: 'authenticated' }, null, sql, params);
  }

  /** Executes as an anonymous visitor (participant links). */
  asAnon<T extends Row = Row>(sql: string, params: unknown[] = [], ip = '203.0.113.10'): Promise<T[]> {
    return this.run<T>('anon', { role: 'anon' }, { 'x-forwarded-for': ip }, sql, params);
  }

  /** Creates an organizer account with the given modules (gift exchange by default). */
  async createUser(
    email = `${randomUUID()}@example.test`,
    modules: Array<'gift_exchange' | 'lol'> = ['gift_exchange'],
  ): Promise<string> {
    const rows = await this.admin<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email]);
    const id = rows[0]!.id;
    for (const module of modules) {
      await this.admin(`insert into public.module_access (user_id, module) values ($1, $2)`, [id, module]);
    }
    return id;
  }
}

/** Builds a complete event fixture as the given organizer. */
export async function createEventFixture(
  db: TestDb,
  ownerId: string,
  opts: { participants: string[]; categories?: string[]; name?: string },
): Promise<{
  eventId: string;
  categoryIds: Record<string, string>;
  participantIds: Record<string, string>;
}> {
  const [event] = await db.asUser<{ id: string }>(
    ownerId,
    `insert into public.events (name, event_date) values ($1, '2026-12-24') returning id`,
    [opts.name ?? 'Natal de Teste'],
  );
  const eventId = event!.id;

  const categoryIds: Record<string, string> = {};
  for (const [index, name] of (opts.categories ?? ['Amigo Doce']).entries()) {
    const [cat] = await db.asUser<{ id: string }>(
      ownerId,
      `insert into public.gift_exchange_categories (event_id, name, position) values ($1, $2, $3) returning id`,
      [eventId, name, index],
    );
    categoryIds[name] = cat!.id;
  }

  const participantIds: Record<string, string> = {};
  for (const name of opts.participants) {
    const [p] = await db.asUser<{ id: string }>(
      ownerId,
      `insert into public.participants (event_id, full_name) values ($1, $2) returning id`,
      [eventId, name],
    );
    participantIds[name] = p!.id;
    for (const catId of Object.values(categoryIds)) {
      await db.asUser(
        ownerId,
        `insert into public.category_participants (event_id, category_id, participant_id) values ($1, $2, $3)`,
        [eventId, catId, p!.id],
      );
    }
  }
  return { eventId, categoryIds, participantIds };
}

/** Test-only peek at the stored assignments (runs as DB owner). */
export async function readAssignments(
  db: TestDb,
  categoryId: string,
): Promise<Array<{ giver: string; receiver: string }>> {
  return db.admin<{ giver: string; receiver: string }>(
    `select giver_participant_id as giver, receiver_participant_id as receiver
       from public.draw_assignments where category_id = $1`,
    [categoryId],
  );
}

export function names(n: number, prefix = 'Pessoa'): string[] {
  return Array.from({ length: n }, (_, i) => `${prefix} ${String(i + 1).padStart(2, '0')}`);
}
