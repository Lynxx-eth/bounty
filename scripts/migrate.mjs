/* Apply migrations and base seed to DATABASE_URL (or local PGlite). Safe to run repeatedly. */
import { getDb } from '../server/db.js';
const db = await getDb();
const { rows } = await db.query('SELECT id, applied_at FROM schema_migrations ORDER BY id');
console.log(`Database (${db.kind}) is at:`, rows.map((r) => r.id).join(', '));
await db.close?.();
process.exit(0);
