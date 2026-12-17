#!/usr/bin/env node
/**
 * LOCAL DEVELOPMENT BACKEND — never used in production.
 *
 * Emulates the small subset of the Supabase HTTP API used by the frontend
 * (Auth password login, PostgREST table reads/writes and RPC calls) on top
 * of PGlite running the real SQL migrations, so the full application can be
 * exercised without Docker or a Supabase account. Every request runs with
 * the `anon` or `authenticated` role and the JWT claims set, so RLS policies,
 * grants and triggers behave as in Supabase.
 *
 * Usage:  npm run dev:backend   (then, in another terminal, npm run dev:local)
 * Demo accounts (fictional, password senha-demo-123):
 *   organizador@exemplo.test  → amigo secreto
 *   lol@exemplo.test          → campeonatos de LoL
 *   ambos@exemplo.test        → os dois módulos
 */
import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const PORT = Number(process.env.DEV_BACKEND_PORT ?? 54321);
const root = fileURLToPath(new URL('..', import.meta.url));
const DEMO_USERS = [
  { email: 'organizador@exemplo.test', password: 'senha-demo-123', modules: ['gift_exchange'] },
  { email: 'lol@exemplo.test', password: 'senha-demo-123', modules: ['lol'] },
  { email: 'ambos@exemplo.test', password: 'senha-demo-123', modules: ['gift_exchange', 'lol'] },
];

const TABLES = new Set([
  'events', 'gift_exchange_categories', 'category_custom_fields', 'participants', 'category_participants',
  'participant_field_values', 'draw_restrictions', 'draws', 'reveal_events', 'audit_events', 'profiles',
  'module_access', 'lol_seasons', 'lol_players', 'lol_player_restrictions', 'lol_tournaments', 'lol_teams',
  'lol_tournament_players', 'lol_matches',
  // exposed so that access attempts are answered by the database (permission denied)
  'draw_assignments', 'participant_access_tokens', 'registration_links', 'rate_limits',
]);

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
// Serialize like PostgREST: dates/times as strings, timestamps as ISO 8601, numeric as number.
const db = new PGlite({
  extensions: { pgcrypto },
  parsers: {
    1082: (v) => v, // date
    1083: (v) => v, // time
    1114: (v) => new Date(v.replace(' ', 'T') + 'Z').toISOString(), // timestamp
    1184: (v) => new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString(), // timestamptz
    1700: (v) => Number(v), // numeric
  },
});
await db.exec(readFileSync(join(root, 'tests/support/supabase-shim.sql'), 'utf8'));
for (const file of readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(root, 'supabase/migrations', file), 'utf8'));
}
const users = new Map(); // email -> { id, password }
for (const u of DEMO_USERS) {
  const { rows } = await db.query('insert into auth.users (email) values ($1) returning id', [u.email]);
  users.set(u.email, { id: rows[0].id, password: u.password });
  for (const m of u.modules) await db.query('insert into public.module_access (user_id, module) values ($1, $2)', [rows[0].id, m]);
}
if (!process.argv.includes('--empty')) {
  await db.exec(readFileSync(join(root, 'supabase/seed.sql'), 'utf8'));
  await seedLol(users.get('lol@exemplo.test').id);
}

/** Fictional LoL players for the demo account. */
async function seedLol(ownerId) {
  const players = [
    ['Ana', 'gold', 2, 'mid', 'top'], ['Bruno', 'silver', 1, 'jungle', 'top'], ['Caio', 'platinum', 4, 'adc', 'mid'],
    ['Duda', 'bronze', 2, 'support', 'fill'], ['Enzo', 'emerald', 3, 'top', 'jungle'], ['Fê', 'gold', 4, 'support', 'adc'],
    ['Gui', 'diamond', 4, 'jungle', 'mid'], ['Helô', 'silver', 3, 'mid', 'support'], ['Igor', 'iron', 1, 'fill', null],
    ['Júlia', 'platinum', 2, 'adc', 'support'], ['Kaká', 'gold', 1, 'top', 'fill'], ['Lara', 'unranked', null, 'support', null],
    ['Mateus', 'silver', 2, 'adc', 'jungle'], ['Nina', 'bronze', 1, 'mid', 'adc'], ['Otávio', 'gold', 3, 'jungle', 'support'],
    ['Paula', 'emerald', 4, 'mid', 'adc'], ['Rafa', 'silver', 4, 'top', 'support'], ['Sofia', 'platinum', 3, 'support', 'mid'],
    ['Téo', 'bronze', 3, 'adc', 'fill'], ['Vivi', 'gold', 2, 'jungle', 'top'], ['Will', 'master', null, 'mid', 'jungle'],
    ['Xande', 'iron', 2, 'top', null],
  ];
  for (const [name, tier, division, primary, secondary] of players) {
    await db.query(
      'insert into public.lol_players (owner_id, name, riot_id, tier, division, primary_role, secondary_role) values ($1, $2, $3, $4, $5, $6, $7)',
      [ownerId, name, `${name.normalize('NFD').replace(/[^A-Za-z]/g, '')}#BR1`, tier, division, primary, secondary],
    );
  }
}

let queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

async function runAs(claims, ip, sql, params) {
  return exclusive(async () => {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false), set_config('response.headers', '', false)`, [
      JSON.stringify(claims),
      JSON.stringify({ 'x-forwarded-for': ip }),
    ]);
    await db.exec(`set role ${claims.role === 'authenticated' ? 'authenticated' : 'anon'}`);
    try {
      await db.exec('begin');
      const res = await db.query(sql, params);
      await db.exec('commit');
      return res;
    } catch (error) {
      await db.exec('rollback').catch(() => undefined);
      throw error;
    } finally {
      await db.exec('reset role');
    }
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
function makeJwt(user) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600 })}.dev`;
}
function claimsFrom(req) {
  const auth = req.headers.authorization ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  const parts = token.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      if (payload.role === 'authenticated' && payload.sub && payload.exp * 1000 > Date.now()) return payload;
    } catch {
      /* anon */
    }
  }
  return { role: 'anon' };
}
const ident = (name) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw Object.assign(new Error(`invalid identifier ${name}`), { status: 400 });
  return `"${name}"`;
};
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  return text ? JSON.parse(text) : undefined;
}
function send(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'content-range',
    ...extraHeaders,
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
function pgError(res, error) {
  const status = error.status ?? (error.code === '42501' ? 403 : 400);
  send(res, status, { code: error.code ?? 'PGRST000', message: error.message, details: error.detail ?? null, hint: error.hint ?? null });
}

/** Builds a WHERE clause from PostgREST filters (eq, neq, in, is). */
function buildWhere(params, values) {
  const clauses = [];
  for (const [key, raw] of params) {
    if (['select', 'order', 'columns', 'on_conflict', 'limit', 'offset'].includes(key)) continue;
    const m = raw.match(/^(eq|neq|in|is)\.(.*)$/s);
    if (!m) throw Object.assign(new Error(`unsupported filter ${key}=${raw}`), { status: 400 });
    const [, op, val] = m;
    if (op === 'eq' || op === 'neq') {
      values.push(val);
      clauses.push(`${ident(key)}::text ${op === 'eq' ? '=' : '<>'} $${values.length}`);
    } else if (op === 'in') {
      const list = val.replace(/^\(|\)$/g, '').split(',').map((v) => v.replace(/^"|"$/g, ''));
      values.push(list);
      clauses.push(`${ident(key)}::text = any($${values.length}::text[])`);
    } else {
      clauses.push(`${ident(key)} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`);
    }
  }
  return clauses.length ? ` where ${clauses.join(' and ')}` : '';
}
function buildSelect(select) {
  if (!select || select === '*') return '*';
  return select.split(',').map((c) => ident(c.trim())).join(', ');
}
function buildOrder(order) {
  if (!order) return '';
  return ` order by ${order
    .split(',')
    .map((part) => {
      const [col, dir = 'asc'] = part.split('.');
      return `${ident(col)} ${dir === 'desc' ? 'desc' : 'asc'}`;
    })
    .join(', ')}`;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------
async function handleAuth(req, res, url) {
  if (url.pathname === '/auth/v1/token') {
    const body = (await readBody(req)) ?? {};
    const grant = url.searchParams.get('grant_type');
    let user;
    if (grant === 'password') {
      const entry = users.get(String(body.email ?? '').toLowerCase());
      if (!entry || entry.password !== body.password) {
        return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', message: 'Invalid login credentials' });
      }
      user = { id: entry.id, email: String(body.email).toLowerCase() };
    } else if (grant === 'refresh_token') {
      const [email] = String(body.refresh_token ?? '').split('|');
      const entry = users.get(email);
      if (!entry) return send(res, 400, { error: 'invalid_grant', message: 'Invalid Refresh Token' });
      user = { id: entry.id, email };
    } else {
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    const now = Math.floor(Date.now() / 1000);
    return send(res, 200, {
      access_token: makeJwt(user),
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: `${user.email}|${randomUUID()}`,
      user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    });
  }
  if (url.pathname === '/auth/v1/logout') return send(res, 204);
  if (url.pathname === '/auth/v1/user') {
    const claims = claimsFrom(req);
    if (claims.role !== 'authenticated') return send(res, 401, { message: 'invalid JWT' });
    return send(res, 200, { id: claims.sub, aud: 'authenticated', role: 'authenticated', email: claims.email, app_metadata: {}, user_metadata: {} });
  }
  return send(res, 404, { message: 'not found' });
}

async function handleRest(req, res, url) {
  const claims = claimsFrom(req);
  const ip = req.socket.remoteAddress ?? '127.0.0.1';
  const path = url.pathname.replace(/^\/rest\/v1\//, '');
  const wantsObject = (req.headers.accept ?? '').includes('application/vnd.pgrst.object+json');

  if (path.startsWith('rpc/')) {
    const fn = path.slice(4);
    if (!/^[a-z_]+$/.test(fn)) return send(res, 404, { message: 'not found' });
    const args = (await readBody(req)) ?? {};
    const names = Object.keys(args);
    const values = names.map((n) => (Array.isArray(args[n]) || typeof args[n] !== 'object' || args[n] === null ? args[n] : JSON.stringify(args[n])));
    const call = `public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(', ')})`;
    // functions returning a table vs. a scalar
    const isSetof = fn === 'get_link_statuses';
    const sql = isSetof ? `select * from ${call}` : `select ${call} as result`;
    const result = await runAs(claims, ip, sql, values);
    if (isSetof) return send(res, 200, result.rows);
    const value = result.rows[0]?.result;
    return send(res, 200, value === undefined || value === '' ? null : value, { 'Cache-Control': 'no-store' });
  }

  const table = path;
  if (!TABLES.has(table)) return send(res, 404, { code: '42P01', message: `relation "${table}" does not exist` });
  const params = url.searchParams;
  const values = [];

  if (req.method === 'GET' || req.method === 'HEAD') {
    const sql = `select ${buildSelect(params.get('select'))} from public.${ident(table)}${buildWhere(params, values)}${buildOrder(params.get('order'))}`;
    const { rows } = await runAs(claims, ip, sql, values);
    if (wantsObject) {
      if (rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
      return send(res, 200, rows[0]);
    }
    return send(res, 200, rows);
  }

  const returning = (req.headers.prefer ?? '').includes('return=representation') ? ` returning ${buildSelect(params.get('select'))}` : '';

  if (req.method === 'POST') {
    const body = await readBody(req);
    const rowsIn = Array.isArray(body) ? body : [body];
    if (rowsIn.length === 0) return send(res, 201, []);
    const cols = Object.keys(rowsIn[0]);
    const tuples = rowsIn.map((row) => `(${cols.map((c) => { const v = row[c]; values.push(Array.isArray(v) ? v : v !== null && typeof v === 'object' ? JSON.stringify(v) : v); return `$${values.length}`; }).join(', ')})`);
    let sql = `insert into public.${ident(table)} (${cols.map(ident).join(', ')}) values ${tuples.join(', ')}`;
    if ((req.headers.prefer ?? '').includes('resolution=merge-duplicates')) {
      const conflict = (params.get('on_conflict') ?? '').split(',').filter(Boolean);
      // Same as PostgREST: every payload column is updated (privileges apply).
      const updates = cols;
      if (conflict.length === 0) throw Object.assign(new Error('on_conflict required'), { status: 400 });
      sql += ` on conflict (${conflict.map(ident).join(', ')}) do update set ${updates.map((c) => `${ident(c)} = excluded.${ident(c)}`).join(', ')}`;
    }
    const { rows } = await runAs(claims, ip, sql + returning, values);
    if (!returning) return send(res, 201);
    return send(res, 201, wantsObject ? rows[0] : rows);
  }

  if (req.method === 'PATCH') {
    const body = (await readBody(req)) ?? {};
    const sets = Object.keys(body).map((c) => {
      const v = body[c];
      values.push(Array.isArray(v) ? v : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
      return `${ident(c)} = $${values.length}`;
    });
    const sql = `update public.${ident(table)} set ${sets.join(', ')}${buildWhere(params, values)}${returning}`;
    const { rows } = await runAs(claims, ip, sql, values);
    if (!returning) return send(res, 204);
    if (wantsObject) {
      if (rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` });
      return send(res, 200, rows[0]);
    }
    return send(res, 200, rows);
  }

  if (req.method === 'DELETE') {
    const where = buildWhere(params, values);
    if (!where) return send(res, 400, { message: 'DELETE requires a filter' });
    const { rows } = await runAs(claims, ip, `delete from public.${ident(table)}${where}${returning}`, values);
    return returning ? send(res, 200, rows) : send(res, 204);
  }

  return send(res, 405, { message: 'method not allowed' });
}

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
    });
    return res.end();
  }
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith('/auth/v1/')) return await handleAuth(req, res, url);
    if (url.pathname.startsWith('/rest/v1/')) return await handleRest(req, res, url);
    return send(res, 404, { message: 'not found' });
  } catch (error) {
    // Note: request bodies (which may contain tokens) are never logged.
    console.error(`[dev-backend] ${req.method} ${url.pathname} -> ${error.code ?? ''} ${error.message}`);
    return pgError(res, error);
  }
}).listen(PORT, () => {
  console.log(`[dev-backend] API local em http://localhost:${PORT}`);
  for (const u of DEMO_USERS) console.log(`[dev-backend] Conta de demonstração: ${u.email} / ${u.password} (${u.modules.join(' + ')})`);
});
