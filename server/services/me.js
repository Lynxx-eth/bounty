/* The signed-in user's profile and dashboard data. */
import { v, check } from '../lib/validate.js';
import { U } from '../lib/money.js';
import { currencyMap, money } from './common.js';
import { bountyView } from './bounties.js';
import { paymentView } from './payments.js';
import { listMyReports, listProgramReports } from './reports.js';
import { myDisputes } from './disputes.js';
import { audit } from '../lib/util.js';

export function meView(u) {
  return { id: u.id, wallet: u.wallet, name: u.display_name, bio: u.bio, skills: u.skills, role: u.role, status: u.status, isDemo: !!u.is_demo, createdAt: u.created_at };
}

export async function updateProfile(db, user, body, ip) {
  const d = check(body, { name: v.str({ min: 2, max: 40, label: 'Display name' }), bio: v.str({ max: 400, label: 'Bio' }), skills: v.arr(v.str({ max: 30 }), { max: 15, label: 'Skills' }) });
  const { rows } = await db.query('UPDATE users SET display_name = $2, bio = $3, skills = $4, updated_at = now() WHERE id = $1 RETURNING *', [user.id, d.name, d.bio, JSON.stringify(d.skills)]);
  await audit(db, { actor: user.id, action: 'user.profile_updated', type: 'user', id: user.id, ip });
  return meView(rows[0]);
}

