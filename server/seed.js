/* Base data (always) and demo data (demo mode only). Demo data goes through the real services, so it obeys
   the same rules as live data. Every demo record is labelled: demo accounts, test payments, fictional assets. */
import { ENV } from './env.js';
import { DEMO_ACCOUNTS } from './auth.js';

const CATEGORIES = [
  ['development', 'Development', 'Websites, frontend, backend, full-stack apps, APIs, smart contracts and bug fixing.', '#2f8cff', 'code', false, 10],
  ['security', 'Security', 'Authorized vulnerability research, bug reporting, security testing, code review and testnet testing.', '#22d3c5', 'shield', true, 20],
  ['design', 'Design', 'Logos, branding, UI/UX, website design, graphics and marketing assets.', '#8b7bff', 'pen', false, 30],
  ['research', 'Research', 'Ecosystem research, technical research, documentation, tutorials and market research.', '#7fd4ff', 'flask', false, 40],
  ['community', 'Community', 'Content creation, community management, education and social campaigns.', '#5b8cff', 'users', false, 50],
];

export async function seedBase(db) {
  for (const c of CATEGORIES) await db.query('INSERT INTO categories (id, name, description, hue, icon, is_security, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING', c);
  await db.query("INSERT INTO currencies (code, name, decimals, enabled, note) VALUES ('XRS','Xeris native token',9,true,'') ON CONFLICT (code) DO NOTHING");
  await db.query("INSERT INTO currencies (code, name, decimals, enabled, note) VALUES ('BNTY','BOUNTY utility token (planned)',9,false,'Planned: BNTY is not created yet.') ON CONFLICT (code) DO NOTHING");
  const set = (k, val) => db.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, JSON.stringify(val)]);
  await set('fee_bps', 1000);            // illustrative 10% (spec section 5), proposed only
  await set('fee_policy', 'deducted');   // $100 budget -> $90 reward + $10 fee
  await set('treasury_wallet', ENV.treasuryWallet || '');
}

const days = (n) => new Date(Date.now() + n * 864e5).toISOString();

