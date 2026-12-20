import { randomBytes, createHash } from 'node:crypto';

const ALPHA = '23456789abcdefghjkmnpqrstuvwxyz';
export function ref(prefix, n = 10) {
  const b = randomBytes(n); let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[b[i] % ALPHA.length];
  return `${prefix}_${s}`;
}
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/* audit log: append-only record of sensitive events */
export async function audit(q, { actor, action, type, id, meta = {}, ip = null }) {
  await q.query('INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata, ip) VALUES ($1,$2,$3,$4,$5,$6)',
    [actor ?? null, action, type, id === undefined || id === null ? null : String(id), JSON.stringify(meta), ip]);
}

export async function notify(q, userId, { kind, title, body = '', link = '' }) {
  if (!userId) return;
  await q.query('INSERT INTO notifications (user_id, kind, title, body, link) VALUES ($1,$2,$3,$4,$5)', [userId, kind, title.slice(0, 160), body.slice(0, 600), link]);
}

/* DB-backed fixed-window rate limit: works across serverless instances that share the database. */
export async function rateLimit(db, key, limit, windowSec) {
  const { rows } = await db.query(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start < now() - make_interval(secs => $2) THEN now() ELSE rate_limits.window_start END
     RETURNING count`, [key, windowSec]);
  return rows[0].count <= limit;
}
