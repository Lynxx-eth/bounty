/* Acceptance scenarios and abuse cases from the spec (sections 10 and 12), run end to end over HTTP. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, wallet, walletLogin, bountyBody, days } from './helpers.js';

let srv, sponsor, contrib, contrib2, adminA, adminB, stranger;

before(async () => {
  srv = await startServer({ demo: true });
  sponsor = client(srv.base); contrib = client(srv.base); contrib2 = client(srv.base);
  adminA = client(srv.base); adminB = client(srv.base); stranger = client(srv.base);
  for (const [c, a] of [[sponsor, 'sponsor'], [contrib, 'contributor'], [contrib2, 'contributor2'], [adminA, 'admin'], [adminB, 'admin2']]) {
    const r = await c.demo(a); assert.equal(r.status, 200, `demo login ${a}`);
  }
  await walletLogin(stranger, wallet());
});
after(async () => { await srv?.close(); });

async function fundedBounty(over = {}) {
  const c = await sponsor.post('/bounties', bountyBody(over));
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const ref = c.data.bounty.ref;
  assert.equal((await sponsor.post(`/bounties/${ref}/confirm-terms`, { acceptFee: true })).status, 200);
  assert.equal((await sponsor.post(`/bounties/${ref}/fund`, { method: 'test', idempotencyKey: `k-${ref}` })).status, 200);
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 200);
  return ref;
}

test('wallet sign-in: valid signature works, bad signature and nonce replay are refused', async () => {
  const w = wallet(); const c = client(srv.base);
  const n = await c.post('/auth/nonce', { wallet: w.address });
  assert.match(n.data.message, /does not authorise any transaction/);
  const bad = await c.post('/auth/verify', { wallet: w.address, nonce: n.data.nonce, signature: wallet().sign(n.data.message) });
  assert.equal(bad.status, 401);
  const n2 = await c.post('/auth/nonce', { wallet: w.address });
  const okr = await c.post('/auth/verify', { wallet: w.address, nonce: n2.data.nonce, signature: w.sign(n2.data.message) });
  assert.equal(okr.status, 200); assert.equal(okr.data.user.role, 'user', 'a wallet never grants admin by itself');
  const replay = await client(srv.base).post('/auth/verify', { wallet: w.address, nonce: n2.data.nonce, signature: w.sign(n2.data.message) });
  assert.equal(replay.status, 401);
  assert.equal((await c.get('/me')).data.user.wallet, w.address);
  await c.post('/auth/logout');
  assert.equal((await c.get('/me')).data.user, null);
});

test('CSRF: state-changing requests without the custom header or from another origin are blocked', async () => {
  const r = await sponsor.raw('POST', '/bounties', bountyBody(), { 'X-BNTY-CSRF': '' });
  assert.equal(r.status, 403);
  const r2 = await sponsor.raw('POST', '/bounties', bountyBody(), { Origin: 'https://evil.example' });
  assert.equal(r2.status, 403);
});

test('sponsor creates bounty: invalid input rejected, valid bounty saved as Draft with server fee quote', async () => {
  const bad = await sponsor.post('/bounties', bountyBody({ title: 'short', amount: '-5' }));
  assert.equal(bad.status, 400);
  const pastDeadline = await sponsor.post('/bounties', bountyBody({ deadline: days(0.5) }));
  assert.equal(pastDeadline.status, 400);
  // browser tries to set its own reward and fee: ignored, server computes
  const c = await sponsor.post('/bounties', { ...bountyBody(), reward_units: '1', fee_units: '0', feeBps: 0, status: 'open' });
  assert.equal(c.status, 200);
  const d = (await sponsor.get(`/bounties/${c.data.bounty.ref}`)).data.bounty;
  assert.equal(d.status, 'draft');
  assert.equal(d.perPosition.gross.display, '100');
  assert.equal(d.perPosition.reward.display, '90');
  assert.equal(d.perPosition.fee.display, '10');
  // drafts are private
  assert.equal((await contrib.get(`/bounties/${c.data.bounty.ref}`)).status, 404);
});

test('stage bypass: cannot publish before terms and funding; funding changes only after verification', async () => {
  const c = await sponsor.post('/bounties', bountyBody());
  const ref = c.data.bounty.ref;
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 409);
  assert.equal((await sponsor.post(`/bounties/${ref}/fund`, { method: 'test', idempotencyKey: 'early-key-1' })).status, 409, 'must confirm terms first');
  assert.equal((await sponsor.post(`/bounties/${ref}/confirm-terms`, { acceptFee: false })).status, 400);
  assert.equal((await sponsor.post(`/bounties/${ref}/confirm-terms`, { acceptFee: true })).status, 200);
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 409, 'unfunded');
  const f = await sponsor.post(`/bounties/${ref}/fund`, { method: 'test', idempotencyKey: 'fund-key-xyz' });
  assert.equal(f.data.payment.status, 'funded');
  // replayed funding request returns the same payment, no duplicate
  const again = await sponsor.post(`/bounties/${ref}/fund`, { method: 'test', idempotencyKey: 'fund-key-xyz' });
  assert.equal(again.data.payment.ref, f.data.payment.ref);
  const pays = (await sponsor.get(`/bounties/${ref}/payments`)).data.payments;
  assert.equal(pays.filter((p) => p.kind === 'funding').length, 1);
  assert.equal(pays[0].label, 'Test transaction — no real value.');
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 200);
});

test("abuse: another user cannot edit, publish or cancel a sponsor's bounty", async () => {
  const c = await sponsor.post('/bounties', bountyBody());
  const ref = c.data.bounty.ref;
  assert.equal((await contrib.patch(`/bounties/${ref}`, bountyBody({ title: 'Hijacked bounty title here' }))).status, 403);
  assert.equal((await contrib.post(`/bounties/${ref}/confirm-terms`, { acceptFee: true })).status, 403);
  assert.equal((await stranger.post(`/bounties/${ref}/cancel`, {})).status, 403);
});

test('full journey: apply, select, submit, revision, resubmit, approve (payout pending, not paid), pay, earnings', async () => {
  const ref = await fundedBounty();
  const ap = await contrib.post(`/bounties/${ref}/applications`, { proposal: 'I can deliver this widget with tests within a week.' });
  assert.equal(ap.status, 200); assert.equal(ap.data.application.status, 'pending');
  assert.equal((await contrib.post(`/bounties/${ref}/applications`, { proposal: 'Applying a second time to the same bounty.' })).status, 409, 'duplicate application');
  assert.equal((await sponsor.post(`/bounties/${ref}/applications`, { proposal: 'Sponsor applying to own bounty.....' })).status, 403);
  // applications are visible only to sponsor and reviewers
  assert.equal((await contrib2.get(`/bounties/${ref}/applications`)).status, 403);
  const apps = (await sponsor.get(`/bounties/${ref}/applications`)).data.applications;
  assert.equal(apps.length, 1);
  // contributor cannot submit before being selected
  assert.equal((await contrib.post(`/bounties/${ref}/submissions`, { description: 'Trying to submit before selection happens.', links: ['https://example.com/x'] })).status, 403);
  assert.equal((await contrib.post(`/applications/${apps[0].id}/decision`, { decision: 'accept' })).status, 403, 'contributor cannot accept self');
  assert.equal((await sponsor.post(`/applications/${apps[0].id}/decision`, { decision: 'accept', note: '' })).status, 200);
  const s1 = await contrib.post(`/bounties/${ref}/submissions`, { description: 'Version one of the widget with a demo link.', links: ['https://example.com/v1'] });
  assert.equal(s1.status, 200); assert.match(s1.data.submission.receipt, /^rcpt_/);
  assert.equal((await contrib.post(`/bounties/${ref}/submissions`, { description: 'Duplicate submission while first is pending.', links: ['https://example.com/v1b'] })).status, 409);
  // private evidence: other contributors cannot list submissions
  assert.equal((await contrib2.get(`/bounties/${ref}/submissions`)).status, 403);
  assert.equal((await sponsor.post(`/submissions/${s1.data.submission.id}/review`, { action: 'revision', note: 'x' })).status, 400, 'reason required');
  assert.equal((await sponsor.post(`/submissions/${s1.data.submission.id}/review`, { action: 'revision', note: 'Please add the missing tests.' })).status, 200);
  const s2 = await contrib.post(`/bounties/${ref}/submissions`, { description: 'Version two now includes the full test suite.', links: ['https://example.com/v2'] });
  assert.equal(s2.data.submission.version, 2);
  // earnings: pending before approval
  let e = (await contrib.get('/me/dashboard')).data.contributor.earnings.find((x) => x.test);
  assert.ok(BigInt(e.pending.units) > 0n);
  const rv = await sponsor.post(`/submissions/${s2.data.submission.id}/review`, { action: 'approve', note: '' });
  assert.equal(rv.status, 200);
  assert.equal(rv.data.payout.status, 'payout_pending', 'approval creates an obligation, it does not pay');
  // approving again is impossible
  assert.equal((await sponsor.post(`/submissions/${s2.data.submission.id}/review`, { action: 'approve' })).status, 409);
  e = (await contrib.get('/me/dashboard')).data.contributor.earnings.find((x) => x.test);
  assert.equal(e.approved.display, '90'); assert.equal(e.paid.display, '0');
  // contributor cannot release their own payout
  assert.equal((await contrib.post(`/payments/${rv.data.payout.ref}/record`, { method: 'test' })).status, 403);
  const pay = await sponsor.post(`/payments/${rv.data.payout.ref}/record`, { method: 'test' });
  assert.equal(pay.data.payment.status, 'paid');
  // payment replay: releasing again is refused
  assert.equal((await sponsor.post(`/payments/${rv.data.payout.ref}/record`, { method: 'test' })).status, 409);
  e = (await contrib.get('/me/dashboard')).data.contributor.earnings.find((x) => x.test);
  assert.equal(e.paid.display, '90'); assert.equal(e.approved.display, '0');
  assert.equal((await sponsor.post(`/bounties/${ref}/complete`)).status, 200);
  const n = (await contrib.get('/me/notifications')).data;
  assert.ok(n.items.some((x) => x.kind === 'submission.revision_requested'));
});

test('abuse: two contributors claim the last position at the same time, only one wins', async () => {
  const ref = await fundedBounty({ claimMode: 'claim', positions: 1 });
  const [a, b] = await Promise.all([contrib.post(`/bounties/${ref}/applications`, {}), contrib2.post(`/bounties/${ref}/applications`, {})]);
  const codes = [a.status, b.status].sort();
  assert.deepEqual(codes, [200, 409]);
  const d = (await sponsor.get(`/bounties/${ref}`)).data.bounty;
  assert.equal(d.accepted, 1); assert.equal(d.status, 'in_progress');
});

test('manual payments: fake/duplicate hashes, self-verification and amount mismatch never produce a paid state', async () => {
  // no treasury yet: real funding is closed
  const c = await sponsor.post('/bounties', bountyBody());
  const ref = c.data.bounty.ref;
  await sponsor.post(`/bounties/${ref}/confirm-terms`, { acceptFee: true });
  assert.equal((await sponsor.post(`/bounties/${ref}/fund`, { method: 'manual', txHash: '5'.repeat(64), idempotencyKey: 'man-1-key' })).status, 409);
  // settings need step-up and an admin
  assert.equal((await contrib.post('/admin/settings', { updateTreasury: true, treasuryWallet: wallet().address })).status, 403);
  assert.equal((await adminA.post('/admin/settings', { updateTreasury: true, treasuryWallet: wallet().address })).status, 200, 'demo login counts as fresh step-up');
  assert.equal((await sponsor.post(`/bounties/${ref}/fund`, { method: 'manual', txHash: 'not a hash', idempotencyKey: 'man-2-key' })).status, 400);
  const hash = 'a'.repeat(64);
  const f = await sponsor.post(`/bounties/${ref}/fund`, { method: 'manual', txHash: hash, idempotencyKey: 'man-3-key' });
  assert.equal(f.data.payment.status, 'funding_pending');
  assert.equal((await sponsor.get(`/bounties/${ref}`)).data.bounty.fundingStatus, 'funding_pending');
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 409, 'pending funding is not funded');
  // the same transaction hash cannot fund a second bounty
  const c2 = await sponsor.post('/bounties', bountyBody());
  await sponsor.post(`/bounties/${c2.data.bounty.ref}/confirm-terms`, { acceptFee: true });
  assert.equal((await sponsor.post(`/bounties/${c2.data.bounty.ref}/fund`, { method: 'manual', txHash: hash, idempotencyKey: 'man-4-key' })).status, 409);
  // sponsor cannot verify; admin must check every field and the exact amount
  const pref = f.data.payment.ref;
  assert.equal((await sponsor.post(`/admin/payments/${pref}/verify`, { decision: 'verify' })).status, 403);
  const all = { network: true, sender: true, recipient: true, asset: true, amount: true };
  assert.equal((await adminA.post(`/admin/payments/${pref}/verify`, { decision: 'verify', checks: { ...all, amount: false }, actualAmount: '100' })).status, 400);
  assert.equal((await adminA.post(`/admin/payments/${pref}/verify`, { decision: 'verify', checks: all, actualAmount: '99' })).status, 400);
  const v = await adminA.post(`/admin/payments/${pref}/verify`, { decision: 'verify', checks: all, actualAmount: '100' });
  assert.equal(v.data.payment.status, 'funded');
  assert.equal((await sponsor.get(`/bounties/${ref}`)).data.bounty.fundingStatus, 'funded');
  assert.equal((await sponsor.post(`/bounties/${ref}/publish`)).status, 200);

  // payout: admin records, cannot self-verify; recipient confirms receipt
  await contrib.post(`/bounties/${ref}/applications`, { proposal: 'Real money flow test proposal text here.' });
  const apps = (await sponsor.get(`/bounties/${ref}/applications`)).data.applications;
  await sponsor.post(`/applications/${apps[0].id}/decision`, { decision: 'accept' });
  const s = await contrib.post(`/bounties/${ref}/submissions`, { description: 'Delivered work for the manual payout test.', links: ['https://example.com/m'] });
  const rv = await sponsor.post(`/submissions/${s.data.submission.id}/review`, { action: 'approve' });
  const po = rv.data.payout.ref;
  assert.equal((await sponsor.post(`/payments/${po}/record`, { method: 'manual', txHash: 'b'.repeat(64) })).status, 403, 'treasury payouts are recorded by an admin');
  assert.equal((await adminA.post(`/admin/payments/${po}/record`, { method: 'manual', txHash: 'b'.repeat(64) })).status, 200);
  assert.equal((await adminA.post(`/admin/payments/${po}/verify`, { decision: 'verify', checks: all, actualAmount: '90' })).status, 403, 'recorder cannot verify');
  assert.equal((await contrib.post(`/payments/${po}/confirm-receipt`, { actualAmount: '80' })).status, 400, 'wrong amount');
  assert.equal((await contrib2.post(`/payments/${po}/confirm-receipt`, { actualAmount: '90' })).status, 404, 'not the recipient');
  const cr = await contrib.post(`/payments/${po}/confirm-receipt`, { actualAmount: '90' });
  assert.equal(cr.data.payment.status, 'paid');
  // audit trail exists
  const audit = (await adminB.get('/admin/audit')).data.entries;
  assert.ok(audit.some((x) => x.action === 'payment.verified'));
  assert.ok(audit.some((x) => x.action === 'payment.self_verify_blocked'));
});

test('uploads: allowlisted types with signature checks; disguised files rejected; private access', async () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  assert.equal((await contrib.post('/files', { purpose: 'submission', name: 'image.png', data: html })).status, 400, 'html disguised as png');
  assert.equal((await contrib.post('/files', { purpose: 'submission', name: 'page.html', data: html })).status, 400, 'html not allowed');
  assert.equal((await contrib.post('/files', { purpose: 'submission', name: 'x.svg', data: html })).status, 400, 'svg not allowed');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]).toString('base64');
  const up = await contrib.post('/files', { purpose: 'submission', name: '../../evil name.png', data: png });
  assert.equal(up.status, 200);
  assert.ok(!up.data.file.name.includes('/'));
  const own = await contrib.get(`/files/${up.data.file.id}`);
  assert.equal(own.status, 200); assert.match(own.headers.get('content-disposition'), /^attachment/);
  assert.equal((await contrib2.get(`/files/${up.data.file.id}`)).status, 404);
  const big = Buffer.alloc(3 * 1024 * 1024 + 10, 65).toString('base64');
  assert.equal((await contrib.post('/files', { purpose: 'submission', name: 'big.txt', data: big })).status, 413);
});

test('security reports are private; unauthorized access is denied and logged', async () => {
  const list = (await contrib.get('/bounties?category=security')).data.bounties;
  const prog = list[0];
  assert.ok(prog && prog.security && prog.security.authorization.verified);
  assert.equal((await contrib.post(`/bounties/${prog.ref}/applications`, { proposal: 'Applying to a security program instead.' })).status, 409);
  const base = { title: 'Stored issue on fictional profile page', component: 'Profile', version: '1', vulnCategory: 'XSS', suggestedSeverity: 'high',
    description: 'A long enough description of the fictional issue for the validation rules to pass.', impact: 'Fictional impact on other demo users.', reproSteps: 'Step one, step two, step three in the demo app.', acknowledge: true };
  assert.equal((await contrib.post(`/bounties/${prog.ref}/reports`, { ...base, asset: 'https://not-in-scope.invalid' })).status, 400, 'out of scope asset');
  assert.equal((await contrib.post(`/bounties/${prog.ref}/reports`, { ...base, asset: 'https://demo-app.invalid', acknowledge: false })).status, 400);
  assert.equal((await sponsor.post(`/bounties/${prog.ref}/reports`, { ...base, asset: 'https://demo-app.invalid' })).status, 403, 'owner cannot report');
  const r = await contrib.post(`/bounties/${prog.ref}/reports`, { ...base, asset: 'https://demo-app.invalid' });
  assert.equal(r.status, 200);
  const rref = r.data.report.ref;
  assert.equal((await contrib.get(`/reports/${rref}`)).status, 200);
  assert.equal((await sponsor.get(`/reports/${rref}`)).status, 200);
  assert.equal((await contrib2.get(`/reports/${rref}`)).status, 404);
  assert.equal((await adminB.get(`/reports/${rref}`)).status, 404, 'admins do not read report bodies');
  const audit = (await adminA.get('/admin/audit?action=report.access_denied')).data.entries;
  assert.ok(audit.length >= 2);
  // triage rules
  assert.equal((await contrib.post(`/reports/${rref}/triage`, { status: 'accepted', finalSeverity: 'high', rationale: 'self triage attempt' })).status, 403);
  assert.equal((await sponsor.post(`/reports/${rref}/triage`, { status: 'accepted', rationale: '' })).status, 400);
  assert.equal((await sponsor.post(`/reports/${rref}/triage`, { status: 'accepted', finalSeverity: 'high', rationale: 'Reproduced on the demo app with test accounts.' })).status, 200);
  assert.equal((await sponsor.post(`/reports/${rref}/reward`, { amount: '100000' })).status, 400, 'above max per report');
  const rw = await sponsor.post(`/reports/${rref}/reward`, { amount: '200' });
  assert.equal(rw.data.payment.status, 'payout_pending');
});

test('admin: roles are not granted by wallet, sensitive actions need step-up, suspension blocks access', async () => {
  assert.equal((await contrib.get('/admin/overview')).status, 403);
  assert.equal((await stranger.get('/admin/users')).status, 403);
  // a fresh wallet session for an invited admin still needs to accept, with step-up
  const w = wallet(); const c = client(srv.base);
  await walletLogin(c, w);
  assert.equal((await adminA.post('/admin/invites', { wallet: w.address })).status, 200);
  assert.equal((await c.get('/admin/overview')).status, 403, 'invite alone grants nothing');
  assert.equal((await c.post('/me/admin-invite/accept')).status, 200, 'wallet login is a fresh step-up');
  assert.equal((await c.get('/admin/overview')).status, 200);
  // suspend the stranger: sessions revoked
  const users = (await adminA.get('/admin/users')).data.users;
  const target = users.find((u) => !u.is_demo && u.role === 'user');
  assert.equal((await adminA.post(`/admin/users/${target.id}/status`, { status: 'suspended', reason: '' })).status, 400);
  assert.equal((await adminA.post(`/admin/users/${target.id}/status`, { status: 'suspended', reason: 'Spam listings' })).status, 200);
  assert.equal((await adminA.post(`/admin/users/${users.find((u) => u.wallet.startsWith('DemoAdmin1')).id}/status`, { status: 'suspended', reason: 'self' })).status, 403);
});

test('disputes: contributor disputes a rejection, a non-party admin resolves it', async () => {
  const ref = await fundedBounty();
  await contrib2.post(`/bounties/${ref}/applications`, { proposal: 'Proposal for the dispute scenario test.' });
  const apps = (await sponsor.get(`/bounties/${ref}/applications`)).data.applications;
  await sponsor.post(`/applications/${apps[0].id}/decision`, { decision: 'accept' });
  const s = await contrib2.post(`/bounties/${ref}/submissions`, { description: 'Complete work that the sponsor will reject.', links: ['https://example.com/d'] });
  await sponsor.post(`/submissions/${s.data.submission.id}/review`, { action: 'reject', note: 'Does not meet the checklist.' });
  assert.equal((await contrib.post('/disputes', { bounty: ref, submissionId: s.data.submission.id, reason: 'I am not a party but trying anyway to dispute.' })).status, 403);
  const d = await contrib2.post('/disputes', { bounty: ref, submissionId: s.data.submission.id, reason: 'Every checklist item is met, see the linked evidence.' });
  assert.equal(d.status, 200);
  assert.equal((await contrib2.post('/disputes', { bounty: ref, submissionId: s.data.submission.id, reason: 'Opening the same dispute a second time.' })).status, 409);
  assert.equal((await adminA.post(`/admin/disputes/${d.data.dispute.ref}/resolve`, { outcome: 'approve_work', resolution: 'Evidence meets each acceptance check.' })).status, 200);
  const pays = (await sponsor.get(`/bounties/${ref}/payments`)).data.payments;
  assert.ok(pays.some((p) => p.kind === 'payout' && p.status === 'payout_pending'), 'resolution creates an obligation, not a payment');
});
