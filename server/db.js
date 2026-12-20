/* Database adapter.
   - DATABASE_URL set  -> Postgres through `pg` (Neon, Supabase, Vercel Postgres, RDS...).
   - otherwise          -> PGlite (Postgres compiled to WASM). In memory on serverless, or a
                           folder on disk for local development (BNTY_PGLITE_DIR).
   Both expose the same tiny interface: query(sql, params) -> { rows }, tx(fn). */
import { MIGRATIONS } from './migrations.js';
import { ENV } from './env.js';

let dbPromise = null;

async function makePg() {
  const { default: pg } = await import('pg');
  // NUMERIC and INT8 come back as strings: money is always handled as BigInt from strings.
  const pool = new pg.Pool({
    connectionString: ENV.databaseUrl,
    max: ENV.isServerless ? 3 : 10,
    ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(ENV.databaseUrl) ? false : { rejectUnauthorized: false },
  });
  return {
    kind: 'postgres',
    persistent: true,
    query: (sql, params = []) => pool.query(sql, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({ query: (s, p = []) => client.query(s, p) });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch (e2) { /* ignore */ }
        throw e;
      } finally { client.release(); }
    },
    async migrateLock(q) { await q.query('SELECT pg_advisory_xact_lock(424242)'); },
    close: () => pool.end(),
  };
}

async function makePglite(dir) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dir) (await import('node:fs')).mkdirSync(dir, { recursive: true });
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.waitReady;
  // PGlite runs one connection, so transactions are serialised by a simple queue.
  let chain = Promise.resolve();
  const run = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  return {
    kind: dir ? 'pglite-disk' : 'pglite-memory',
    persistent: !!dir,
    // Inside tx(fn) always use the q passed to fn: a db.query there would wait for the tx to end.
    query: (sql, params = []) => run(() => db.query(sql, params)),
    tx(fn) {
      return run(() => db.transaction((t) => fn({ query: (s, p = []) => t.query(s, p) })));
    },
    async migrateLock() {},
    close: () => db.close(),
  };
}

async function migrate(db) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const m of MIGRATIONS) {
    await db.tx(async (q) => {
      await db.migrateLock(q);
      const { rows } = await q.query('SELECT 1 FROM schema_migrations WHERE id = $1', [m.id]);
      if (rows.length) return;
      for (const stmt of m.sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await q.query(stmt);
      await q.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
    });
  }
}

export function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = ENV.databaseUrl ? await makePg() : await makePglite(ENV.pgliteDir);
      await migrate(db);
      const { seedBase, seedDemo } = await import('./seed.js');
      await seedBase(db);
      if (ENV.demo) await seedDemo(db);
      return db;
    })().catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

/* tests: a fresh in-memory database per suite */
export async function freshDb({ demo = false } = {}) {
  const db = await makePglite(null);
  await migrate(db);
  const { seedBase, seedDemo } = await import('./seed.js');
  await seedBase(db);
  if (demo) await seedDemo(db);
  dbPromise = Promise.resolve(db);
  return db;
}

export { migrate };
