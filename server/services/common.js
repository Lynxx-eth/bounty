import { notFound } from '../lib/http.js';
import { fromUnits, U } from '../lib/money.js';

export async function getSettings(q) {
  const { rows } = await q.query('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function getCurrency(q, code) {
  const { rows } = await q.query('SELECT * FROM currencies WHERE code = $1', [code]);
  if (!rows.length) throw notFound('Unknown currency.');
  return rows[0];
}

export async function currencyMap(q) {
  const { rows } = await q.query('SELECT * FROM currencies');
  return Object.fromEntries(rows.map((r) => [r.code, r]));
}

export const money = (units, cur) => (units === null || units === undefined ? null : { units: U(units).toString(), display: fromUnits(units, cur.decimals), currency: cur.code });

export async function bountyByRef(q, ref, { lock = false } = {}) {
  const { rows } = await q.query(`SELECT * FROM bounties WHERE ref = $1${lock ? ' FOR UPDATE' : ''}`, [String(ref)]);
  if (!rows.length) throw notFound('Bounty not found.');
  return rows[0];
}
export async function bountyById(q, id, { lock = false } = {}) {
  const { rows } = await q.query(`SELECT * FROM bounties WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows.length) throw notFound('Bounty not found.');
  return rows[0];
}

export async function isReviewer(q, bountyId, userId) {
  if (!userId) return false;
  const { rows } = await q.query('SELECT 1 FROM bounty_reviewers WHERE bounty_id = $1 AND user_id = $2', [bountyId, userId]);
  return rows.length > 0;
}

/* sponsor or a reviewer the sponsor designated */
export async function canReview(q, bounty, user) {
  if (!user) return false;
  if (bounty.sponsor_id === user.id) return true;
  return isReviewer(q, bounty.id, user.id);
}

export async function setBountyStatus(q, bounty, to, actorId, note = null, extra = {}) {
  const sets = ['status = $2', 'updated_at = now()']; const vals = [bounty.id, to];
  for (const [k, val] of Object.entries(extra)) { vals.push(val); sets.push(`${k} = $${vals.length}`); }
  const { rows } = await q.query(`UPDATE bounties SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
  await q.query('INSERT INTO bounty_events (bounty_id, actor_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [bounty.id, actorId, bounty.status, to, note]);
  return rows[0];
}

export const userLite = (u) => (u ? { id: u.id, name: u.display_name, wallet: u.wallet, isDemo: !!u.is_demo } : null);