export async function seedDemo(db) {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM users WHERE is_demo = true');
  if (rows[0].n > 0) return;
  const B = await import('./services/bounties.js');
  const W = await import('./services/work.js');
  const P = await import('./services/payments.js');
  const R = await import('./services/reports.js');
  const A = await import('./services/admin.js');

  const U = {};
  for (const [k, d] of Object.entries(DEMO_ACCOUNTS)) {
    const role = k.startsWith('admin') ? 'admin' : 'user';
    const skills = k.startsWith('contributor') ? JSON.stringify(k === 'contributor' ? ['frontend', 'design', 'QA'] : ['research', 'writing', 'security']) : '[]';
    const { rows: u } = await db.query('INSERT INTO users (wallet, display_name, role, is_demo, skills, bio) VALUES ($1,$2,$3,true,$4,$5) ON CONFLICT (wallet) DO UPDATE SET is_demo = true RETURNING *',
      [d.wallet, d.name, role, skills, 'Demo account. Test data only, no real value.']);
    U[k] = u[0];
  }
  const sp = U.sponsor;
  const base = { sponsorName: 'Demo Sponsor Studio', contact: 'Demo contact: replies through the BOUNTY dashboard', currency: 'XRS', eligibility: 'Open to anyone. Demo listing.', referenceLinks: [], skills: [] };
  const make = async (b, { fund = true, publish = true } = {}) => {
    const x = await B.createBounty(db, sp, { ...base, ...b }, null);
    if (!fund) return x;
    await B.submitForFunding(db, sp, x.ref, { acceptFee: true }, null);
    await P.fundBounty(db, sp, x.ref, { method: 'test', idempotencyKey: `seed-${x.ref}` }, null);
    if (publish) await B.publish(db, sp, x.ref, null);
    return x;
  };

  const wallet = await make({ title: 'Test the wallet connect flow on 5 browsers', category: 'development', amount: '250', positions: 1, deadline: days(12), claimMode: 'apply', skills: ['QA', 'browsers'],
    description: 'Run the documented connect, disconnect and reconnect flow on Chrome, Brave, Edge, Firefox and one mobile browser. Record what happens at each step and anything that looks wrong.',
    submissionRequirements: 'A results table per browser, a screen recording of any failure and exact steps to reproduce each issue.',
    acceptance: ['All five browsers covered', 'Each failure has reproduction steps', 'Recordings are viewable without login'] });
  const guide = await make({ title: 'Write a beginner guide to posting a bounty', category: 'research', amount: '180', positions: 1, deadline: days(16), claimMode: 'apply', skills: ['writing', 'documentation'],
    description: 'A plain-language guide that walks a sponsor from an empty form to a funded, published and reviewed listing, including the fee breakdown and payment labels.',
    submissionRequirements: 'Guide in Markdown with annotated screenshots and a one-page checklist version.',
    acceptance: ['Under 1,500 words', 'Covers every form field', 'Explains test, manual and Xeris payment labels'] });
  const icons = await make({ title: 'Design a set of five category icons', category: 'design', amount: '320', positions: 1, deadline: days(9), claimMode: 'claim', skills: ['icons', 'SVG', 'branding'],
    description: 'One icon per marketplace category (development, security, design, research, community) matching the electric blue and chrome brand system.',
    submissionRequirements: 'SVG source files, PNG exports at 16, 32 and 64 px, and short usage notes.',
    acceptance: ['Five icons on one grid', 'Legible at 16px', 'Editable vector source'] });
  const script = await make({ title: 'Build a script that lists new token launches', category: 'development', amount: '600', positions: 1, deadline: days(21), claimMode: 'apply', skills: ['node', 'RPC', 'open source'],
    description: 'A small open-source script that polls the network explorer and prints newly created tokens with their metadata. Must handle RPC errors without crashing.',
    submissionRequirements: 'Public repository link, README with setup steps and example output.',
    acceptance: ['Runs from a clean checkout', 'Handles RPC errors without crashing', 'MIT or similar licence'] });
  const map = await make({ title: 'Map active projects in the ecosystem', category: 'research', amount: '400', positions: 1, deadline: days(14), claimMode: 'apply', skills: ['research', 'spreadsheets'],
    description: 'A sourced list of active ecosystem projects with category, status and public links. Every entry needs a public source dated within the last 30 days.',
    submissionRequirements: 'Spreadsheet with sources and a one-page summary.',
    acceptance: ['Every entry has a public source', 'No private data', 'Dated within the last 30 days'] });
  await make({ title: 'Write two community AMA recaps', category: 'community', amount: '120', positions: 2, deadline: days(7), claimMode: 'claim', skills: ['writing', 'community'],
    description: 'Attend a scheduled community AMA and publish a clear written recap with timestamps and accurate quotes. Two positions, one recap each.',
    submissionRequirements: 'Written recap link with timestamped highlights.',
    acceptance: ['Published within 24 hours', 'Quotes are accurate', 'Links back to the recording'] });
  await make({ title: 'Translate the FAQ into Spanish', category: 'research', amount: '150', positions: 1, deadline: days(20), claimMode: 'apply', skills: ['translation'],
    description: 'Translate the public FAQ into Spanish while keeping every risk statement intact and exact. Draft listing, not funded yet.',
    submissionRequirements: 'Translated Markdown file.', acceptance: ['Native-level review passed', 'Risk statements translated exactly'] }, { fund: false });

  const sec = await make({ title: 'Demo security program: fictional web app and testnet contract', category: 'security', amount: '500', positions: 3, deadline: days(30), claimMode: 'apply', skills: ['web security', 'smart contracts'],
    description: 'A demonstration security program on fictional assets. There is no real system to test: the assets use the reserved .invalid domain. It shows how scope, exclusions, private reports and severity review work.',
    submissionRequirements: 'Submit through the private report form only. Never post findings in public channels.',
    acceptance: ['Target is explicitly in scope', 'Minimal, safe reproduction using test accounts', 'Secrets and personal data removed from evidence'],
    security: {
      assets: [{ asset: 'https://demo-app.invalid', type: 'web', notes: 'Fictional web app (reserved .invalid domain).' }, { asset: 'Demo testnet escrow contract (fictional)', type: 'testnet', notes: 'Fictional contract on a test network.' }],
      exclusions: 'Mainnet, third-party infrastructure, production accounts, other users\u2019 data, denial of service, social engineering and physical attacks are out of scope. Anything not listed above is excluded.',
      testingPermissions: 'Manual testing and low-rate automated scanning of the listed assets only, using the provided test accounts. Stop once you have enough proof.',
      testAccounts: 'demo-researcher-1 / demo-researcher-2 (fictional)',
      dataHandling: 'Do not access, keep or share data that is not yours. Remove secrets and personal data from evidence before uploading.',
      reportingInstructions: 'Use the private report form on this page. Include affected asset, impact and minimal reproduction steps.',
      severityCriteria: 'Critical: remote takeover or loss of funds. High: access to other users\u2019 data. Medium: limited impact requiring interaction. Low: hardening issues. Informational: best-practice notes.',
      safeHarbor: 'Demo text: the fictional asset owner agrees not to pursue researchers who follow these rules in good faith. On a real program, this text must be approved by the asset owner; BOUNTY cannot promise immunity for third parties.',
      disclosure: 'No public disclosure without written agreement from the asset owner after the fix is released.',
      authorization: { ownerName: 'Demo Asset Owner (fictional)', reference: 'DEMO-AUTH-0001: demo data, no real asset', confirmed: true },
    },
  }, { publish: false });
  await A.verifySecurityAuthorization(db, U.admin, sec.ref, { verified: true, note: 'Demo program: fictional assets on the reserved .invalid domain. No real authorization needed.' }, null);
  await B.publish(db, sp, sec.ref, null);

  // workflow states
  await W.apply(db, U.contributor, icons.ref, { proposal: '' }, null);                         // claimed -> in progress
  await W.submitWork(db, U.contributor, icons.ref, { description: 'Five SVG icons on a shared 24px grid with PNG exports and usage notes. Each icon passes the 16px legibility check.', links: ['https://example.com/demo-icons'], fileIds: [] }, null);
  await W.apply(db, U.contributor, script.ref, { proposal: 'I have shipped two explorer indexers in Node. I will add retry with backoff and a JSON output mode.' }, null);
  await W.apply(db, U.contributor2, guide.ref, { proposal: 'Technical writer with docs for three wallets. I will include a fee and payment-labels section with screenshots.' }, null);
  const a = await W.apply(db, U.contributor2, map.ref, { proposal: 'I maintain an ecosystem tracker and can deliver a sourced sheet in a week.' }, null);
  await W.decide(db, sp, a.id, { decision: 'accept', note: 'Strong sources in your sample.' }, null);
  const s = await W.submitWork(db, U.contributor2, map.ref, { description: 'Sourced spreadsheet of 42 active projects with category, status and links, plus a one-page summary of trends.', links: ['https://example.com/demo-map'], fileIds: [] }, null);
  const rv = await W.reviewSubmission(db, sp, s.id, { action: 'approve', note: 'Every entry sourced. Thanks!' }, null);
  await P.recordPayout(db, sp, rv.payout.ref, { method: 'test' }, null);
  await B.complete(db, sp, map.ref, null);
  void wallet;

  await R.createReport(db, U.contributor2, sec.ref, {
    title: 'Reflected input on the fictional search page', asset: 'https://demo-app.invalid', component: 'Search', version: 'demo', vulnCategory: 'Cross-site scripting',
    suggestedSeverity: 'medium', description: 'Demo report on a fictional asset. The search query is reflected into the results heading without encoding in this fictional scenario.',
    impact: 'In the fictional scenario a crafted link could run script in a victim session.', expected: 'Query is HTML-encoded.', observed: 'Query is rendered as markup (fictional).',
    reproSteps: '1. Sign in with a demo test account. 2. Search for a harmless marker string. 3. Observe that the marker is rendered as markup (fictional).',
    remediation: 'Encode output in the results heading.', contact: 'Through this report thread', fileIds: [], acknowledge: true,
  }, null);
}