export async function dashboard(db, user) {
  const curs = await currencyMap(db);
  /* contributor side */
  const { rows: apps } = await db.query(`SELECT a.*, b.ref, b.title, b.status AS bounty_status, b.currency, b.reward_units, b.deadline, b.is_test,
      (SELECT s.status FROM submissions s WHERE s.application_id = a.id ORDER BY s.version DESC LIMIT 1) AS last_submission,
      (SELECT s.version FROM submissions s WHERE s.application_id = a.id ORDER BY s.version DESC LIMIT 1) AS last_version
    FROM applications a JOIN bounties b ON b.id = a.bounty_id WHERE a.contributor_id = $1 ORDER BY a.created_at DESC`, [user.id]);
  const { rows: myPays } = await db.query(`SELECT p.*, b.title AS bounty_title, b.ref AS bounty_ref FROM payments p JOIN bounties b ON b.id = p.bounty_id
    WHERE p.recipient_id = $1 AND p.kind = 'payout' ORDER BY p.id DESC`, [user.id]);
  // earnings: pending (work awaiting review), approved (payout pending), paid; real and test kept apart
  const earn = {};
  const bucket = (cur, test) => { const k = `${cur}${test ? ':test' : ''}`; earn[k] = earn[k] || { currency: cur, test, pending: 0n, approved: 0n, paid: 0n }; return earn[k]; };
  for (const a of apps) if (a.status === 'accepted' && ['submitted', 'under_review'].includes(a.last_submission)) bucket(a.currency, a.is_test).pending += U(a.reward_units);
  for (const p of myPays) {
    const b = bucket(p.currency, p.method === 'test');
    if (['payout_pending', 'disputed'].includes(p.status)) b.approved += U(p.expected_units);
    if (p.status === 'paid') b.paid += U(p.expected_units);
  }
  const earnings = Object.values(earn).map((e) => ({ currency: e.currency, test: e.test, pending: money(e.pending, curs[e.currency]), approved: money(e.approved, curs[e.currency]), paid: money(e.paid, curs[e.currency]) }));

  /* sponsor side */
  const { rows: mine } = await db.query(`SELECT b.*,
      (SELECT count(*)::int FROM applications a WHERE a.bounty_id = b.id AND a.status = 'pending') AS pending_apps,
      (SELECT count(*)::int FROM applications a WHERE a.bounty_id = b.id AND a.status = 'accepted') AS accepted,
      (SELECT count(*)::int FROM submissions s WHERE s.bounty_id = b.id AND s.status IN ('submitted','under_review')) AS to_review,
      (SELECT count(*)::int FROM security_reports r WHERE r.bounty_id = b.id AND r.status IN ('submitted','triaging','needs_info')) AS open_reports
    FROM bounties b WHERE b.sponsor_id = $1 OR EXISTS (SELECT 1 FROM bounty_reviewers br WHERE br.bounty_id = b.id AND br.user_id = $1) ORDER BY b.updated_at DESC`, [user.id]);
  const { rows: spPays } = await db.query(`SELECT p.*, b.title AS bounty_title, b.ref AS bounty_ref, u.display_name AS recipient_name FROM payments p JOIN bounties b ON b.id = p.bounty_id
    LEFT JOIN users u ON u.id = p.recipient_id WHERE b.sponsor_id = $1 ORDER BY p.id DESC`, [user.id]);
  const spend = {};
  const sb = (cur, test) => { const k = `${cur}${test ? ':test' : ''}`; spend[k] = spend[k] || { currency: cur, test, gross: 0n, fees: 0n, payouts: 0n, refunds: 0n, owed: 0n }; return spend[k]; };
  for (const p of spPays) {
    const s = sb(p.currency, p.method === 'test');
    if (p.kind === 'funding' && p.status === 'funded') { s.gross += U(p.expected_units); s.fees += U(p.fee_units); }
    if (p.kind === 'payout' && p.status === 'paid') s.payouts += U(p.expected_units);
    if (p.kind === 'payout' && ['payout_pending', 'disputed'].includes(p.status)) s.owed += U(p.expected_units);
    if (p.kind === 'refund' && p.status === 'refunded') s.refunds += U(p.expected_units);
  }
  const spending = Object.values(spend).map((s) => {
    const c = curs[s.currency];
    return { currency: s.currency, test: s.test, gross: money(s.gross, c), fees: money(s.fees, c), payouts: money(s.payouts, c), owed: money(s.owed, c), refunds: money(s.refunds, c),
      balance: money(s.gross - s.fees - s.payouts - s.refunds, c) };
  });
  const { rows: invite } = await db.query("SELECT id, created_at FROM admin_invites WHERE wallet = $1 AND status = 'pending'", [user.wallet]);

  return {
    contributor: {
      applications: apps.map((a) => ({ id: a.id, status: a.status, createdAt: a.created_at, decisionNote: a.decision_note, lastSubmission: a.last_submission, lastVersion: a.last_version,
        bounty: { ref: a.ref, title: a.title, status: a.bounty_status, deadline: a.deadline, isTest: a.is_test, reward: money(a.reward_units, curs[a.currency]) } })),
      payments: myPays.map((p) => paymentView(p, curs[p.currency], { bounty: { ref: p.bounty_ref, title: p.bounty_title } })),
      earnings,
      reports: await listMyReports(db, user),
    },
    sponsor: {
      bounties: mine.map((b) => bountyView(b, curs[b.currency], { pendingApps: b.pending_apps, accepted: b.accepted, toReview: b.to_review, openReports: b.open_reports, iAmSponsor: b.sponsor_id === user.id })),
      payments: spPays.map((p) => paymentView(p, curs[p.currency], { bounty: { ref: p.bounty_ref, title: p.bounty_title }, recipientName: p.recipient_name })),
      spending,
      reports: await listProgramReports(db, user),
    },
    disputes: await myDisputes(db, user),
    adminInvite: invite[0] || null,
  };
}

export async function notifications(db, user) {
  const { rows } = await db.query('SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [user.id]);
  const { rows: c } = await db.query('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  return { unread: c[0].n, items: rows };
}
export async function markRead(db, user, ids) {
  if (ids === 'all') await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  else if (Array.isArray(ids) && ids.length) await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::int[]) AND read_at IS NULL', [user.id, ids.map(Number).filter(Number.isInteger).slice(0, 100)]);
}
